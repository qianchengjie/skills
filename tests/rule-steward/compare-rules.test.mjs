import assert from "node:assert/strict";
import { readFile, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { core, fails, fixture, namespaces, put, rule, sources } from "./remote-fixture.mjs";

const constraints = "always/constraints.md";
const retired = (id, reason) => `### ${id} 原标题\n- 替代：无\n- 原因：${reason}\n`;

test("首次接入以默认分支解析候选，确认后按该提交重读，预览不创建项目文件", async (t) => {
  const { project, remote, git, compare, commit } = await fixture(t);
  const shared = await remote("shared", "主分支");
  await git(shared.root, "checkout", "-qb", "release/v2");
  await put(shared.root, constraints, rule("CORE-001", "候选版本"));
  const candidate = await commit(shared.root);
  const args = ["--source", "shared", "--repository", "../shared"];
  const preview = await compare(...args);
  assert.equal(preview.stderr, "");
  assert.match(preview.stdout, /首次接入/);
  assert.ok(preview.stdout.includes(candidate));
  assert.ok(preview.stdout.includes(rule("CORE-001", "候选版本")));
  await put(shared.root, constraints, rule("CORE-001", "分支再次更新"));
  const moved = await commit(shared.root);
  assert.equal((await compare(...args, "--to", candidate)).stdout, preview.stdout);
  assert.ok((await compare(...args)).stdout.includes(moved));
  assert.deepEqual(await readdir(project), []);
  assert.equal(await git(shared.root, "status", "--porcelain"), "");
  assert.equal(await git(shared.root, "rev-parse", "HEAD"), moved);
});

test("同 ID 只改正文也输出完整前后规则，保留示例，省略不变项，跳过中间提交", async (t) => {
  const { project, remote, compare, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "初始");
  const other = rule("CORE-002", "未变化");
  const before = rule("CORE-001", "标题不变").replace("标题不变。", "原正文。") + "  ~~~md\n  ### 示例\n  ~~~\n";
  const after = before.replace("原正文", "新正文");
  await put(shared.root, constraints, before + other);
  const a = await commit(shared.root);
  const index = sources(shared.at(a));
  await put(project, "index.md", index);
  await put(shared.root, constraints, "### CORE-001 中间提交无法解析\n");
  await commit(shared.root);
  await put(shared.root, constraints, after + other);
  const b = await commit(shared.root);
  const diff = (await compare("--source", "shared")).stdout;
  assert.ok(diff.includes(a) && diff.includes(b));
  assert.match(diff, /shared:CORE-001.*修改.*正文/);
  assert.ok(diff.includes(before) && diff.includes(after));
  assert.doesNotMatch(diff, /CORE-002|未变化|中间提交/);
  assert.equal(await readFile(path.join(project, ".agents/rules/index.md"), "utf8"), index);
  assert.equal((await catalog()).source.remotes[0].commit, a);
});

test("63 条规则变更 3 条时只展示这 3 条的原文，重复预览结果一致", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "底线");
  const rules = Array.from({ length: 63 }, (_, i) =>
    rule(`CORE-${String(i + 1).padStart(3, "0")}`, `要求 ${i + 1}`));
  await put(shared.root, constraints, rules.join("\n"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  const changed = [0, 31, 62];
  const next = rules.map((text, index) => changed.includes(index) ? text.replace("规则：", "规则：新版") : text);
  await put(shared.root, constraints, next.join("\n"));
  const args = ["--source", "shared", "--to", await commit(shared.root)];
  const { stdout } = await compare(...args);
  assert.equal((await compare(...args)).stdout, stdout);
  for (const [index, text] of rules.entries()) {
    assert.equal(stdout.includes(text), changed.includes(index));
    assert.equal(stdout.includes(next[index]), changed.includes(index));
  }
});

test("只改 namespace 触发条件也要显示前后条件和原文", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "底线");
  const index = trigger => namespaces(core, `| REQ | active | concerns/request.md | ${trigger} |`);
  const request = rule("REQ-001", "统一处理请求错误");
  await put(shared.root, "concerns/request.md", request);
  await put(shared.root, "index.md", index("发请求"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  await put(shared.root, "index.md", index("读写接口"));
  const { stdout } = await compare("--source", "shared", "--to", await commit(shared.root));
  assert.match(stdout, /shared:REQ-001.*触发条件/);
  assert.doesNotMatch(stdout, /shared:REQ-001.*文件|shared:CORE-001/);
  assert.ok(stdout.includes("发请求") && stdout.includes("读写接口"));
  assert.equal(stdout.split(request).length, 3);
});

test("识别级别、生效条件和仅在索引中改变的触发条件与路由", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "底线");
  const row = "| REQ | active | concerns/request.md | 发请求 |";
  const request = rule("REQ-001", "保持正文");
  await put(shared.root, "index.md", namespaces(core, row));
  await put(shared.root, "concerns/request.md", request);
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  await put(shared.root, constraints, rule("CORE-001", "底线").replace("MUST", "SHOULD").replace("每次任务", "启动时"));
  await put(shared.root, "index.md", namespaces(core, row.replace("concerns/", "domain/").replace("发请求", "读写接口")));
  await put(shared.root, "domain/request.md", request);
  const b = await commit(shared.root);
  const diff = (await compare("--source", "shared", "--to", b)).stdout;
  assert.match(diff, /shared:CORE-001.*级别.*生效条件/);
  assert.match(diff, /shared:REQ-001.*触发条件.*文件/);
  assert.match(diff, /concerns\/request.md.*发请求/);
  assert.match(diff, /domain\/request.md.*读写接口/);
  assert.equal(diff.split(request).length, 3);
});

