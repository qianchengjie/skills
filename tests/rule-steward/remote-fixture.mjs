import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const exec = promisify(execFile);
export const reader = fileURLToPath(new URL("../../skills/rule-steward/scripts/get-rules.mjs", import.meta.url));
export const initializer = fileURLToPath(new URL("../../skills/rule-steward/scripts/init-rules.mjs", import.meta.url));
export const comparer = fileURLToPath(new URL("../../skills/rule-steward/scripts/compare-rules.mjs", import.meta.url));
export const core = "| CORE | active | always/constraints.md | 每次任务必读 |";
export const namespaces = (...rows) => [
  "## Namespaces", "", "| Namespace | 状态 | 文件 | 触发条件 |", "| --- | --- | --- | --- |", ...rows, "",
].join("\n");
export const sources = (...blocks) => ["## Sources", ...blocks].join("\n\n") + "\n";
export const sourceBlock = (name, repo, oid, ids = ["CORE-001"]) => [
  `### ${name}`, "", `- Git 仓库：${repo}`, `- Commit：${oid}`, "", "#### Rules", "",
  ...ids.map(id => `- ${id}`),
].join("\n");
export const rule = (id, title) => `### ${id} ${title}

- 级别：MUST
- 生效条件：每次任务
- 规则：${title}。
`;

export async function put(root, file, content, directory = ".agents/rules") {
  const target = path.join(root, directory, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
}

export async function fails(command, pattern) {
  await assert.rejects(command, (error) => {
    assert.equal(error.stdout, "");
    assert.match(error.stderr, pattern);
    return true;
  });
}

export async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rule-sources-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    HOME: dir,
    XDG_CACHE_HOME: path.join(dir, "cache"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
  };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_") && !["GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL"].includes(key)) delete env[key];
  }
  const project = path.join(dir, "project");
  await mkdir(project);
  const git = async (root, ...args) => (await exec("git", ["-C", root, ...args], { env })).stdout.trim();
  const readAt = (root, ...args) => exec(process.execPath, [reader, "--root", root, ...args], { env });
  const read = (...args) => readAt(project, ...args);
  const compare = (...args) => exec(process.execPath, [comparer, "--root", project, ...args], { env });
  const catalog = async (...args) => JSON.parse((await read("--catalog", ...args)).stdout);
  async function commit(root) {
    await git(root, "add", "--all", "--", ".");
    await git(root, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "登记规则");
    return git(root, "rev-parse", "HEAD");
  }
  async function remote(name, title, format = "sha1") {
    const root = path.join(dir, name);
    const putPublic = (file, content) => put(root, file, content, "rules");
    await putPublic("index.md", namespaces(core));
    await putPublic("always/constraints.md", rule("CORE-001", title));
    await git(root, "init", "-q", "-b", "main", `--object-format=${format}`);
    const repo = pathToFileURL(root).href;
    const oid = await commit(root);
    const at = (version, ids) => sourceBlock(name, repo, version, ids);
    return { root, repo, oid, at, entry: at(oid), put: putPublic };
  }
  return { project, git, read, readAt, compare, catalog, commit, remote, env };
}
