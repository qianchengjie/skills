import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export const PROJECT_RULES = ".agents/rules";
export const PUBLIC_RULES = "rules";

export function fail(message) {
  console.error(message);
  process.exit(1);
}

// A public workspace path must refer to the same files Git can publish under rules/.
export function workspaceRulePath(root, repoPath) {
  const parts = repoPath.split("/");
  if (parts[0] !== PUBLIC_RULES) return path.join(root, repoPath);
  let file = root;
  for (const part of parts) {
    file = path.join(file, part);
    if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
      fail(`Unexpected symbolic link in public rule path: ${file}`);
    }
  }
  return file;
}

export function writeStdout(output) {
  return new Promise((resolve, reject) => {
    process.stdout.write(output, (error) => error ? reject(error) : resolve());
  });
}

export function git(root, args, options = {}) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
    env: { ...process.env, ...options.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
  });
}

export function resolveRoot(requestedRoot, { commit = null, directory = PROJECT_RULES } = {}) {
  if (requestedRoot !== null && commit === null && directory === PROJECT_RULES) return requestedRoot;
  const start = requestedRoot ?? process.cwd();
  const explicitPublic = directory === PUBLIC_RULES && requestedRoot !== null;
  // An initialization target may not exist yet. Check its nearest existing parent before writing.
  let probe = start;
  if (explicitPublic) {
    while (!existsSync(probe) && probe !== path.dirname(probe)) probe = path.dirname(probe);
  }
  let topLevel;
  try {
    topLevel = git(probe, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
  } catch {
    if (commit !== null) fail(`Not a Git repository: ${start}`);
    // A failed Git lookup inside a worktree must not redirect reads or writes to a subdirectory.
    for (let dir = start; ; dir = path.dirname(dir)) {
      if (existsSync(path.join(dir, ".git"))) fail(`Cannot inspect Git repository: ${dir}`);
      if (dir === path.dirname(dir)) return start;
    }
  }
  const root = realpathSync(topLevel);
  if (explicitPublic && (probe !== start || realpathSync(start) !== root)) {
    fail(`--public requires --root to point to the Git worktree root: ${root}`);
  }
  return root;
}
