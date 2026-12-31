import assert from "node:assert/strict";
import { mkdir, readFile, readdir, rm, symlink } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { core, exec, fails, fixture, initializer, namespaces, put, reader, rule, sources } from "./remote-fixture.mjs";

const constraints = "always/constraints.md";
const absent = { source: { kind: "absent" }, rules: [] };

test("初始化和查询的帮助说明公共模式，重复或缺值的参数不会改变目标", async (t) => {
  const { project, env } = await fixture(t);
  for (const script of [initializer, reader]) {
    const run = (...args) => exec(process.execPath, [script, ...args], { cwd: project, env });
    assert.match((await run("--help")).stdout, /--public/);
    await fails(run("--public", "--public"), /Duplicate option: --public/);
    await fails(run("--root", "--public"), /Missing value for --root/);
  }
  assert.deepEqual(await readdir(project), []);
});

test("公共模式拒绝显式指定 Git 子目录，初始化不写入子目录或仓根", async (t) => {
  const { project, env, git, readAt, commit } = await fixture(t);
  await git(project, "init", "-q");
  const nested = path.join(project, "package");
  const agents = path.join(project, ".agents");
  await mkdir(nested);
  await mkdir(agents);
  const error = /--public.*--root.*Git worktree root/;
  for (const root of [nested, agents, path.join(project, "missing")]) {
    await fails(exec(process.execPath, [initializer, "--public", "--root", root], { env }), error);
    await fails(readAt(root, "--public", "--catalog", "--optional-source"), error);
  }
  assert.deepEqual(await readdir(nested), []);
  assert.deepEqual(await readdir(agents), []);
  assert.deepEqual((await readdir(project)).sort(), [".agents", ".git", "package"]);

  await put(project, "index.md", namespaces(core));
  await put(project, constraints, rule("CORE-001", "自身底线"));
  await put(project, "index.md", namespaces(), "rules");
  const oid = await commit(project);
  await fails(readAt(agents, "--public", "CORE-001"), error);
  await fails(readAt(nested, "--public", "--catalog", "--commit", oid), error);
  assert.equal((await readAt(project, "CORE-001")).stdout, rule("CORE-001", "自身底线"));
});

test("公共模式从子目录启动时自动定位仓根，非 Git 项目保留显式目录", async (t) => {
  const { project, env, git, catalog, readAt } = await fixture(t);
  const nested = path.join(project, "package");
  await mkdir(nested);
  await git(project, "init", "-q");
  const run = (script, ...args) => exec(process.execPath, [script, "--public", ...args], { cwd: nested, env });
  await run(initializer);
  const empty = await catalog("--public");
  assert.deepEqual(JSON.parse((await run(reader, "--catalog")).stdout), empty);
  assert.deepEqual(await readdir(nested), []);

  await put(project, "index.md", namespaces(core), "rules");
  await put(project, constraints, rule("CORE-001", "首条公共底线"), "rules");
  assert.equal((await run(reader, "CORE-001")).stdout, rule("CORE-001", "首条公共底线"));
  assert.deepEqual(await catalog("--optional-source"), absent);

  const standalone = path.join(env.HOME, "standalone");
  await run(initializer, "--root", standalone);
  assert.deepEqual(JSON.parse((await readAt(standalone, "--public", "--catalog")).stdout), empty);
});

