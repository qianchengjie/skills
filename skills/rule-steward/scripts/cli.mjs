import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export function fail(message) {
  console.error(message);
  process.exit(1);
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

export function resolveRoot(requestedRoot, commit = null) {
  if (requestedRoot !== null && commit === null) return requestedRoot;
  const start = requestedRoot ?? process.cwd();
  let topLevel;
  try {
    topLevel = git(start, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
  } catch {
    if (commit !== null) fail(`Not a Git repository: ${start}`);
    // A failed Git lookup inside a worktree must not redirect reads or writes to a subdirectory.
    for (let dir = start; ; dir = path.dirname(dir)) {
      if (existsSync(path.join(dir, ".git"))) fail(`Cannot inspect Git repository: ${dir}`);
      if (dir === path.dirname(dir)) return start;
    }
  }
  return realpathSync(topLevel);
}
