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
  await shared.put(constraints, rule("CORE-001", "候选版本"));
  const candidate = await commit(shared.root);
  const args = ["--source", "shared", "--repository", "../shared"];
  const preview = await compare(...args);
  assert.equal(preview.stderr, "");
  assert.match(preview.stdout, /首次接入/);
  assert.ok(preview.stdout.includes(candidate));
  assert.ok(preview.stdout.includes(rule("CORE-001", "候选版本")));
  await shared.put(constraints, rule("CORE-001", "分支再次更新"));
  const moved = await commit(shared.root);
  assert.equal((await compare(...args, "--to", candidate)).stdout, preview.stdout);
  assert.ok((await compare(...args)).stdout.includes(moved));
  assert.deepEqual(await readdir(project), []);
  assert.equal(await git(shared.root, "status", "--porcelain"), "");
  assert.equal(await git(shared.root, "rev-parse", "HEAD"), moved);
});

test("首次发现可以先看无 CORE 的候选，指定清单后才校验项目底线", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const api = await remote("api", "初版");
  await api.put("index.md", namespaces("| MINI-REQ | active | concerns/request.md | 请求 |"));
  const request = rule("MINI-REQ-001", "请求校验");
  await api.put("concerns/request.md", request + rule("MINI-REQ-002", "第二条"));
  const args = ["--source", "api", "--repository", api.repo, "--to", await commit(api.root)];
  const preview = (await compare(...args)).stdout;
  assert.match(preview, /候选.*未.*采纳|尚未.*采纳/);
  assert.ok(preview.includes(request) && preview.includes("第二条"));
  await fails(compare(...args, "--rules", "MINI-REQ-001"), /CORE/);
  const base = await remote("base", "公共底线");
  const both = [...args, "--rules", "MINI-REQ-001", "--source", "base", "--repository", base.repo, "--to", base.oid];
  await fails(compare(...both), /CORE/);
  assert.match((await compare(...both, "--rules", "CORE-001")).stdout, /base:CORE-001.*采纳/);
  assert.deepEqual(await readdir(project), []);
  await put(project, "index.md", namespaces(core));
  await put(project, constraints, "");
  const selected = (await compare(...args, "--rules", "MINI-REQ-001")).stdout;
  assert.match(selected, /api:MINI-REQ-001.*采纳/);
  assert.ok(selected.includes(request));
  assert.doesNotMatch(selected, /api:MINI-REQ-002.*新增采纳/);
});

