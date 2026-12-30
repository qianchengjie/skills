#!/usr/bin/env node

import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const ID_RE = /^[A-Z][A-Z0-9]*-[0-9]{3}$/;
const NS_RE = /^[A-Z][A-Z0-9]*$/;
const GIT_OID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const RULE_LEVELS = new Set(["MUST", "SHOULD"]);
const INDEX_PATH = ".agents/rules/index.md";
const RETIRED_PATH = ".agents/rules/retired.md";
const USAGE = [
  "Usage:",
  "  Catalog (workspace):",
  "    get-rules.mjs [--root <path>] --catalog",
  "    get-rules.mjs [--root <path>] --catalog --optional-source",
  "  Catalog (commit):",
  "    get-rules.mjs [--root <path>] --catalog --commit <FULL-OID>",
  "  Rule ID (workspace):",
  "    get-rules.mjs [--root <path>] <RULE-ID>...",
  "  Rule ID (commit):",
  "    get-rules.mjs [--root <path>] --commit <FULL-OID> <RULE-ID>...",
].join("\n");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function writeStdout(output) {
  return new Promise((resolve, reject) => {
    process.stdout.write(output, (error) => error ? reject(error) : resolve());
  });
}

function parseArgs(argv) {
  let root = null;
  let commit = null;
  let catalog = false;
  let optionalSource = false;
  const ids = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root") {
      const value = argv[i + 1];
      if (!value) fail("Missing value for --root");
      root = path.resolve(value);
      i += 1;
      continue;
    }
    if (arg === "--commit") {
      if (commit !== null) fail("Duplicate option: --commit");
      const value = argv[i + 1];
      if (!value) fail("Missing value for --commit");
      commit = value;
      i += 1;
      continue;
    }
    if (arg === "--catalog") {
      if (catalog) fail("Duplicate option: --catalog");
      catalog = true;
      continue;
    }
    if (arg === "--optional-source") {
      if (optionalSource) fail("Duplicate option: --optional-source");
      optionalSource = true;
      continue;
    }
    if (arg.startsWith("--")) fail(`Unknown option: ${arg}`);
    ids.push(arg);
  }

  if (catalog && ids.length > 0) fail("--catalog cannot be combined with rule IDs");
  if (optionalSource && !catalog) fail("--optional-source requires --catalog");
  if (optionalSource && commit !== null) fail("--optional-source only supports workspace catalogs");
  if (!catalog && ids.length === 0) fail(USAGE);

  return { root, commit, catalog, optionalSource, ids };
}

function git(root, args, options = {}) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    ...options,
  });
}

