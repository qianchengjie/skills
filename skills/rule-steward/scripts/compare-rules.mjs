#!/usr/bin/env node

import path from "node:path";
import { fail, resolveRoot, writeStdout } from "./cli.mjs";
import { defaultCommit, OID, SOURCE_NAME } from "./remote.mjs";
import { adoptionSet, isWorkspaceRuleSourceAbsent, readLocal, readProject, readRemote } from "./rule-store.mjs";

const USAGE = `Usage:
  compare-rules.mjs [--root <path>] (--source <name> [--repository <url>] [--to <FULL-OID>] [--rules <ID,ID,...>]
                                    | --remove-source <name>) ...

  Combine --source and --remove-source in one preview, naming each source once.
  --remove-source drops a registered source and all its adopted rules from the preview.
  For a new source supply --repository.
  --rules proposes the complete list of bare IDs for this source. Without --rules,
  keep the existing selection or list candidates for a new source without adopting them.
  Without --to, a list change uses the registered commit. Otherwise discover the default
  branch tip for a new source or upgrade. Use the displayed OID to repeat a preview.
  Writes only to the local Git cache. Prints a Markdown report.`;

function parseArgs(argv) {
  const requests = new Map();
  let request;
  let root = null;
  for (let i = 0; i < argv.length; i += 2) {
    const option = argv[i];
    const value = argv[i + 1];
    if (!["--root", "--source", "--remove-source", "--repository", "--to", "--rules"].includes(option)) {
      fail(`Unknown option: ${option}`);
    }
    if (!value || value.startsWith("--")) fail(`Missing value for ${option}`);
    if (option === "--root") {
      if (root !== null) fail("Duplicate option: --root");
      root = path.resolve(value);
    } else if (option === "--source" || option === "--remove-source") {
      if (!SOURCE_NAME.test(value)) fail(`Invalid source name: ${value}`);
      if (requests.has(value)) fail(`Duplicate source: ${value}`);
      request = { name: value, remove: option === "--remove-source" };
      requests.set(value, request);
    } else {
      if (!request) fail(`${option} requires a preceding --source`);
      if (request.remove) fail(`${option} cannot be combined with --remove-source ${request.name}`);
      const key = option === "--to" ? "commit" : option.slice(2);
      if (request[key]) fail(`Duplicate ${option} for ${request.name}`);
      if (key === "commit" && !OID.test(value)) fail("--to requires a full normalized commit OID");
      request[key] = key === "rules" ? adoptionSet(request.name, value.split(",")) : value;
    }
  }
  if (!requests.size) fail(USAGE);
  return { root: resolveRoot(root), requests };
}

function candidateSources(root, current, requests) {
  const sources = new Map(current);
  const tips = new Map();
  for (const { name, repository, commit, rules, remove } of requests.values()) {
    if (remove) {
      if (!sources.delete(name)) fail(`Unknown source: ${name}`);
      continue;
    }
    const previous = current.get(name);
    if (!previous && !repository) fail(`Unknown source: ${name}. Supply --repository for a new source`);
    if (previous && repository && repository !== previous.repository) {
      fail(`Repository does not match registered source: ${name}`);
    }
    const source = {
      name, repository: repository ?? previous.repository,
      commit: commit ?? (rules ? previous?.commit : undefined),
      rules: rules ?? previous?.rules,
    };
    if (!source.commit) {
      if (!tips.has(source.repository)) tips.set(source.repository, defaultCommit(root, source));
      source.commit = tips.get(source.repository);
    }
    sources.set(name, source);
  }
  return sources;
}

function changeLabel(before, after, adoptedInEither) {
  if (before && !after) {
    return before.status === "active" ? "历史异常（未登记退役）" : "历史异常（退役记录消失）";
  }
  if (before?.status === "retired" && after?.status === "active") return "历史异常（复用退役 ID）";
  if (!adoptedInEither || !after) return null;
  if (after.status === "retired") return "退役";
  if (!before) return null;

  const fields = [
    ["title", "标题"], ["ruleLevel", "级别"], ["appliesTo", "生效条件"],
    ["trigger", "触发条件"], ["sourceFile", "文件"], ["ruleText", "正文"],
  ];
  const changed = fields.filter(([key]) => before[key] !== after[key]).map(([, label]) => label);
  if (!changed.length && before.markdown !== after.markdown) changed.push("规则块");
  return changed.length ? `修改（${changed.join("、")}）` : null;
}