test("只调整清单按当前固定提交比较，显示增减并保留实际项目配置", async (t) => {
  const { project, remote, compare, catalog, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  const first = rule("CORE-001", "继续使用");
  const second = rule("CORE-002", "原有");
  const third = rule("CORE-003", "候选");
  await shared.put(constraints, first + second + third);
  const pinned = await commit(shared.root);
  await put(project, "index.md", sources(shared.at(pinned, ["CORE-001", "CORE-002"])));
  const original = await catalog();
  await shared.put(constraints, rule("CORE-001", "远端新版本"));
  const next = await commit(shared.root);
  await rename(shared.root, shared.root + "-offline");
  const args = ["--source", "shared", "--rules", "CORE-001,CORE-003"];
  const diff = (await compare(...args)).stdout;
  assert.ok(diff.includes(pinned) && !diff.includes(next));
  assert.match(diff, /shared:CORE-002.*取消采纳/);
  assert.match(diff, /shared:CORE-003.*新增采纳/);
  assert.ok(diff.includes(second) && diff.includes(third));
  assert.doesNotMatch(diff, /CORE-001/);
  assert.equal((await compare(...args, "--to", pinned)).stdout, diff);
  assert.deepEqual(await catalog(), original);
});

test("唯一采纳项退役后可预览整源移除，只取消当前采纳项并保留其他来源", async (t) => {
  const { project, remote, compare, catalog, commit } = await fixture(t);
  const base = await remote("base", "公共底线");
  const ui = await remote("ui", "初版");
  const selected = rule("UI-001", "按钮文案");
  const other = rule("UI-002", "颜色");
  await ui.put("index.md", namespaces("| UI | active | concerns/ui.md | 界面 |"));
  await ui.put("concerns/ui.md", selected + other);
  const pinned = await commit(ui.root);
  const index = sources(base.entry, ui.at(pinned, ["UI-001"]));
  await put(project, "index.md", index);
  const original = await catalog();
  await ui.put("concerns/ui.md", other);
  await ui.put("retired.md", retired("UI-001", "组件已停用"));
  const next = await commit(ui.root);
  await fails(compare("--source", "ui", "--to", next), /Retired.*ui:UI-001/);

  await rename(ui.root, ui.root + "-offline");
  const { stdout, stderr } = await compare("--remove-source", "ui");
  assert.equal(stderr, "");
  assert.match(stdout, /移除来源/);
  assert.match(stdout, /ui:UI-001.*取消采纳/);
  assert.ok(stdout.includes(ui.repo) && stdout.includes(pinned) && stdout.includes(selected));
  assert.ok(!stdout.includes(next));
  assert.doesNotMatch(stdout, /UI-002|base:CORE-001|历史异常|退役|候选/);
  assert.equal(await readFile(path.join(project, ".agents/rules/index.md"), "utf8"), index);
  assert.deepEqual(await catalog(), original);
});

test("移除唯一底线时按最终组合校验，浏览新来源不算接替，显式采纳或保留本地底线可通过", async (t) => {
  const { project, remote, compare, catalog } = await fixture(t);
  const first = await remote("first", "原底线");
  const second = await remote("second", "新底线");
  await put(project, "index.md", sources(first.entry));
  const remove = ["--remove-source", "first"];
  const discover = ["--source", "second", "--repository", second.repo, "--to", second.oid];
  await fails(compare(...remove), /CORE namespace/);
  await fails(compare(...remove, ...discover), /CORE namespace/);
  const adopt = [...discover, "--rules", "CORE-001"];
  for (const args of [[...remove, ...adopt], [...adopt, ...remove]]) {
    const { stdout } = await compare(...args);
    assert.match(stdout, /first:CORE-001.*取消采纳/);
    assert.match(stdout, /second:CORE-001.*新增采纳/);
  }
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["first:CORE-001"]);
  await put(project, "index.md", sources(first.entry) + namespaces(core));
  await put(project, constraints, "");
  assert.match((await compare(...remove)).stdout, /first:CORE-001.*取消采纳/);
});

test("移除来源的旧提交不可读时仍列出全部取消项并提示风险，保留来源损坏时整批失败", async (t) => {
  const { project, remote, compare } = await fixture(t);
  const shared = await remote("shared", "底线");
  const extra = await remote("extra", "其他底线");
  const missing = "1".repeat(40);
  const entry = extra.at(missing, ["CORE-001", "REQ-003"]);
  await put(project, "index.md", sources(shared.entry, entry));
  const { stdout } = await compare("--remove-source", "extra");
  assert.ok(stdout.includes(missing));
  assert.match(stdout, /旧版本无法读取，差异未知/);
  assert.match(stdout, /extra:CORE-001.*取消采纳/);
  assert.match(stdout, /extra:REQ-003.*取消采纳/);
  await put(project, "index.md", sources(shared.at(missing), entry));
  await fails(compare("--remove-source", "extra"), /shared.*Cannot fetch/);
});