test("分别报告新增、正常退役、直接删除、复用退役 ID 和丢失的退役记录", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "底线");
  const first = rule("CORE-001", "原文一");
  const second = rule("CORE-002", "原文二");
  const reuse = retired("CORE-003", "已取消");
  const lost = retired("CORE-004", "已失效");
  const kept = retired("CORE-005", "历史保留");
  await put(shared.root, constraints, first + second);
  await put(shared.root, "retired.md", reuse + lost + kept);
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  const replacement = rule("CORE-003", "重复使用的编号");
  const added = rule("CORE-006", "新增底线");
  const record = retired("CORE-001", "正常退役");
  await put(shared.root, constraints, replacement + added);
  await put(shared.root, "retired.md", record + kept);
  const b = await commit(shared.root);
  const diff = (await compare("--source", "shared", "--to", b)).stdout;
  assert.match(diff, /shared:CORE-001.*退役/);
  assert.match(diff, /shared:CORE-002.*历史异常.*未登记退役/);
  assert.match(diff, /shared:CORE-003.*历史异常.*复用/);
  assert.match(diff, /shared:CORE-004.*历史异常.*退役记录消失/);
  assert.doesNotMatch(diff, /CORE-005/);
  assert.match(diff, /shared:CORE-006.*新增/);
  for (const block of [first, second, reuse, lost, replacement, added, record]) assert.ok(diff.includes(block));
});

test("旧版本取不到时明示差异未知，目标不存在、不可解析或有无效退役记录时直接失败", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "可用目标");
  const missing = "1".repeat(40);
  await put(project, "index.md", sources(shared.at(missing)));
  const diff = (await compare("--source", "shared", "--to", shared.oid)).stdout;
  assert.match(diff, /旧版本无法读取，差异未知/);
  assert.ok(diff.includes(missing) && diff.includes(shared.oid));
  assert.ok(diff.includes(rule("CORE-001", "可用目标")));
  assert.doesNotMatch(diff, /新增|规则无变化/);
  await put(project, "index.md", sources(shared.row));
  await fails(compare("--source", "shared", "--to", missing), /shared.*Cannot fetch/);
  await put(shared.root, "retired.md", "### CORE-002 原底线\n- 替代：无\n");
  await fails(compare("--source", "shared", "--to", await commit(shared.root)), /shared.*Missing 原因/);
  await put(shared.root, constraints, "### CORE-001 缺字段\n");
  await fails(compare("--source", "shared", "--to", await commit(shared.root)), /shared.*Missing 级别/);
});

