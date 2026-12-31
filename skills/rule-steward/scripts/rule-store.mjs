import crypto from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { git, PROJECT_RULES, PUBLIC_RULES, workspaceRulePath } from "./cli.mjs";
import { cacheGit, OID, SOURCE_NAME, remoteRoot, validateSource } from "./remote.mjs";

const NS_PATTERN = "[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*";
const NS_RE = new RegExp(`^${NS_PATTERN}$`);
const NS_STATUSES = new Set(["active", "retired"]);
const ID_RE = new RegExp(`^(${NS_PATTERN})-[0-9]{3}$`);
const RULE_LEVELS = new Set(["MUST", "SHOULD"]);

function fail(message) {
  throw new Error(message);
}

function resolveCommit(root, commit, runGit) {
  if (!OID.test(commit)) fail("Commit must use a full normalized commit OID");
  let resolved;
  try {
    resolved = runGit(root, ["rev-parse", "--verify", `${commit}^{commit}`]).trim();
  } catch {
    fail("Commit must resolve to the same commit OID");
  }
  if (resolved !== commit) fail("Commit must resolve to the same commit OID");
  return resolved;
}

function createReader(root, requestedCommit, directory, runGit = git) {
  if (requestedCommit === null) {
    return {
      source: { kind: "workspace" },
      root,
      directory,
      exists(repoPath) {
        return existsSync(workspaceRulePath(root, repoPath));
      },
      async read(repoPath) {
        return readFile(workspaceRulePath(root, repoPath), "utf8");
      },
    };
  }

  const commit = resolveCommit(root, requestedCommit, runGit);
  // Enumerate the commit once. Git also represents symlinks as blobs containing the target path.
  const entries = runGit(root, ["ls-tree", "-rtz", "--full-tree", commit, "--", directory]);
  const files = new Map();
  for (const entry of entries.split("\0")) {
    if (!entry) continue;
    const tab = entry.indexOf("\t");
    const [mode, , oid] = entry.slice(0, tab).split(" ");
    files.set(entry.slice(tab + 1), { mode, oid });
  }
  return {
    source: { kind: "commit", commit },
    root,
    directory,
    exists(repoPath) {
      return files.has(repoPath);
    },
    async read(repoPath) {
      const { mode, oid } = files.get(repoPath);
      if (mode !== "100644" && mode !== "100755") fail(`Expected regular file at commit ${commit}: ${repoPath}`);
      try {
        return runGit(root, ["cat-file", "blob", oid]);
      } catch {
        throw new Error(`Missing file at commit ${commit}: ${repoPath}`);
      }
    },
  };
}