test("升级只展开采纳项的变化，新增候选只列摘要，未采纳项的普通修改或退役不干扰", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  const original = rule("CORE-001", "原文");
  const updated = rule("CORE-001", "变更");
  const added = rule("CORE-004", "新增候选").replace("新增候选。", "候选完整正文。");
  await shared.put(constraints, original + rule("CORE-002", "无关") + rule("CORE-003", "待退役"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  await shared.put(constraints, updated + rule("CORE-002", "无关修改") + added);
  await shared.put("retired.md", retired("CORE-003", "取消"));
  const args = ["--source", "shared", "--to", await commit(shared.root)];
  const diff = (await compare(...args)).stdout;
  assert.ok(diff.includes(original) && diff.includes(updated));
  assert.match(diff, /shared:CORE-004.*新增候选/);
  assert.doesNotMatch(diff, /CORE-002|CORE-003|候选完整正文/);
  const combined = (await compare(...args, "--rules", "CORE-001,CORE-004")).stdout;
  assert.match(combined, /shared:CORE-004.*新增采纳/);
  assert.ok(combined.includes(original) && combined.includes(updated) && combined.includes(added));
});

test("采纳项退役或消失时预览保留原因与原文并阻止沿用，替代须明确选入", async (t) => {
  const { project, remote, compare, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "初版");
  const original = rule("CORE-001", "原底线");
  await shared.put(constraints, original + rule("CORE-002", "直接删除") + rule("CORE-003", "保留"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ["CORE-001", "CORE-002", "CORE-003"])));
  const replacement = rule("CORE-004", "替代底线").replace("替代底线。", "替代正文。");
  await shared.put(constraints, rule("CORE-003", "保留") + replacement);
  await shared.put("retired.md", "### CORE-001 原底线\n- 替代：CORE-004\n- 原因：并入新底线\n");
  const args = ["--source", "shared", "--to", await commit(shared.root)];
  await assert.rejects(compare(...args), error => {
    assert.equal(error.stdout, "");
    assert.match(error.stderr, /shared:CORE-001.*退役/);
    assert.match(error.stderr, /shared:CORE-002.*未登记退役/);
    assert.ok(error.stderr.includes(original) && error.stderr.includes("并入新底线"));
    assert.match(error.stderr, /替代：CORE-004/);
    assert.doesNotMatch(error.stderr, /替代正文/);
    return true;
  });
  const remove = (await compare(...args, "--rules", "CORE-003")).stdout;
  assert.match(remove, /shared:CORE-001.*退役/);
  assert.doesNotMatch(remove, /替代正文/);
  const replace = (await compare(...args, "--rules", "CORE-003,CORE-004")).stdout;
  assert.match(replace, /shared:CORE-004.*新增采纳/);
  assert.ok(replace.includes(replacement));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-001", "shared:CORE-002", "shared:CORE-003"]);
});

test("升级阻塞时即使变更原文很长，也能从管道读到末尾的退役证据", async (t) => {
  const { project, remote, compare, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  const text = rule("CORE-001", "示例").replace("示例。", "示例".repeat(50000));
  await shared.put(constraints, text + rule("CORE-002", "旧要求"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ["CORE-001", "CORE-002"])));
  await shared.put(constraints, rule("CORE-001", "新版"));
  await shared.put("retired.md", retired("CORE-002", "已由上游统一处理"));
  await assert.rejects(compare("--source", "shared", "--to", await commit(shared.root)), error => {
    assert.equal(error.code, 1);
    assert.equal(error.stdout, "");
    assert.ok(error.stderr.includes("原因：已由上游统一处理"));
    return true;
  });
});