function resolveRoot(requestedRoot, commit) {
  if (requestedRoot !== null && commit === null) return requestedRoot;
  const start = requestedRoot ?? process.cwd();
  let topLevel;
  try {
    topLevel = git(start, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
  } catch {
    if (commit !== null) fail(`Not a Git repository: ${start}`);
    // A failed Git lookup inside a worktree cannot establish that rules are absent.
    for (let dir = start; ; dir = path.dirname(dir)) {
      if (existsSync(path.join(dir, ".git"))) fail(`Cannot inspect Git repository: ${dir}`);
      if (dir === path.dirname(dir)) return start;
    }
  }
  return realpathSync(topLevel);
}

function resolveCommit(root, commit) {
  if (!GIT_OID_RE.test(commit)) fail("Commit must use a full normalized commit OID");
  let resolved;
  try {
    resolved = git(root, ["rev-parse", "--verify", `${commit}^{commit}`]).trim();
  } catch {
    fail("Commit must resolve to the same commit OID");
  }
  if (resolved !== commit) fail("Commit must resolve to the same commit OID");
  return resolved;
}

function createReader(root, requestedCommit) {
  if (requestedCommit === null) {
    return {
      source: { kind: "workspace" },
      root,
      exists(repoPath) {
        return existsSync(path.join(root, ...repoPath.split("/")));
      },
      async read(repoPath) {
        return readFile(path.join(root, ...repoPath.split("/")), "utf8");
      },
    };
  }

  const commit = resolveCommit(root, requestedCommit);
  return {
    source: { kind: "commit", commit },
    root,
    exists(repoPath) {
      try {
        git(root, ["cat-file", "-e", `${commit}:${repoPath}`], { stdio: ["ignore", "ignore", "ignore"] });
        return true;
      } catch {
        return false;
      }
    },
    async read(repoPath) {
      try {
        return git(root, ["show", `${commit}:${repoPath}`]);
      } catch {
        throw new Error(`Missing file at commit ${commit}: ${repoPath}`);
      }
    },
  };
}

function isWorkspaceRuleSourceAbsent(root) {
  if (!existsSync(root) || !statSync(root).isDirectory()) fail(`Invalid repository root: ${root}`);
  if (existsSync(path.join(root, ".agents/rules"))) return false;
  try {
    git(root, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    if (existsSync(path.join(root, ".git"))) fail(`Cannot inspect Git repository: ${root}`);
    return true;
  }
  try {
    if (git(root, ["ls-files", "--", ".agents/rules"]).trim()) return false;
  } catch {
    fail(`Cannot inspect Git index: ${root}`);
  }
  try {
    return !git(root, ["ls-tree", "-r", "--name-only", "HEAD", "--", ".agents/rules"]).trim();
  } catch {
    try {
      git(root, ["status", "--porcelain"]);
      return true;
    } catch {
      fail(`Cannot inspect Git HEAD: ${root}`);
    }
  }
}

function stripTicks(value) {
  const trimmed = value.trim();
  return trimmed.startsWith("`") && trimmed.endsWith("`")
    ? trimmed.slice(1, -1)
    : trimmed;
}

function assertSafeRulePath(file) {
  if (path.isAbsolute(file) || file.startsWith("./") || file.includes("\\")) {
    fail(`Invalid rule file path: ${file}`);
  }
  if (file.split("/").includes("..")) fail(`Invalid rule file path: ${file}`);
}

function assertActiveRulePath(file) {
  if (file === "always/constraints.md") return;
  if (/^(concerns|domain)\/(?!README\.md$|retired\.md$|index\.md$)[^/]+\.md$/.test(file)) {
    return;
  }
  fail(`Invalid active rule file path: ${file}`);
}

function parseMarkdownTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

function isSeparatorRow(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function ruleRepoPath(file) {
  return `.agents/rules/${file}`;
}

// Keep line positions aligned so a lookup returns the original examples with the rule.
function markdownLines(content, file) {
  const lines = content.split(/\r?\n/);
  let fence = null;
  const structure = lines.map((line) => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = null;
      return "";
    }
    if (!marker || (marker[1][0] === "`" && marker[2].includes("`"))) return line;
    fence = marker[1];
    return "";
  });
  if (fence) fail(`Unclosed code fence in ${file}`);
  return { lines, structure };
}

async function parseIndex(reader) {
  if (!reader.exists(INDEX_PATH)) {
    fail(`Missing rules index: ${path.join(reader.root, ".agents/rules/index.md")}`);
  }
  const content = await reader.read(INDEX_PATH);
  const { structure: lines } = markdownLines(content, INDEX_PATH);
  const start = lines.findIndex((line) => line.trim() === "## Namespaces");
  if (start === -1) fail("Missing ## Namespaces table in .agents/rules/index.md");

  const tableLines = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) {
      if (tableLines.length === 0) continue;
      break;
    }
    if (!line.trim().startsWith("|")) {
      if (tableLines.length === 0) continue;
      break;
    }
    tableLines.push(line);
  }

  if (tableLines.length < 2) fail("Invalid Namespaces table");
  const header = parseMarkdownTableRow(tableLines[0]);
  if (!header || header.join("|") !== "Namespace|状态|文件|触发条件") {
    fail("Namespaces table header must be: | Namespace | 状态 | 文件 | 触发条件 |");
  }
  const separator = parseMarkdownTableRow(tableLines[1]);
  if (!separator || !isSeparatorRow(separator)) fail("Invalid Namespaces table separator");

  const namespaces = new Map();
  const activeFiles = new Set();
  for (const line of tableLines.slice(2)) {
    const row = parseMarkdownTableRow(line);
    if (!row || row.length !== 4) fail(`Invalid namespace row: ${line}`);

    const namespace = stripTicks(row[0]);
    const status = row[1].trim();
    const file = stripTicks(row[2]);
    const trigger = row[3].trim();
    if (!NS_RE.test(namespace)) fail(`Invalid namespace: ${namespace}`);
    if (status !== "active" && status !== "retired") {
      fail(`Invalid namespace status for ${namespace}: ${status}`);
    }
    assertSafeRulePath(file);
    if (status === "active") assertActiveRulePath(file);
    if (!trigger) fail(`Missing namespace trigger for ${namespace}`);
    if (namespaces.has(namespace)) fail(`Duplicate namespace: ${namespace}`);

    const repoPath = ruleRepoPath(file);
    if (status === "active") {
      if (activeFiles.has(repoPath)) fail(`Active rule file is registered more than once: ${repoPath}`);
      if (!reader.exists(repoPath)) fail(`Missing active rule file for ${namespace}: ${repoPath}`);
      activeFiles.add(repoPath);
    }
    namespaces.set(namespace, { status, file, trigger, repoPath });
  }

  const core = namespaces.get("CORE");
  if (!core) fail("Missing required CORE namespace");
  if (core.status !== "active") fail("CORE namespace must be active");
  if (core.file !== "always/constraints.md") fail("CORE namespace must use always/constraints.md");
  return { content, namespaces };
}