test("显式初始化公共目录只写空的 Namespaces，默认初始化和查询仍独立", async (t) => {
  const { project, catalog, env, git, commit } = await fixture(t);
  const init = (...args) => exec(process.execPath, [initializer, "--root", project, ...args], { env });
  await git(project, "init", "-q");
  const result = await init("--public");
  assert.doesNotMatch(result.stdout, /AGENTS\.md/);
  assert.deepEqual(await readdir(path.join(project, "rules")), ["index.md"]);
  const index = await readFile(path.join(project, "rules/index.md"), "utf8");
  assert.match(index, /## Namespaces/);
  assert.doesNotMatch(index, /CORE|## Sources/);
  await fails(init("--public"), /Refusing to overwrite/);
  const empty = await catalog("--public");
  assert.deepEqual(empty.rules, []);
  assert.deepEqual(empty.source.files, []);
  assert.equal(empty.source.kind, "workspace");
  await commit(project);
  assert.deepEqual(await catalog("--optional-source"), absent);
  await fails(catalog(), /Missing rules index: .*\.agents\/rules\/index\.md/);
  await init();
  assert.equal((await catalog()).source.files[0].path, ".agents/rules/always/constraints.md");
  assert.deepEqual(await catalog("--public"), empty);
  await rm(path.join(project, "rules"), { recursive: true });
  await fails(catalog("--public", "--optional-source"), /Missing rules index/);
});

test("同一仓库的自身规则、未提交的公共规则和已发布版本各自按目标读取", async (t) => {
  const { project, remote, readAt, read, compare, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await put(shared.root, "index.md", namespaces(core));
  await put(shared.root, constraints, rule("CORE-001", "自身底线"));
  await shared.put("retired.md", "### CORE-002 旧底线\n- 替代：CORE-001\n- 原因：合并\n");
  const oid = await commit(shared.root);
  await shared.put(constraints, rule("CORE-001", "公共草稿"));
  await put(project, "index.md", sources(shared.at(oid)));
  const local = (...args) => readAt(shared.root, ...args);
  assert.equal((await local("CORE-001")).stdout, rule("CORE-001", "自身底线"));
  assert.equal((await local("--public", "CORE-001")).stdout, rule("CORE-001", "公共草稿"));
  assert.equal((await local("--commit", oid, "CORE-001")).stdout, rule("CORE-001", "自身底线"));
  assert.equal((await local("--public", "--commit", oid, "CORE-001")).stdout, rule("CORE-001", "公共底线"));
  assert.match((await local("--public", "CORE-002")).stdout, /替代：CORE-001\n/);
  await fails(local("--public", "shared:CORE-001"), /Unknown source: shared/);
  assert.equal((await read("shared:CORE-001")).stdout, rule("shared:CORE-001", "公共底线"));
  assert.match((await read("shared:CORE-002")).stdout, /替代：shared:CORE-001\n/);
  const diff = await compare("--source", "shared", "--to", shared.oid);
  assert.match(diff.stdout, /shared:CORE-002/);
  assert.doesNotMatch(diff.stdout, /自身底线|公共草稿|shared:CORE-001/);
});

test("公共初始化和工作区查询不会沿符号链接进入项目自身的规则目录", async (t) => {
  const { project, catalog, env } = await fixture(t);
  const local = path.join(project, ".agents/rules");
  const published = path.join(project, "rules");
  await mkdir(local, { recursive: true });
  await symlink(".agents/rules", published);
  const init = () => exec(process.execPath, [initializer, "--root", project, "--public"], { env });
  await fails(init(), /[Ss]ymbolic link/);
  assert.deepEqual(await readdir(local), []);
  await put(project, "index.md", namespaces(core));
  await put(project, constraints, rule("CORE-001", "自身底线"));
  await fails(catalog("--public"), /[Ss]ymbolic link/);
  await rm(published);
  await put(project, "index.md", namespaces(core), "rules");
  await symlink("../.agents/rules/always", path.join(published, "always"));
  await fails(catalog("--public"), /[Ss]ymbolic link/);
  assert.equal((await catalog()).rules[0].title, "自身底线");
});

test("只有自身规则的提交不能提供远程规则，升级预览也不回退到自身目录", async (t) => {
  const { project, remote, readAt, catalog, compare, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await rm(path.join(shared.root, "rules"), { recursive: true });
  await put(shared.root, "index.md", namespaces(core));
  await put(shared.root, constraints, rule("CORE-001", "自身底线"));
  const oid = await commit(shared.root);
  assert.deepEqual(JSON.parse((await readAt(shared.root, "--public", "--catalog", "--optional-source")).stdout), absent);
  await put(project, "index.md", sources(shared.at(oid)));
  const missing = /Source shared: Missing rules index: .*\/rules\/index\.md/;
  await fails(catalog("--optional-source"), missing);
  await fails(compare("--source", "shared", "--to", oid), missing);
  const preview = await compare("--source", "shared", "--to", shared.oid);
  assert.match(preview.stdout, /旧版本无法读取，差异未知/);
  assert.doesNotMatch(preview.stdout, /自身底线/);
});

test("公共索引拒绝 Sources 声明，围栏内的示例不参与登记", async (t) => {
  const { project, remote, readAt, catalog, compare, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const declaration = sources(shared.entry).replace("## Sources", "##  Sources ##");
  await shared.put("index.md", `~~~md\n${declaration}~~~\n${namespaces(core)}`);
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  assert.equal((await catalog()).rules[0].ruleRef, "shared:CORE-001");
  await shared.put("index.md", declaration + namespaces(core));
  const oid = await commit(shared.root);
  const invalid = /Sources.*rules\/index\.md/;
  await fails(readAt(shared.root, "--public", "--catalog"), invalid);
  await fails(compare("--source", "shared", "--to", oid), invalid);
  await put(project, "index.md", sources(shared.at(oid)));
  await fails(catalog(), invalid);
});
