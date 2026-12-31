import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { git } from "./cli.mjs";

export const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const SOURCE_NAME = /^(?!local$)[A-Za-z][A-Za-z0-9._-]*$/;

// Git hooks can export paths into the calling project. Keep cache operations in their own repo.
export function cacheGit(root, args, options) {
  return git(root, args, {
    ...options,
    env: {
      GIT_DIR: undefined,
      GIT_WORK_TREE: undefined,
      GIT_COMMON_DIR: undefined,
      GIT_INDEX_FILE: undefined,
      GIT_OBJECT_DIRECTORY: undefined,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
      GIT_SHALLOW_FILE: undefined,
      GIT_TERMINAL_PROMPT: "0",
    },
  });
}

function validRepository(repository) {
  if (!repository || repository !== repository.trim() || /^-|[|\x00-\x1f]|^[\w+.-]+::/.test(repository)) return false;
  if (!repository.includes("://")) return true;
  // Only built-in Git transports. The URL becomes part of the public catalog.
  try {
    const url = new URL(repository);
    if (url.password || url.search || url.hash) return false;
    if (url.protocol === "http:" || url.protocol === "https:") return !url.username;
    return ["ssh:", "git+ssh:", "ssh+git:", "git:", "file:"].includes(url.protocol);
  } catch {
    return false;
  }
}

function validateRepository({ name, repository }) {
  if (!SOURCE_NAME.test(name)) throw new Error(`Invalid source name: ${name}`);
  if (!validRepository(repository)) throw new Error(`Invalid Git repository for ${name}`);
}

export function validateSource(source) {
  validateRepository(source);
  if (!OID.test(source.commit)) {
    throw new Error(`Source ${source.name} requires a full normalized commit OID`);
  }
}

function location(project, repository) {
  // Git treats a colon before the first slash as part of a URL or scp-style address.
  const url = /^[^/:]+:/.test(repository) ? repository : path.resolve(project, repository);
  const xdg = process.env.XDG_CACHE_HOME;
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(homedir(), ".cache");
  const key = createHash("sha256").update(url).digest("hex");
  const cache = path.join(base, "rule-steward", "repositories", key);
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  return { cache, url };
}

// Only maintenance previews discover a candidate. Read the branch and its OID in one advertisement.
export function defaultCommit(project, source) {
  validateRepository(source);
  const { cache, url } = location(project, source.repository);
  let output;
  try {
    output = cacheGit(cache, ["ls-remote", "--symref", "--", url, "HEAD"], { timeout: 60000 });
  } catch {
    throw new Error(`Cannot query default branch for ${source.name}`);
  }
  const head = output.split("\n").map(line => line.split("\t")).filter(([, ref]) => ref === "HEAD");
  const commit = head.find(([value]) => OID.test(value))?.[0];
  if (!commit || !head.some(([value]) => value.startsWith("ref: refs/heads/"))) {
    throw new Error(`Cannot resolve default branch for ${source.name}`);
  }
  return commit;
}

export function remoteRoot(project, source) {
  validateSource(source);
  const { cache, url } = location(project, source.repository);
  const { commit } = source;
  const format = commit.length === 64 ? "sha256" : "sha1";
  const root = path.join(cache, `${format}.git`);
  if (!existsSync(root)) {
    // Concurrent readers must only see a complete bare repository.
    const temp = mkdtempSync(path.join(cache, "init-"));
    try {
      cacheGit(temp, ["init", "--bare", "--template=", `--object-format=${format}`]);
      renameSync(temp, root);
    } catch (error) {
      rmSync(temp, { recursive: true, force: true });
      if (!existsSync(path.join(root, "HEAD"))) throw error;
    }
  }
  try {
    cacheGit(root, ["cat-file", "-e", commit]);
  } catch {
    try {
      cacheGit(root, [
        "fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head",
        "--", url, `${commit}:refs/rules/${commit}`,
      ], { timeout: 60000 });
    } catch {
      throw new Error(`Cannot fetch requested commit ${commit}`);
    }
  }
  return root;
}