function splitRuleId(id) {
  if (!ID_RE.test(id)) fail(`Invalid rule ID: ${id}`);
  return id.slice(0, id.indexOf("-"));
}

function ruleBlocks(content, file) {
  const { lines, structure } = markdownLines(content, file);
  const field = file === RETIRED_PATH ? /^- (?:替代|原因)：/ : /^- (?:级别|生效条件|规则)：/;
  const headings = [];
  for (const [index, line] of structure.entries()) {
    const heading = line.trimEnd().match(/^###\s+(\S+)(?:\s+(.+))?$/);
    if (!heading) {
      if (!headings.length && field.test(line)) {
        fail(`Rule field without a valid heading in ${file}:${index + 1}`);
      }
      continue;
    }
    const [, id, title] = heading;
    if (!ID_RE.test(id)) {
      if (/^(?:[A-Z][A-Z0-9]*-|[A-Za-z][A-Za-z0-9_]*-\d)/.test(id)) {
        fail(`Invalid rule ID: ${id} in ${file}:${index + 1}`);
      }
      continue;
    }
    headings.push({ id, title, index });
  }
  return headings.map(({ id, title, index }, i) => {
    const end = headings[i + 1]?.index ?? lines.length;
    return { id, title, lines: lines.slice(index, end), structure: structure.slice(index, end) };
  });
}

function parseField({ id, lines, structure }, fieldName) {
  const prefix = `- ${fieldName}：`;
  let start = -1;
  for (const [index, line] of structure.entries()) {
    if (!line.startsWith(prefix)) continue;
    if (start !== -1) fail(`Duplicate ${fieldName} field for rule: ${id}`);
    start = index;
  }
  if (start === -1) return null;
  const value = [lines[start].slice(prefix.length)];
  if (fieldName === "规则") {
    for (let i = start + 1; i < lines.length; i += 1) {
      if (lines[i].trim() && !/^[ \t]/.test(lines[i])) break;
      value.push(lines[i]);
    }
  }
  return value.join("\n").trim();
}

function parseActiveRuleFile(content, registration) {
  return ruleBlocks(content, registration.repoPath).map((block) => {
    const { id, title } = block;
    if (!title) fail(`Missing title for active rule: ${id}`);
    if (splitRuleId(id) !== registration.namespace) {
      fail(`Active rule ${id} does not match namespace ${registration.namespace}`);
    }
    const ruleLevel = parseField(block, "级别");
    const appliesTo = parseField(block, "生效条件");
    const ruleText = parseField(block, "规则");
    if (!ruleLevel) fail(`Missing 级别 field for active rule: ${id}`);
    if (!RULE_LEVELS.has(ruleLevel)) fail(`Invalid rule level for ${id}: ${ruleLevel}`);
    if (!appliesTo) fail(`Missing 生效条件 field for active rule: ${id}`);
    if (!ruleText) fail(`Missing 规则 field for active rule: ${id}`);
    return {
      id,
      title,
      ruleLevel,
      appliesTo,
      markdown: block.lines.join("\n").trimEnd(),
      sourceFile: registration.repoPath,
      trigger: registration.trigger,
    };
  });
}

async function parseActiveRules(reader, namespaces) {
  const active = new Map();
  const files = [];
  for (const [namespace, registration] of namespaces) {
    if (registration.status !== "active") continue;
    const content = await reader.read(registration.repoPath);
    files.push({ path: registration.repoPath, content });
    for (const rule of parseActiveRuleFile(content, { ...registration, namespace })) {
      if (active.has(rule.id)) fail(`Duplicate active rule ID: ${rule.id}`);
      active.set(rule.id, rule);
    }
  }
  return { active, files };
}

function normalizeReplacement(value) {
  if (!value || value === "无") return [];
  return value
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

async function parseRetiredRules(reader, namespaces, { idsOnly }) {
  const retired = new Map();
  if (!reader.exists(RETIRED_PATH)) return retired;
  const content = await reader.read(RETIRED_PATH);

  for (const block of ruleBlocks(content, RETIRED_PATH)) {
    const { id, title } = block;
    const namespace = splitRuleId(id);
    if (!namespaces.has(namespace)) fail(`Retired rule namespace is not registered: ${id}`);
    if (retired.has(id)) fail(`Duplicate retired rule ID: ${id}`);
    if (idsOnly) {
      retired.set(id, { id });
      continue;
    }
    if (!title) fail(`Missing title for retired rule: ${id}`);
    const replacementText = parseField(block, "替代");
    const reason = parseField(block, "原因");
    if (!replacementText) fail(`Missing 替代 field for retired rule: ${id}`);
    if (!reason) fail(`Missing 原因 field for retired rule: ${id}`);
    const replacements = normalizeReplacement(replacementText);
    for (const replacement of replacements) {
      if (!ID_RE.test(replacement)) fail(`Invalid replacement ID for ${id}: ${replacement}`);
    }
    retired.set(id, { id, title, replacements, reason });
  }
  return retired;
}

function assertNoActiveRetiredConflict(active, retiredIds) {
  for (const id of active.keys()) {
    if (retiredIds.has(id)) fail(`Rule ID is both active and retired: ${id}`);
  }
}

function formatRetired(rule) {
  const replacementText = rule.replacements.length > 0 ? rule.replacements.join(", ") : "无";
  return [
    `### ${rule.id} DEPRECATED`,
    "",
    `- 原标题：${rule.title}`,
    `- 替代：${replacementText}`,
    `- 原因：${rule.reason}`,
  ].join("\n");
}

function contentHash(content) {
  return `sha256:${crypto.createHash("sha256").update(content).digest("hex")}`;
}

const argv = process.argv.slice(2);
if (argv.length === 1 && argv[0] === "--help") {
  await writeStdout(`${USAGE}\n`);
  process.exit(0);
}

const { root: requestedRoot, commit, catalog, optionalSource, ids } = parseArgs(argv);
const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
if (duplicate) fail(`Duplicate requested rule ID: ${duplicate}`);

const root = resolveRoot(requestedRoot, commit);
if (optionalSource && isWorkspaceRuleSourceAbsent(root)) {
  await writeStdout(`${JSON.stringify({ source: { kind: "absent" }, rules: [] }, null, 2)}\n`);
  process.exit(0);
}

const reader = createReader(root, commit);
const { content: indexContent, namespaces } = await parseIndex(reader);
const { active, files } = await parseActiveRules(reader, namespaces);
const retired = await parseRetiredRules(reader, namespaces, { idsOnly: catalog });
assertNoActiveRetiredConflict(active, retired);

if (catalog) {
  const output = {
    source: {
      ...reader.source,
      indexHash: contentHash(indexContent),
      files: files
        .map(({ path: filePath, content }) => ({ path: filePath, contentHash: contentHash(content) }))
        .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
    },
    rules: [...active.values()]
      .sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
      .map((rule) => ({
        ruleRef: rule.id,
        title: rule.title,
        ruleLevel: rule.ruleLevel,
        trigger: rule.trigger,
        appliesTo: rule.appliesTo,
        sourceFile: rule.sourceFile,
      })),
  };
  await writeStdout(`${JSON.stringify(output, null, 2)}\n`);
  process.exit(0);
}

const outputs = [];
for (const id of ids) {
  const namespace = splitRuleId(id);
  if (!namespaces.has(namespace)) fail(`Namespace is not registered for rule ID: ${id}`);
  if (active.has(id)) {
    outputs.push(active.get(id).markdown);
  } else if (retired.has(id)) {
    outputs.push(formatRetired(retired.get(id)));
  } else {
    fail(`Rule not found: ${id}`);
  }
}
process.stdout.write(`${outputs.join("\n\n")}\n`);
