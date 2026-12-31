#!/usr/bin/env node

import path from "node:path";
import { fail, resolveRoot, writeStdout } from "./cli.mjs";
import { defaultCommit, OID, SOURCE_NAME } from "./remote.mjs";
import { isWorkspaceRuleSourceAbsent, readLocal, readProject, readRemote } from "./rule-store.mjs";

const USAGE = `Usage:
  compare-rules.mjs [--root <path>] --source <name> [--repository <url>] [--to <FULL-OID>] ...

  Repeat --source for a single combined preview. For a new source supply --repository.
  Omit --to to discover the default branch tip. Use the displayed OID to repeat a preview.
  Writes only to the local Git cache. Prints a Markdown report.`;

function parseArgs(argv) {
  const requests = new Map();
  let request;
  let root = null;
  for (let i = 0; i < argv.length; i += 2) {
    const option = argv[i];
    const value = argv[i + 1];
    if (!["--root", "--source", "--repository", "--to"].includes(option)) fail(`Unknown option: ${option}`);
    if (!value || value.startsWith("--")) fail(`Missing value for ${option}`);
    if (option === "--root") {
      if (root !== null) fail("Duplicate option: --root");
      root = path.resolve(value);
    } else if (option === "--source") {
      if (!SOURCE_NAME.test(value)) fail(`Invalid source name: ${value}`);
      if (requests.has(value)) fail(`Duplicate source: ${value}`);
      request = { name: value };
      requests.set(value, request);
    } else {
      if (!request) fail(`${option} requires a preceding --source`);
      const key = option === "--to" ? "commit" : "repository";
      if (request[key]) fail(`Duplicate ${option} for ${request.name}`);
      if (key === "commit" && !OID.test(value)) fail("--to requires a full normalized commit OID");
      request[key] = value;
    }
  }
  if (!requests.size) fail(USAGE);
  return { root: resolveRoot(root), requests };
}

function candidateSources(root, current, requests) {
  const sources = new Map(current);
  const tips = new Map();
  for (const { name, repository, commit } of requests.values()) {
    const previous = current.get(name);
    if (!previous && !repository) fail(`Unknown source: ${name}. Supply --repository for a new source`);
    if (previous && repository && repository !== previous.repository) {
      fail(`Repository does not match registered source: ${name}`);
    }
    const source = { name, repository: repository ?? previous.repository, commit };
    if (!commit) {
      if (!tips.has(source.repository)) tips.set(source.repository, defaultCommit(root, source));
      source.commit = tips.get(source.repository);
    }
    sources.set(name, source);
  }
  return sources;
}

function changeLabel(before, after) {
  if (!before) return after.status === "active" ? "新增" : "新增退役记录";
  if (!after) return before.status === "active" ? "历史异常（未登记退役）" : "历史异常（退役记录消失）";
  if (before.status !== after.status) {
    return after.status === "retired" ? "退役" : "历史异常（复用退役 ID）";
  }
  if (before.status === "retired") return before.markdown === after.markdown ? null : "修改退役记录";

  const fields = [
    ["title", "标题"], ["ruleLevel", "级别"], ["appliesTo", "生效条件"],
    ["trigger", "触发条件"], ["sourceFile", "文件"], ["ruleText", "正文"],
  ];
  const changed = fields.filter(([key]) => before[key] !== after[key]).map(([, label]) => label);
  if (!changed.length && before.markdown !== after.markdown) changed.push("规则块");
  return changed.length ? `修改（${changed.join("、")}）` : null;
}

function renderRule(label, rule) {
  const location = rule.status === "active" ? `${rule.sourceFile} · ${rule.trigger}` : ".agents/rules/retired.md";
  // A rule may itself contain fenced examples.
  let fence = "~~~";
  for (const [marker] of rule.markdown.matchAll(/~{3,}/g)) {
    if (marker.length >= fence.length) fence = "~".repeat(marker.length + 1);
  }
  return `**${label} · ${rule.status}** ${location}\n\n${fence}md\n${rule.markdown}\n${fence}`;
}

async function report(root, previous, target) {
  const { name, repository, commit } = target.source;
  const lines = [
    `## ${name}\n\n- Git 仓库 \`${repository}\``,
    previous ? `- 当前提交 \`${previous.commit}\`` : "- 首次接入",
    `- 目标提交 \`${commit}\``,
    `- 目标规则 ${target.active.size} 条 active，${target.retired.size} 条 retired`,
  ];

  let current;
  if (previous) {
    try {
      current = previous.commit === commit ? target : await readRemote(root, previous);
    } catch (error) {
      lines.push(`\n**旧版本无法读取，差异未知。** ${error.message}`);
    }
  }

  const before = current ? new Map([...current.active, ...current.retired]) : new Map();
  const after = new Map([...target.active, ...target.retired]);
  const ids = new Set([...before.keys(), ...after.keys()]);
  let changes = 0;
  for (const id of [...ids].sort()) {
    const from = before.get(id);
    const to = after.get(id);
    const label = current ? changeLabel(from, to) : "目标规则";
    if (!label) continue;
    changes++;
    lines.push(`\n### \`${name}:${id}\` · ${label}`);
    if (from) lines.push("", renderRule("当前", from));
    if (to) lines.push("", renderRule("目标", to));
  }
  if (current && !changes) lines.push("\n规则无变化。");
  return lines.join("\n");
}

async function main(argv) {
  if (argv.length === 1 && argv[0] === "--help") return writeStdout(`${USAGE}\n`);
  const { root, requests } = parseArgs(argv);
  const local = isWorkspaceRuleSourceAbsent(root) ? null : await readLocal(root, null);
  const current = local?.sources ?? new Map();
  const sources = candidateSources(root, current, requests);
  // Validate every target and the combined CORE before attempting any optional baseline reads.
  const targets = await readProject(root, local, { sources });
  const reports = [];
  for (const name of requests.keys()) {
    reports.push(await report(root, current.get(name), targets.get(name)));
  }
  await writeStdout(reports.join("\n\n") + "\n");
}

main(process.argv.slice(2)).catch(error => fail(error.message));