function renderRule(label, rule) {
  const location = rule.status === "active" ? `${rule.sourceFile} · ${rule.trigger}` : rule.sourceFile;
  // A rule may itself contain fenced examples.
  let fence = "~~~";
  for (const [marker] of rule.markdown.matchAll(/~{3,}/g)) {
    if (marker.length >= fence.length) fence = "~".repeat(marker.length + 1);
  }
  return `**${label} · ${rule.status}** ${location}\n\n${fence}md\n${rule.markdown}\n${fence}`;
}

async function report(root, previous, target) {
  const { name, repository } = target?.source ?? previous;
  const lines = [
    `## ${name}\n\n- Git 仓库 \`${repository}\``,
    previous ? `- 当前提交 \`${previous.commit}\`` : "- 首次接入",
  ];
  if (target) {
    lines.push(
      `- 目标提交 \`${target.source.commit}\``,
      `- 目标规则 ${target.active.size} 条 active，${target.retired.size} 条 retired`,
      target.adopted ? `- 拟采纳 ${target.adopted.size} 条` : "- 仅查看候选，尚未指定采纳清单",
    );
  } else {
    lines.push(`- 移除来源，取消采纳 ${previous.rules.size} 条`);
  }

  let current;
  if (previous) {
    try {
      current = previous.commit === target?.source.commit ? target : await readRemote(root, previous);
    } catch (error) {
      lines.push(`\n**旧版本无法读取，差异未知。** ${error.message}`);
    }
  }

  const before = current ? new Map([...current.active, ...current.retired]) : new Map();
  if (!target) {
    for (const id of [...previous.rules].sort()) {
      lines.push(`\n### \`${name}:${id}\` · 取消采纳`);
      if (before.has(id)) lines.push("", renderRule("当前", before.get(id)));
    }
    return lines.join("\n");
  }
  const after = new Map([...target.active, ...target.retired]);
  const ids = new Set([...before.keys(), ...after.keys(), ...(previous?.rules ?? [])]);
  const candidates = [];
  let changes = 0;
  for (const id of [...ids].sort()) {
    const from = before.get(id);
    const to = after.get(id);
    const wasAdopted = previous?.rules.has(id) ?? false;
    const willAdopt = target.adopted?.has(id) ?? false;
    if (current && !from && to?.status === "active" && !willAdopt) {
      candidates.push(`- \`${name}:${id}\` · ${to.title}（${to.ruleLevel}）`);
      continue;
    }

    const labels = [];
    if (wasAdopted !== willAdopt) labels.push(willAdopt ? "新增采纳" : "取消采纳");
    const change = changeLabel(from, to, wasAdopted || willAdopt);
    if (change) labels.push(change);
    if (!target.adopted && to?.status === "active") labels.push("候选规则");
    if (!current && willAdopt && !labels.length) labels.push("目标规则");
    if (!labels.length) continue;
    changes++;
    lines.push(`\n### \`${name}:${id}\` · ${labels.join(" · ")}`);
    if (from && (wasAdopted || change)) lines.push("", renderRule("当前", from));
    if (to && (willAdopt || change || !target.adopted)) lines.push("", renderRule("目标", to));
  }
  if (candidates.length) lines.push("\n### 新增候选（未采纳）\n", ...candidates);
  if (current && !changes && !candidates.length) lines.push("\n已采纳规则无变化。");
  return lines.join("\n");
}

async function main(argv) {
  if (argv.length === 1 && argv[0] === "--help") return writeStdout(`${USAGE}\n`);
  const { root, requests } = parseArgs(argv);
  const local = isWorkspaceRuleSourceAbsent(root) ? null : await readLocal(root, null);
  const current = local?.sources ?? new Map();
  const sources = candidateSources(root, current, requests);
  const { stores, errors } = await readProject(root, local, { sources });
  const reports = [];
  for (const name of requests.keys()) {
    reports.push(await report(root, current.get(name), stores.get(name)));
  }
  const output = reports.join("\n\n") + "\n";
  // Keep the evidence for resolving a retired or missing ID, without reporting a valid preview.
  if (errors.length) {
    process.exitCode = 1;
    process.stderr.write(`无法采用该配置\n${errors.join("\n")}\n\n${output}`);
    return;
  }
  await writeStdout(output);
}

main(process.argv.slice(2)).catch(error => fail(error.message));
