import assert from "node:assert/strict";
import test from "node:test";
import { core, fails, fixture, namespaces, put, rule, sourceBlock, sources } from "./remote-fixture.mjs";

const constraints = "always/constraints.md";
const request = "| MINI-REQ | active | concerns/request.md | 请求 |";

test("普通目录按来源逐条采纳，维护查询展示指定来源的全部候选和采纳状态", async (t) => {
  const { project, remote, catalog, read, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  await shared.put("index.md", namespaces(core, request));
  await shared.put(constraints, rule("CORE-001", "底线一") + rule("CORE-002", "底线二"));
  await shared.put("concerns/request.md", rule("MINI-REQ-001", "请求"));
  await shared.put("retired.md", "### CORE-003 旧底线\n- 替代：CORE-002\n- 原因：合并\n");
  const oid = await commit(shared.root);
  await put(project, "index.md", namespaces(core) + sources(
    shared.at(oid, ["CORE-001"]),
    sourceBlock("Shared", shared.repo, oid, ["CORE-002", "MINI-REQ-001"]),
  ));
  await put(project, constraints, rule("CORE-002", "本地"));
  const { source, rules } = await catalog();
  assert.deepEqual(rules.map(r => r.ruleRef), ["CORE-002", "Shared:CORE-002", "Shared:MINI-REQ-001", "shared:CORE-001"]);
  assert.deepEqual(Object.keys(rules.at(-1)).sort(), ["appliesTo", "ruleLevel", "ruleRef", "sourceFile", "title", "trigger"]);
  assert.deepEqual(Object.keys(source.remotes[0]).sort(), ["commit", "files", "indexHash", "kind", "name", "repository"]);
  assert.deepEqual(source.remotes[0].files.map(f => f.path), ["rules/always/constraints.md", "rules/concerns/request.md"]);
  assert.equal((await read("CORE-002")).stdout, rule("CORE-002", "本地"));
  await fails(read("shared:CORE-001", "shared:CORE-002"), /not adopted.*shared:CORE-002/i);
  await fails(read("Shared:CORE-001"), /not adopted.*Shared:CORE-001/i);
  await fails(read("shared:CORE-999"), /Rule not found.*shared:CORE-999/);
  assert.match((await read("shared:CORE-003")).stdout, /shared:CORE-003 DEPRECATED[\s\S]*替代：shared:CORE-002/);

  const candidates = await catalog("--source", "shared");
  assert.deepEqual(candidates.source, source);
  assert.deepEqual(candidates.rules.map(r => [r.ruleRef, r.adopted]), [
    ["shared:CORE-001", true], ["shared:CORE-002", false], ["shared:MINI-REQ-001", false],
  ]);
  assert.equal((await read("--source", "shared", "shared:CORE-002")).stdout, rule("shared:CORE-002", "底线二"));
  assert.deepEqual(await catalog(), { source, rules });
});

test("维护模式只能查询声明的指定来源，不能混入其他来源或本地 ID", async (t) => {
  const { project, remote, read, catalog } = await fixture(t);
  const shared = await remote("shared", "底线");
  await put(project, "index.md", sources(shared.entry, sourceBlock("ui", shared.repo, shared.oid)) + namespaces(core));
  await put(project, constraints, rule("CORE-001", "本地"));
  await fails(catalog("--source", "unknown"), /Unknown source: unknown/);
  await fails(catalog("--source", "shared", "--source", "ui"), /Duplicate.*--source/);
  await fails(catalog("--source"), /Missing value.*--source/);
  await fails(catalog("--source", "shared", "--public"), /--public/);
  await fails(catalog("--source", "shared", "--optional-source"), /--optional-source/);
  await fails(read("--source", "shared", "shared:CORE-001", "CORE-001"), /shared.*CORE-001/);
  await fails(read("--source", "shared", "ui:CORE-001"), /shared.*ui:CORE-001/);
});

test("同一远程版本的采纳范围随业务仓提交固定，目录、正文和候选一致", async (t) => {
  const { project, remote, read, catalog, git, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  await shared.put(constraints, rule("CORE-001", "甲") + rule("CORE-002", "乙") + rule("CORE-003", "丙"));
  const oid = await commit(shared.root);
  await git(project, "init", "-q");
  await put(project, "index.md", sources(shared.at(oid)));
  const baseline = await commit(project);
  const original = await catalog();
  await put(project, "index.md", sources(shared.at(oid, ["CORE-001", "CORE-002"])));
  const edited = await catalog();
  assert.notEqual(edited.source.indexHash, original.source.indexHash);
  assert.deepEqual(edited.source.remotes, original.source.remotes);
  assert.deepEqual(edited.rules.map(r => r.ruleRef), ["shared:CORE-001", "shared:CORE-002"]);
  const reviewed = await commit(project);
  await put(project, "index.md", sources(shared.at(oid, ["CORE-001", "CORE-003"])));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-001", "shared:CORE-003"]);

  const pin = ["--commit", baseline];
  assert.deepEqual((await catalog(...pin)).rules, original.rules);
  assert.equal((await read(...pin, "shared:CORE-001")).stdout, rule("shared:CORE-001", "甲"));
  await fails(read(...pin, "shared:CORE-002"), /not adopted/i);
  assert.deepEqual((await catalog(...pin, "--source", "shared")).rules.map(r => r.adopted), [true, false, false]);

  const reviewPin = ["--commit", reviewed];
  assert.deepEqual((await catalog(...reviewPin)).rules, edited.rules);
  assert.equal((await read(...reviewPin, "shared:CORE-002")).stdout, rule("shared:CORE-002", "乙"));
  await fails(read(...reviewPin, "shared:CORE-003"), /not adopted/i);
  assert.deepEqual((await catalog(...reviewPin, "--source", "shared")).rules.map(r => r.adopted), [true, true, false]);
});

test("远程有 CORE 登记或相似前缀不能替代实际采纳，空本地 active CORE 仍有效", async (t) => {
  const { project, remote, catalog, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await shared.put("index.md", namespaces(core, "| CORE-EXT | active | concerns/ext.md | 扩展 |"));
  await shared.put("concerns/ext.md", rule("CORE-EXT-001", "扩展"));
  const index = sources(shared.at(await commit(shared.root), ["CORE-EXT-001"]));
  await put(project, "index.md", index);
  await fails(catalog("--optional-source"), /CORE/);
  await put(project, "index.md", index + namespaces(core.replace("active", "retired")));
  await fails(catalog(), /CORE/);
  await put(project, "index.md", index + namespaces(core));
  await put(project, constraints, "");
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-EXT-001"]);
});

test("清单中的未知或退役 ID 使整个项目读取失败，不能自动替换或只返回本地", async (t) => {
  const { project, remote, read, catalog, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await shared.put("retired.md", "### CORE-002 旧底线\n- 替代：CORE-001\n- 原因：合并\n");
  const oid = await commit(shared.root);
  await put(project, constraints, rule("CORE-001", "本地"));
  for (const [id, error] of [["CORE-002", /retired.*shared:CORE-002/i], ["CORE-999", /unknown.*shared:CORE-999/i]]) {
    await put(project, "index.md", namespaces(core) + sources(shared.at(oid, ["CORE-001", id])));
    await fails(catalog("--optional-source"), error);
    await fails(read("CORE-001"), error);
  }
});

test("未采纳文件的格式错误仍阻止目录、正文、候选查询及升级预览", async (t) => {
  const { project, remote, read, catalog, compare, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await shared.put("index.md", namespaces(core, request));
  await shared.put("concerns/request.md", "### MINI-REQ-001 无正文\n");
  const oid = await commit(shared.root);
  await put(project, "index.md", sources(shared.at(oid)));
  const invalid = /shared.*Missing 级别.*MINI-REQ-001/;
  await fails(catalog(), invalid);
  await fails(read("shared:CORE-001"), invalid);
  await fails(catalog("--source", "shared"), invalid);
  await fails(compare("--source", "shared", "--to", oid), invalid);
});