test("同 ID 只改正文也输出完整前后规则，保留示例，省略不变项，跳过中间提交", async (t) => {
  const { project, remote, compare, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "初始");
  const other = rule("CORE-002", "未变化");
  const before = rule("CORE-001", "标题不变").replace("标题不变。", "原正文。") + "  ~~~md\n  ### 示例\n  ~~~\n";
  const after = before.replace("原正文", "新正文");
  await shared.put(constraints, before + other);
  const a = await commit(shared.root);
  const index = sources(shared.at(a));
  await put(project, "index.md", index);
  await shared.put(constraints, "### CORE-001 中间提交无法解析\n");
  await commit(shared.root);
  await shared.put(constraints, after + other);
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
  const ids = Array.from({ length: 63 }, (_, i) => `CORE-${String(i + 1).padStart(3, "0")}`);
  const rules = ids.map((id, i) => rule(id, `要求 ${i + 1}`));
  await shared.put(constraints, rules.join("\n"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ids)));
  const changed = [0, 31, 62];
  const next = rules.map((text, index) => changed.includes(index) ? text.replace("规则：", "规则：新版") : text);
  await shared.put(constraints, next.join("\n"));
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
  await shared.put("concerns/request.md", request);
  await shared.put("index.md", index("发请求"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ["CORE-001", "REQ-001"])));
  await shared.put("index.md", index("读写接口"));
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
  await shared.put("index.md", namespaces(core, row));
  await shared.put("concerns/request.md", request);
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ["CORE-001", "REQ-001"])));
  await shared.put(constraints, rule("CORE-001", "底线").replace("MUST", "SHOULD").replace("每次任务", "启动时"));
  await shared.put("index.md", namespaces(core, row.replace("concerns/", "domain/").replace("发请求", "读写接口")));
  await shared.put("domain/request.md", request);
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
  await shared.put(constraints, first + second);
  await shared.put("retired.md", reuse + lost + kept);
  await put(project, "index.md", sources(shared.at(await commit(shared.root), ["CORE-001", "CORE-002"])));
  const replacement = rule("CORE-003", "重复使用的编号");
  const added = rule("CORE-006", "新增底线");
  const record = retired("CORE-001", "正常退役");
  await shared.put(constraints, replacement + added);
  await shared.put("retired.md", record + kept);
  const b = await commit(shared.root);
  const diff = (await compare("--source", "shared", "--to", b, "--rules", "CORE-006")).stdout;
  assert.match(diff, /shared:CORE-001.*退役/);
  assert.match(diff, /shared:CORE-002.*历史异常.*未登记退役/);
  assert.match(diff, /shared:CORE-003.*历史异常.*复用/);
  assert.match(diff, /shared:CORE-004.*历史异常.*退役记录消失/);
  assert.doesNotMatch(diff, /CORE-005/);
  assert.match(diff, /shared:CORE-006.*新增/);
  assert.match(diff, /active\*\* rules\/always\/constraints\.md/);
  assert.match(diff, /retired\*\* rules\/retired\.md/);
  assert.doesNotMatch(diff, /\.agents\/rules\//);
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
  await shared.put(constraints, rule("CORE-002", "替代规则"));
  await shared.put("retired.md", retired("CORE-001", "已取消"));
  const resolved = await compare("--source", "shared", "--to", await commit(shared.root), "--rules", "CORE-002");
  assert.match(resolved.stdout, /旧版本无法读取，差异未知/);
  assert.match(resolved.stdout, /shared:CORE-001.*取消采纳.*退役/);
  assert.match(resolved.stdout, /原因：已取消/);
  await put(project, "index.md", sources(shared.entry));
  await fails(compare("--source", "shared", "--to", missing), /shared.*Cannot fetch/);
  await shared.put("retired.md", "### CORE-002 原底线\n- 替代：无\n");
  await fails(compare("--source", "shared", "--to", await commit(shared.root)), /shared.*Missing 原因/);
  await shared.put(constraints, "### CORE-001 缺字段\n");
  await fails(compare("--source", "shared", "--to", await commit(shared.root)), /shared.*Missing 级别/);
});

test("只有分隔符的替代字段不能通过升级预览或被查询为无替代", async (t) => {
  const { project, remote, compare, commit, catalog, read } = await fixture(t);
  const shared = await remote("shared", "原底线");
  await put(project, "index.md", sources(shared.entry));
  await shared.put(constraints, rule("CORE-002", "新底线"));
  await shared.put("retired.md", "### CORE-001 原底线\n- 替代：，\n- 原因：合并\n");
  const target = await commit(shared.root);
  const error = /shared.*Invalid replacement ID.*CORE-001/;
  await fails(compare("--source", "shared", "--to", target), error);
  await put(project, "index.md", sources(shared.at(target, ["CORE-002"])));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-002"]);
  await fails(read("shared:CORE-001"), error);
});