test("只有分隔符的替代字段不能通过升级预览或被查询为无替代", async (t) => {
  const { project, remote, compare, commit, catalog, read } = await fixture(t);
  const shared = await remote("shared", "原底线");
  await put(project, "index.md", sources(shared.row));
  await put(shared.root, constraints, rule("CORE-002", "新底线"));
  await put(shared.root, "retired.md", "### CORE-001 原底线\n- 替代：，\n- 原因：合并\n");
  const target = await commit(shared.root);
  const error = /shared.*Invalid replacement ID.*CORE-001/;
  await fails(compare("--source", "shared", "--to", target), error);
  await put(project, "index.md", sources(shared.at(target)));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-002"]);
  await fails(read("shared:CORE-001"), error);
});

test("多来源预览按目标组合验证 CORE，任一目标或保留来源损坏都不输出部分结果", async (t) => {
  const { project, remote, compare, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "旧底线");
  const ui = await remote("ui", "界面底线");
  const req = "| REQ | active | concerns/request.md | 请求 |";
  await put(ui.root, "index.md", namespaces(req));
  await put(ui.root, "concerns/request.md", rule("REQ-001", "界面请求"));
  const uiOld = await commit(ui.root);
  await put(project, "index.md", sources(shared.row, ui.at(uiOld)));
  const original = await catalog();
  await put(shared.root, "index.md", namespaces(core.replace("active", "retired")));
  await put(shared.root, "retired.md", retired("CORE-001", "已取消"));
  await rm(path.join(shared.root, ".agents/rules", constraints));
  const drop = await commit(shared.root);
  const first = ["--source", "shared", "--to", drop];
  await fails(compare(...first), /CORE namespace must be active/);
  const both = [...first, "--source", "ui", "--to", ui.oid];
  const preview = await compare(...both);
  assert.match(preview.stdout, /shared:CORE-001.*退役/);
  assert.match(preview.stdout, /ui:CORE-001.*新增/);
  assert.deepEqual(await catalog(), original);
  await fails(compare(...first, "--source", "ui", "--to", "1".repeat(40)), /ui.*Cannot fetch/);
  await put(project, "index.md", sources(shared.row, ui.at("2".repeat(40))));
  await fails(compare("--source", "shared"), /ui.*Cannot fetch/);
});

test("缺少默认分支或远程不可达时不把已缓存的版本当成最新版，明确指定提交仍可比较", async (t) => {
  const { project, remote, git, compare, commit } = await fixture(t);
  const shared = await remote("shared", "原文", "sha256");
  await put(project, "index.md", sources(shared.row));
  await put(shared.root, constraints, rule("CORE-001", "变更"));
  const next = await commit(shared.root);
  const first = await compare("--source", "shared");
  assert.ok(first.stdout.includes(next));
  await git(shared.root, "symbolic-ref", "HEAD", "refs/heads/unknown");
  await fails(compare("--source", "shared"), /default branch/);
  await rename(shared.root, shared.root + "-offline");
  await fails(compare("--source", "shared"), /default branch/);
  assert.equal((await compare("--source", "shared", "--to", next)).stdout, first.stdout);
  const same = (await compare("--source", "shared", "--to", shared.oid)).stdout;
  assert.match(same, /规则无变化/);
  assert.doesNotMatch(same, /CORE-001/);
});

test("比较入口拒绝不完整或冲突的来源参数、短哈希和非提交对象", async (t) => {
  const { project, remote, git, compare } = await fixture(t);
  const shared = await remote("shared", "底线");
  await put(project, "index.md", sources(shared.row));
  const tree = await git(shared.root, "rev-parse", "HEAD^{tree}");
  for (const [args, error] of [
    [[], /Usage/],
    [["--source", "unknown"], /Unknown source/],
    [["--source", "local"], /Invalid source name/],
    [["--source", "shared", "--source", "shared"], /Duplicate source/],
    [["--source", "shared", "--to", "main"], /full normalized commit OID/],
    [["--source", "shared", "--to", shared.oid.slice(0, 8)], /full normalized commit OID/],
    [["--source", "shared", "--to", tree], /same commit OID/],
    [["--source", "shared", "--to", shared.oid, "--to", shared.oid], /Duplicate/],
    [["--source", "other", "--repository", "ext::invalid"], /Invalid Git repository/],
    [["--source", "other", "--repository", "../a|b"], /Invalid Git repository/],
    [["--source", "shared", "--repository", "../unexpected"], /does not match/],
  ]) await fails(compare(...args), error);
});
