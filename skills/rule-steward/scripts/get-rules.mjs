#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { fail as exitWithError, PROJECT_RULES, PUBLIC_RULES, resolveRoot, writeStdout } from "./cli.mjs";
import { isWorkspaceRuleSourceAbsent, lookup, projectCatalog, readLocal, readProject } from "./rule-store.mjs";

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
  "  Maintenance (one registered remote at its pinned commit):",
  "    get-rules.mjs [--root <path>] [--commit <FULL-OID>] --source <name> --catalog",
  "    get-rules.mjs [--root <path>] [--commit <FULL-OID>] --source <name> <name>:<RULE-ID>...",
  "  By default read local rules and explicitly adopted remote rules.",
  "  --source includes unadopted candidates and marks each catalog entry with adopted.",
  "  Remote rules use <SOURCE>:<RULE-ID> and the Commit in the project index.",
  "  Use --public without --source to read only this repository's rules/ using bare IDs.",
  "  With --public in a Git worktree, omit --root or specify the worktree root.",
  "  --commit selects the revision of the repository being queried.",
].join("\n");

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  let root = null;
  let directory = PROJECT_RULES;
  let commit = null;
  let catalog = false;
  let optionalSource = false;
  let candidateSource = null;
  const ids = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) fail("Missing value for --root");
      root = path.resolve(value);
      i += 1;
      continue;
    }
    if (arg === "--public") {
      if (directory === PUBLIC_RULES) fail("Duplicate option: --public");
      directory = PUBLIC_RULES;
      continue;
    }
    if (arg === "--source") {
      if (candidateSource !== null) fail("Duplicate option: --source");
      candidateSource = argv[++i];
      if (!candidateSource || candidateSource.startsWith("--")) fail("Missing value for --source");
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
  if (candidateSource && (directory === PUBLIC_RULES || optionalSource)) {
    fail("--source cannot be combined with --public or --optional-source");
  }
  if (optionalSource && !catalog) fail("--optional-source requires --catalog");
  if (optionalSource && commit !== null) fail("--optional-source only supports workspace catalogs");
  if (!catalog && ids.length === 0) fail(USAGE);

  return { root, directory, commit, catalog, optionalSource, candidateSource, ids };
}

async function main(argv) {
  if (argv.length === 1 && argv[0] === "--help") return writeStdout(`${USAGE}\n`);
  const { root: requestedRoot, directory, commit, catalog, optionalSource, candidateSource, ids } = parseArgs(argv);
  const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicate) fail(`Duplicate requested rule ID: ${duplicate}`);

  const root = resolveRoot(requestedRoot, { commit, directory });
  if (optionalSource && isWorkspaceRuleSourceAbsent(root, directory)) {
    return writeStdout(`${JSON.stringify({ source: { kind: "absent" }, rules: [] }, null, 2)}\n`);
  }
  const local = await readLocal(root, commit, { directory, catalog });
  if (candidateSource && !local.sources.has(candidateSource)) fail(`Unknown source: ${candidateSource}`);
  const { stores, errors } = directory === PUBLIC_RULES
    ? { stores: new Map([["", local]]), errors: [] }
    : await readProject(root, local, { catalog });
  if (errors.length) fail(errors.join("\n"));
  if (catalog) return writeStdout(`${JSON.stringify(projectCatalog(stores, candidateSource), null, 2)}\n`);
  const outputs = ids.map((ref) => lookup(stores, ref, candidateSource));
  return writeStdout(`${outputs.join("\n\n")}\n`);
}

main(process.argv.slice(2)).catch((error) => exitWithError(error.message));