test("多来源预览按目标组合验证 CORE，任一目标或保留来源损坏都不输出部分结果", async (t) => {
  const { project, remote, compare, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "旧底线");
  const ui = await remote("ui", "界面底线");
  const req = "| REQ | active | concerns/request.md | 请求 |";
  await ui.put("index.md", namespaces(req));
  await ui.put("concerns/request.md", rule("REQ-001", "界面请求"));
  const uiOld = await commit(ui.root);
  await put(project, "index.md", sources(shared.entry, ui.at(uiOld, ["REQ-001"])));
  const original = await catalog();
  await shared.put("index.md", namespaces(core.replace("active", "retired"), req));
  await shared.put("concerns/request.md", rule("REQ-001", "公共请求"));
  await shared.put("retired.md", retired("CORE-001", "已取消"));
  await rm(path.join(shared.root, "rules", constraints));
  const drop = await commit(shared.root);
  const first = ["--source", "shared", "--to", drop, "--rules", "REQ-001"];
  await fails(compare(...first), /CORE namespace must be active/);
  const both = [...first, "--source", "ui", "--to", ui.oid, "--rules", "CORE-001"];
  const preview = await compare(...both);
  assert.match(preview.stdout, /shared:CORE-001.*退役/);
  assert.match(preview.stdout, /ui:CORE-001.*新增/);
  assert.deepEqual(await catalog(), original);
  await fails(compare(...first, "--source", "ui", "--to", "1".repeat(40)), /ui.*Cannot fetch/);
  await put(project, "index.md", sources(shared.entry, ui.at("2".repeat(40))));
  await fails(compare("--source", "shared"), /ui.*Cannot fetch/);
});

test("缺少默认分支或远程不可达时不把已缓存的版本当成最新版，明确指定提交仍可比较", async (t) => {
  const { project, remote, git, compare, commit } = await fixture(t);
  const shared = await remote("shared", "原文", "sha256");
  await put(project, "index.md", sources(shared.entry));
  await shared.put(constraints, rule("CORE-001", "变更"));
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
  await put(project, "index.md", sources(shared.entry));
  const tree = await git(shared.root, "rev-parse", "HEAD^{tree}");
  for (const [args, error] of [
    [[], /Usage/],
    [["--source", "unknown"], /Unknown source/],
    [["--remove-source"], /Missing value for --remove-source/],
    [["--remove-source", "unknown"], /Unknown source: unknown/],
    [["--remove-source", "local"], /Invalid source name/],
    [["--remove-source", "shared", "--remove-source", "shared"], /Duplicate source/],
    [["--source", "shared", "--remove-source", "shared"], /Duplicate source/],
    [["--remove-source", "shared", "--source", "shared"], /Duplicate source/],
    [["--remove-source", "shared", "--rules", "CORE-001"], /--rules.*--remove-source/],
    [["--remove-source", "shared", "--to", shared.oid], /--to.*--remove-source/],
    [["--remove-source", "shared", "--repository", shared.repo], /--repository.*--remove-source/],
    [["--source", "local"], /Invalid source name/],
    [["--source", "shared", "--source", "shared"], /Duplicate source/],
    [["--source", "shared", "--rules", "CORE-001", "--rules", "CORE-001"], /Duplicate.*--rules/],
    [["--source", "shared", "--rules", "CORE-001,CORE-001"], /Duplicate.*CORE-001/],
    [["--source", "shared", "--rules", "CORE-999"], /unknown.*shared:CORE-999/i],
    ...["CORE", "CORE-*", "shared:CORE-001", "CORE-001,"].map(ids => [["--source", "shared", "--rules", ids], /Invalid rule ID/]),
    [["--source", "shared", "--to", "main"], /full normalized commit OID/],
    [["--source", "shared", "--to", shared.oid.slice(0, 8)], /full normalized commit OID/],
    [["--source", "shared", "--to", tree], /same commit OID/],
    [["--source", "shared", "--to", shared.oid, "--to", shared.oid], /Duplicate/],
    [["--source", "other", "--repository", "ext::invalid"], /Invalid Git repository/],
    [["--source", "other", "--repository", "../a|b"], /Invalid Git repository/],
    [["--source", "shared", "--repository", "../unexpected"], /does not match/],
  ]) await fails(compare(...args), error);
});