export function isWorkspaceRuleSourceAbsent(root, directory = PROJECT_RULES) {
  if (!existsSync(root) || !statSync(root).isDirectory()) fail(`Invalid repository root: ${root}`);
  if (existsSync(workspaceRulePath(root, directory))) return false;
  try {
    git(root, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    if (existsSync(path.join(root, ".git"))) fail(`Cannot inspect Git repository: ${root}`);
    return true;
  }
  try {
    if (git(root, ["ls-files", "--", directory]).trim()) return false;
  } catch {
    fail(`Cannot inspect Git index: ${root}`);
  }
  try {
    return !git(root, ["ls-tree", "-r", "--name-only", "HEAD", "--", directory]).trim();
  } catch {
    try {
      git(root, ["--no-optional-locks", "status", "--porcelain"]);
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

function sectionStart(lines, section) {
  const isHeading = (line) => line.trim().match(/^##[ \t]+(\S+)(?:[ \t]+#+)?$/)?.[1] === section;
  const start = lines.findIndex(isHeading);
  if (start !== -1 && lines.slice(start + 1).some(isHeading)) fail(`Duplicate ## ${section} section`);
  return start;
}

export function adoptionSet(name, ids) {
  if (!ids?.length) fail(`Source ${name} requires a non-empty #### Rules list`);
  const rules = new Set();
  for (const id of ids) {
    if (!ID_RE.test(id)) fail(`Invalid rule ID for source ${name}: ${id}`);
    if (rules.has(id)) fail(`Duplicate rule ID for source ${name}: ${id}`);
    rules.add(id);
  }
  return rules;
}

function parseSources(lines, indexPath, directory) {
  const sources = new Map();
  const start = sectionStart(lines, "Sources");
  if (start !== -1 && directory === PUBLIC_RULES) fail(`Sources are not allowed in ${indexPath}`);

  let inSources = false;
  let outsideField = false;
  let source;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^#{1,2}\s/.test(line)) {
      inSources = i === start;
      outsideField = false;
      continue;
    }
    const field = line.match(/^- (Git 仓库|Commit)：(.*)$/);
    const list = /^####[ \t]+Rules(?:[ \t]+#+)?$/.test(line);
    if (!inSources) {
      // A misplaced heading must not silently drop a source from a valid local catalog.
      if (field) outsideField = true;
      if (list && outsideField) fail(`Source declaration outside ## Sources at ${indexPath}:${i + 1}`);
      continue;
    }
    const heading = line.match(/^###[ \t]+(\S+)(?:[ \t]+#+)?$/);
    if (heading) {
      const name = heading[1];
      if (sources.has(name)) fail(`Duplicate source: ${name}`);
      source = { name };
      sources.set(name, source);
      continue;
    }
    if (!source) fail(`Invalid Sources entry at ${indexPath}:${i + 1}. Expected ### <source>`);
    if (list) {
      if (source.rules) fail(`Duplicate #### Rules for source ${source.name}`);
      source.rules = [];
      continue;
    }
    if (source.rules && !field && line.startsWith("- ")) {
      source.rules.push(line.slice(2).trim());
      continue;
    }
    if (!field || source.rules) fail(`Invalid Sources entry for ${source.name} at ${indexPath}:${i + 1}`);
    const key = field[1] === "Commit" ? "commit" : "repository";
    if (key in source) fail(`Duplicate ${field[1]} for source ${source.name}`);
    source[key] = field[2].trim();
  }
  if (start !== -1 && !sources.size) fail("Empty Sources section");
  for (const entry of sources.values()) {
    if (!("repository" in entry)) fail(`Missing Git 仓库 for source ${entry.name}`);
    if (!("commit" in entry)) fail(`Missing Commit for source ${entry.name}`);
    validateSource(entry);
    entry.rules = adoptionSet(entry.name, entry.rules);
  }
  return sources;
}

function namespaceRows(lines, indexPath) {
  const section = "Namespaces";
  const columns = ["Namespace", "状态", "文件", "触发条件"];
  const start = sectionStart(lines, section);
  if (start === -1) return null;
  const tableLines = [];
  let ended = false;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (/^#{1,2}\s/.test(line) || (tableLines.length && /^#{3,6}\s/.test(line))) break;
    if (!line.startsWith("|")) {
      if (!tableLines.length) continue;
      // After a break, prose can contain pipes. Check the registration fields as well.
      const cells = line.split("|");
      const unframedRow = ended
        ? cells.length === columns.length && NS_RE.test(stripTicks(cells[0])) && NS_STATUSES.has(stripTicks(cells[1]))
        : cells.length >= columns.length;
      if (line.endsWith("|") || unframedRow) {
        fail(`Invalid ${section} row at ${indexPath}:${i + 1}`);
      }
      ended = true;
      continue;
    }
    if (ended) fail(`Invalid ${section} row at ${indexPath}:${i + 1}: table rows must be contiguous`);
    tableLines.push(line);
  }

  if (tableLines.length < 2) fail(`Invalid ${section} table`);
  const header = parseMarkdownTableRow(tableLines[0]);
  if (!header || header.join("|") !== columns.join("|")) {
    fail(`${section} table header must be: | ${columns.join(" | ")} |`);
  }
  const separator = parseMarkdownTableRow(tableLines[1]);
  if (!separator || separator.length !== columns.length || !isSeparatorRow(separator)) {
    fail(`Invalid ${section} table separator`);
  }
  return tableLines.slice(2).map((line) => {
    const row = parseMarkdownTableRow(line);
    if (!row || row.length !== columns.length) fail(`Invalid ${section} row`);
    return row;
  });
}

async function parseIndex(reader) {
  const indexPath = `${reader.directory}/index.md`;
  if (!reader.exists(indexPath)) fail(`Missing rules index: ${path.join(reader.root, indexPath)}`);
  const content = await reader.read(indexPath);
  const { structure: lines } = markdownLines(content, indexPath);
  const sources = parseSources(lines, indexPath, reader.directory);
  const rows = namespaceRows(lines, indexPath);
  if (!rows && !sources.size) fail(`Missing ## Namespaces table in ${indexPath}`);
  const namespaces = new Map();
  const activeFiles = new Set();
  for (const row of rows ?? []) {
    const namespace = stripTicks(row[0]);
    const status = row[1].trim();
    const file = stripTicks(row[2]);
    const trigger = row[3].trim();
    if (!NS_RE.test(namespace)) fail(`Invalid namespace: ${namespace}`);
    if (!NS_STATUSES.has(status)) {
      fail(`Invalid namespace status for ${namespace}: ${status}`);
    }
    assertSafeRulePath(file);
    if (status === "active") assertActiveRulePath(file);
    if (namespace === "CORE" && file !== "always/constraints.md") {
      fail("CORE namespace must use always/constraints.md");
    }
    if (namespace !== "CORE" && status === "active" && file === "always/constraints.md") {
      fail("Only CORE may use always/constraints.md");
    }
    if (!trigger) fail(`Missing namespace trigger for ${namespace}`);
    if (namespaces.has(namespace)) fail(`Duplicate namespace: ${namespace}`);

    const repoPath = `${reader.directory}/${file}`;
    if (status === "active") {
      if (activeFiles.has(repoPath)) fail(`Active rule file is registered more than once: ${repoPath}`);
      if (!reader.exists(repoPath)) fail(`Missing active rule file for ${namespace}: ${repoPath}`);
      activeFiles.add(repoPath);
    }
    namespaces.set(namespace, { status, file, trigger, repoPath });
  }

  return { content, namespaces, sources };
}

function splitRuleId(id) {
  const match = id.match(ID_RE);
  if (!match) fail(`Invalid rule ID: ${id}`);
  return match[1];
}

function parseRef(ref, error = `Invalid rule ID: ${ref}`) {
  const colon = ref.indexOf(":");
  const name = colon === -1 ? "" : ref.slice(0, colon);
  const id = ref.slice(colon + 1);
  if ((colon !== -1 && !SOURCE_NAME.test(name)) || !ID_RE.test(id)) fail(error);
  return { name, id };
}

function qualify(name, id) {
  return name ? `${name}:${id}` : id;
}

function ruleBlocks(content, file, field) {
  const { lines, structure } = markdownLines(content, file);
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
      if (/^(?:[A-Za-z][A-Za-z0-9._-]*:)?(?:[A-Z][A-Z0-9]*-|[A-Za-z][A-Za-z0-9_-]*-\d)/.test(id)) {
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
  return ruleBlocks(content, registration.repoPath, /^- (?:级别|生效条件|规则)：/).map((block) => {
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
      status: "active",
      title,
      ruleLevel,
      appliesTo,
      ruleText,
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

function parseReplacements(id, value, directory) {
  if (value === "无") return [];
  const refs = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
  if (!refs.length) fail(`Invalid replacement ID for ${id}: ${value}`);
  for (const ref of refs) {
    const error = `Invalid replacement ID for ${id}: ${ref}`;
    const { name } = parseRef(ref, error);
    if (directory === PUBLIC_RULES && name) fail(`${error}. Use a bare ID in ${directory}/retired.md`);
  }
  return refs;
}

async function parseRetiredRules(reader, namespaces, { idsOnly }) {
  const retired = new Map();
  const retiredPath = `${reader.directory}/retired.md`;
  if (!reader.exists(retiredPath)) return retired;
  const content = await reader.read(retiredPath);

  for (const block of ruleBlocks(content, retiredPath, /^- (?:替代|原因)：/)) {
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
    const replacements = parseReplacements(id, replacementText, reader.directory);
    retired.set(id, {
      id, status: "retired", title, replacements, reason, sourceFile: retiredPath,
      markdown: block.lines.join("\n").trimEnd(),
    });
  }
  return retired;
}

function assertNoActiveRetiredConflict(active, retiredIds) {
  for (const id of active.keys()) {
    if (retiredIds.has(id)) fail(`Rule ID is both active and retired: ${id}`);
  }
}

function formatRetired(rule, name) {
  const replacements = rule.replacements.map((ref) => qualify(name, ref));
  return [
    `### ${qualify(name, rule.id)} DEPRECATED`,
    "",
    `- 原标题：${rule.title}`,
    `- 替代：${replacements.join(", ") || "无"}`,
    `- 原因：${rule.reason}`,
  ].join("\n");
}

function contentHash(content) {
  return `sha256:${crypto.createHash("sha256").update(content).digest("hex")}`;
}

async function readStore(reader, catalog) {
  const { content, namespaces, sources } = await parseIndex(reader);
  const { active, files } = await parseActiveRules(reader, namespaces);
  const retired = await parseRetiredRules(reader, namespaces, { idsOnly: catalog });
  assertNoActiveRetiredConflict(active, retired);
  const source = {
    ...reader.source,
    indexHash: contentHash(content),
    files: files
      .map(({ path: filePath, content }) => ({ path: filePath, contentHash: contentHash(content) }))
      .sort((left, right) => compare(left.path, right.path)),
  };
  return { namespaces, sources, active, retired, source };
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function readLocal(root, commit, { catalog = false, directory = PROJECT_RULES } = {}) {
  return readStore(createReader(root, commit, directory), catalog);
}

export async function readRemote(root, source, { catalog = false } = {}) {
  try {
    const reader = createReader(remoteRoot(root, source), source.commit, PUBLIC_RULES, cacheGit);
    const store = await readStore(reader, catalog);
    store.source = { name: source.name, repository: source.repository, ...store.source };
    store.adopted = source.rules;
    return store;
  } catch (error) {
    fail(`Source ${source.name}: ${error.message}`);
  }
}

// Parse every file before applying the project's selection. Previews also need the complete stores.
export async function readProject(root, local, { sources = local.sources, catalog = false } = {}) {
  const stores = new Map();
  if (local) stores.set("", local);
  for (const remote of sources.values()) {
    stores.set(remote.name, await readRemote(root, remote, { catalog }));
  }

  const errors = [];
  let hasCore = local?.namespaces.get("CORE")?.status === "active";
  // Removing existing sources is a configuration change even if only new candidates remain.
  const discoveryOnly = !local?.sources.size && sources.size > 0 && [...sources.values()].every(source => !source.rules);
  for (const { name, rules } of sources.values()) {
    if (!rules) continue;
    const { active, retired } = stores.get(name);
    for (const id of rules) {
      if (!active.has(id)) {
        const status = retired.has(id) ? "Retired" : "Unknown";
        errors.push(`${status} rule in adoption list: ${qualify(name, id)}`);
      } else if (splitRuleId(id) === "CORE") {
        hasCore = true;
      }
    }
  }
  if (!hasCore && !discoveryOnly) {
    errors.push([...stores.values()].some(store => store.namespaces.has("CORE"))
      ? "CORE namespace must be active locally or supply at least one adopted CORE rule"
      : "Missing required CORE namespace");
  }
  return { stores, errors };
}

export function projectCatalog(stores, candidateSource) {
  const source = { ...stores.get("").source };
  const rules = [];
  for (const [name, store] of stores) {
    if (name) (source.remotes ??= []).push(store.source);
    if (candidateSource && name !== candidateSource) continue;
    for (const { id, title, ruleLevel, trigger, appliesTo, sourceFile } of store.active.values()) {
      const adopted = !name || store.adopted.has(id);
      if (!adopted && !candidateSource) continue;
      const entry = { ruleRef: qualify(name, id), title, ruleLevel, trigger, appliesTo, sourceFile };
      if (candidateSource) entry.adopted = adopted;
      rules.push(entry);
    }
  }
  rules.sort((left, right) => compare(left.ruleRef, right.ruleRef));
  return { source, rules };
}

export function lookup(stores, ref, candidateSource) {
  const { name, id } = parseRef(ref);
  if (candidateSource && name !== candidateSource) fail(`Expected a reference from ${candidateSource}: ${ref}`);
  if (!stores.has(name)) fail(`Unknown source: ${name}`);
  const { namespaces, active, retired, adopted } = stores.get(name);
  const namespace = splitRuleId(id);
  if (!namespaces.has(namespace)) fail(`Namespace is not registered for rule ID: ${ref}`);
  if (active.has(id)) {
    if (name && !candidateSource && !adopted.has(id)) fail(`Rule not adopted: ${ref}`);
    const { markdown } = active.get(id);
    return name ? markdown.replace(/^(###\s+)\S+/, `$1${ref}`) : markdown;
  }
  if (retired.has(id)) return formatRetired(retired.get(id), name);
  fail(`Rule not found: ${ref}`);
}
