import assert from "node:assert/strict";
import { rename, rm, symlink } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { core, exec, fails, fixture, namespaces, put, reader, rule, sourceBlock, sources } from "./remote-fixture.mjs";

test("仅声明 Sources 的项目从远程获取 CORE 目录和对应提交", async (t) => {
  const { project, remote, catalog } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  await put(project, "index.md", sources(shared.entry));
  const { source, rules } = await catalog("--optional-source");
  assert.deepEqual(source.files, []);
  const [origin] = source.remotes;
  assert.equal(origin.name, "shared");
  assert.equal(origin.repository, shared.repo);
  assert.equal(origin.kind, "commit");
  assert.equal(origin.commit, shared.oid);
  for (const key of ["ref", "branch", "lastFetchedAt", "offline"]) assert.equal(origin[key], undefined, key);
  assert.match(origin.indexHash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(origin.files[0].path, "rules/always/constraints.md");
  assert.equal(rules[0].sourceFile, origin.files[0].path);
  assert.match(origin.files[0].contentHash, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(rules.map(({ ruleRef, title }) => [ruleRef, title]), [["shared:CORE-001", "公共底线"]]);
});

test("三个同名 CORE 独立读取，裸 ID 只指向本地，批量失败不输出部分结果", async (t) => {
  const { project, remote, catalog, read } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const ui = await remote("ui", "界面底线");
  await put(project, "index.md", sources(shared.entry, ui.entry) + "\n" + namespaces(core));
  await put(project, "always/constraints.md", rule("CORE-001", "项目底线"));
  const { rules } = await catalog();
  assert.deepEqual(rules.map(r => r.ruleRef), ["CORE-001", "shared:CORE-001", "ui:CORE-001"]);
  const result = await read("ui:CORE-001", "CORE-001", "shared:CORE-001");
  assert.equal(result.stdout, [
    rule("ui:CORE-001", "界面底线"), rule("CORE-001", "项目底线"), rule("shared:CORE-001", "公共底线"),
  ].join("\n"));
  await fails(read("CORE-001", "ui:CORE-999"), /Rule not found: ui:CORE-999/);
  await fails(read("unknown:CORE-001"), /Unknown source: unknown/);
  await put(project, "index.md", sources(shared.entry));
  await fails(read("CORE-001"), /Namespace is not registered/);
});

test("本地 CORE 可全部退役，跨来源替代与公共仓自己的后续退役分别保留", async (t) => {
  const { project, remote, catalog, read, commit } = await fixture(t);
  const shared = await remote("shared", "原公共底线");
  await put(project, "index.md", sources(shared.entry) + "\n" + namespaces(core.replace("active", "retired")));
  await put(project, "retired.md", "### CORE-001 原本地底线\n- 替代：shared:CORE-001\n- 原因：统一维护\n");
  const local = await read("CORE-001");
  assert.match(local.stdout, /^### CORE-001 DEPRECATED\n/);
  assert.match(local.stdout, /- 替代：shared:CORE-001\n/);
  await shared.put("always/constraints.md", rule("CORE-002", "新公共底线"));
  await shared.put("retired.md", "### CORE-001 原公共底线\n- 替代：CORE-002\n- 原因：合并\n");
  const next = await commit(shared.root);
  await put(project, "index.md", sources(shared.at(next, ["CORE-002"])) + "\n" + namespaces(core.replace("active", "retired")));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-002"]);
  assert.equal((await read("CORE-001")).stdout, local.stdout);
  const old = await read("shared:CORE-001");
  assert.match(old.stdout, /^### shared:CORE-001 DEPRECATED\n/);
  assert.match(old.stdout, /- 替代：shared:CORE-002\n/);
});

test("同一业务仓提交固定全部远程来源，公共仓更新后新成员仍读相同规则", async (t) => {
  const { project, remote, git, commit, read, catalog, env } = await fixture(t);
  const shared = await remote("shared", "公共初版");
  const ui = await remote("ui", "界面初版");
  await put(project, "index.md", sources(shared.entry, ui.entry));
  await git(project, "init", "-q");
  const local = await commit(project);
  const first = await catalog("--commit", local);

  await shared.put("always/constraints.md", rule("CORE-001", "公共新版"));
  const updated = await commit(shared.root);
  await ui.put("always/constraints.md", rule("CORE-001", "界面新版"));
  const uiUpdated = await commit(ui.root);
  assert.deepEqual((await catalog()).source.remotes, first.source.remotes);
  await put(project, "index.md", sources(shared.at(updated), ui.at(uiUpdated)));
  assert.deepEqual((await catalog()).source.remotes.map(r => r.commit), [updated, uiUpdated]);
  env.XDG_CACHE_HOME = path.join(env.HOME, "another-member");
  assert.deepEqual(await catalog("--commit", local), first);
  const body = await read("--commit", local, "shared:CORE-001", "ui:CORE-001");
  assert.equal(body.stdout, rule("shared:CORE-001", "公共初版") + "\n" + rule("ui:CORE-001", "界面初版"));
  await fails(catalog("--remote-commit", `shared=${updated}`), /Unknown option: --remote-commit/);
});

test("本机 Git 替换对象不改变指定业务仓提交的索引和规则正文", async (t) => {
  const { project, remote, git, commit, catalog, read } = await fixture(t);
  const shared = await remote("shared", "公共初版");
  const file = "always/constraints.md";
  await git(project, "init", "-q");
  await put(project, "index.md", sources(shared.entry) + "\n" + namespaces(core));
  await put(project, file, rule("CORE-001", "本地初版"));
  const original = await commit(project);

  await shared.put(file, rule("CORE-001", "公共新版"));
  await put(project, "index.md", sources(shared.at(await commit(shared.root))) + "\n" + namespaces(core));
  await put(project, file, rule("CORE-001", "本地新版"));
  const updated = await commit(project);
  await git(project, "replace", `${original}:.agents/rules/${file}`, `${updated}:.agents/rules/${file}`);
  await git(project, "replace", original, updated);

  const { source } = await catalog("--commit", original);
  assert.equal(source.commit, original);
  assert.equal(source.remotes[0].commit, shared.oid);
  const body = await read("--commit", original, "CORE-001", "shared:CORE-001");
  assert.equal(body.stdout, rule("CORE-001", "本地初版") + "\n" + rule("shared:CORE-001", "公共初版"));
});

test("精确缓存按仓库和提交命中，远程不可用时不输出提示、不回退到其他版本", async (t) => {
  const { project, remote, commit, read, catalog, env } = await fixture(t);
  const shared = await remote("shared", "初版");
  await shared.put("always/constraints.md", rule("CORE-001", "新版"));
  const next = await commit(shared.root);
  await put(project, "index.md", sources(shared.entry, sourceBlock("next", shared.repo, next)));
  const online = await catalog();
  await rename(shared.root, shared.root + "-offline");
  const offline = await read("--catalog");
  assert.deepEqual(JSON.parse(offline.stdout), online);
  assert.equal(offline.stderr, "");
  assert.equal((await read("next:CORE-001")).stdout, rule("next:CORE-001", "新版"));
  await put(project, "index.md", sources(shared.at("1".repeat(40))));
  await fails(catalog("--optional-source"), /shared.*111111/);
  await put(project, "index.md", sources(sourceBlock("shared", "../another-repo", shared.oid)));
  await fails(catalog(), /shared.*Cannot fetch/);
  await put(project, "index.md", sources(shared.entry));
  env.XDG_CACHE_HOME = path.join(env.HOME, "empty-cache");
  await fails(catalog(), /shared.*Cannot fetch/);
});

test("读取和升级预览都从业务仓根目录解析含冒号的相对路径", async (t) => {
  const { project, remote, catalog, compare, commit } = await fixture(t);
  const repo = await remote("team:rules", "初版");
  await put(project, "index.md", sources(sourceBlock("shared", "../team:rules", repo.oid)));
  assert.equal((await catalog()).rules[0].title, "初版");
  await repo.put("always/constraints.md", rule("CORE-001", "新版"));
  const target = await commit(repo.root);
  const { stdout } = await compare("--source", "shared");
  assert.ok(stdout.includes(target) && stdout.includes(rule("CORE-001", "新版")));
});

test("指定的远程规则损坏时整次读取失败，恢复原提交后仍能读取缓存", async (t) => {
  const { project, remote, read, catalog, commit } = await fixture(t);
  const shared = await remote("shared", "初版");
  const index = oid => sources(shared.at(oid)) + "\n" + namespaces(core);
  await put(project, "index.md", index(shared.oid));
  await put(project, "always/constraints.md", rule("CORE-001", "项目底线"));
  const first = await catalog();
  await shared.put("always/constraints.md", "### CORE-001 公共底线\n");
  await put(project, "index.md", index(await commit(shared.root)));
  await fails(catalog("--optional-source"), /shared.*Missing 级别/);
  await fails(read("CORE-001"), /shared.*Missing 级别/);
  await rename(shared.root, shared.root + "-offline");
  await put(project, "index.md", index(shared.oid));
  assert.deepEqual(await catalog(), first);
});

test("远程 CORE 文件缺失时，不能把 Git 中的符号链接文本当成合法空规则", async (t) => {
  const { project, remote, catalog, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const file = path.join(shared.root, "rules/always/constraints.md");
  await rm(file);
  await symlink("missing.md", file);
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  await fails(catalog(), /shared.*regular file.*constraints\.md/);
});

test("公共规则可以没有 CORE，消费项目合并全部直接来源后校验 CORE", async (t) => {
  const { project, remote, read, readAt, catalog, commit } = await fixture(t);
  const api = await remote("api", "待迁移底线");
  const base = await remote("base", "底线");
  const request = "| MINI-REQ | active | concerns/request.md | 请求 |";
  await put(api.root, "index.md", sources(base.entry));
  await api.put("index.md", namespaces(request));
  await api.put("concerns/request.md", rule("MINI-REQ-001", "请求规则"));
  const apiEntry = api.at(await commit(api.root), ["MINI-REQ-001"]);
  assert.equal((await readAt(api.root, "--public", "MINI-REQ-001")).stdout, rule("MINI-REQ-001", "请求规则"));
  assert.equal((await readAt(api.root, "base:CORE-001")).stdout, rule("base:CORE-001", "底线"));

  await put(project, "index.md", sources(apiEntry));
  await fails(catalog(), /Missing required CORE/);
  await put(project, "index.md", sources(apiEntry) + "\n" + namespaces(core));
  await put(project, "always/constraints.md", "");
  const local = await catalog();
  assert.deepEqual(local.source.remotes.map(r => r.name), ["api"]);
  assert.deepEqual(local.rules.map(r => r.ruleRef), ["api:MINI-REQ-001"]);
  await fails(read("base:CORE-001"), /Unknown source: base/);

  await put(project, "index.md", sources(apiEntry, base.entry));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["api:MINI-REQ-001", "base:CORE-001"]);
  assert.equal((await read("api:MINI-REQ-001")).stdout, rule("api:MINI-REQ-001", "请求规则"));
  await put(project, "index.md", sources(base.entry) + "\n" + namespaces("| REQ | active | always/constraints.md | 请求 |"));
  await fails(catalog(), /Only CORE/);
});

test("冷缓存可直接取指定的历史提交，tree 和 blob 不可代替提交", async (t) => {
  const { project, remote, git, commit, catalog } = await fixture(t);
  const shared = await remote("shared", "初版", "sha256");
  await put(project, "index.md", sources(shared.entry));
  await shared.put("always/constraints.md", rule("CORE-001", "新版"));
  const head = await commit(shared.root);
  const pinned = await catalog();
  assert.equal(pinned.rules[0].title, "初版");
  assert.equal(pinned.source.remotes[0].commit, shared.oid);
  await put(project, "index.md", sources(shared.at(head)));
  assert.equal((await catalog()).source.remotes[0].commit, head);
  for (const rev of ["HEAD^{tree}", "HEAD:rules/index.md"]) {
    const oid = await git(shared.root, "rev-parse", rev);
    await put(project, "index.md", sources(shared.at(oid)));
    await fails(catalog(), /must resolve to the same commit OID/);
  }
});

test("来源声明忽略围栏示例，拒绝重复、缺字段、非完整提交、外部命令及内嵌凭据", async (t) => {
  const { project, remote, catalog } = await fixture(t);
  const shared = await remote("shared", "底线");
  const local = namespaces(core);
  await put(project, "always/constraints.md", "");
  await put(project, "index.md", `~~~md\n${sources(shared.entry)}~~~\n${local}`);
  assert.equal((await catalog()).source.remotes, undefined);
  for (const [index, error] of [
    [sources(shared.entry).replace("## Sources", "# Sources"), /Sources/],
    [sources(shared.entry, shared.entry), /Duplicate source/],
    [sources(shared.entry) + sources(shared.entry), /Duplicate ## Sources/],
    [sources(), /Empty Sources/],
    [sources(sourceBlock("source:alias", shared.repo, shared.oid)), /Invalid source name/],
    [sources(sourceBlock("local", shared.repo, shared.oid)), /Invalid source name/],
    [sources(shared.entry).replace("Commit", "分支"), /Invalid.*shared|Invalid Sources/],
    [sources(shared.entry).replace(/- Commit：.+/, ""), /Commit|commit/],
    [sources(shared.entry).replace(/- Git 仓库：.+/, ""), /Git/],
    [sources(shared.entry).replace("#### Rules", `- Commit：${shared.oid}\n#### Rules`), /Duplicate.*Commit/],
    [sources(shared.entry).replace("#### Rules", "- Git 仓库：other\n#### Rules"), /Duplicate.*Git/],
    ...["", "main", "HEAD", "refs/heads/main", "123abc", "A".repeat(40), "0".repeat(41)]
      .map(value => [sources(shared.at(value)), /full normalized commit OID/]),
    [sources(sourceBlock("shared", "ext::invalid", shared.oid)), /Invalid Git repository/],
    [sources(sourceBlock("shared", "https://user:password@example.invalid/team.git", shared.oid)), /Invalid Git repository/],
  ]) {
    await put(project, "index.md", index + "\n" + local);
    await fails(catalog(), error);
  }
});

test("登记标题的空白和结尾井号不影响混合目录、查询、预览及重复章节校验", async (t) => {
  const { project, remote, catalog, read, compare } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const remoteSection = sources(shared.entry);
  const localTable = namespaces(core);
  const spaced = remoteSection.replace("## Sources", "##  Sources ##");
  const tabbed = localTable.replace("## Namespaces", "##\tNamespaces");
  await put(project, "always/constraints.md", rule("CORE-001", "本地底线"));
  for (const index of [spaced + localTable, remoteSection + tabbed]) {
    await put(project, "index.md", `~~~md\n${spaced}~~~\n${index}`);
    assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["CORE-001", "shared:CORE-001"]);
  }
  await put(project, "index.md", spaced + tabbed);
  const body = await read("CORE-001", "shared:CORE-001");
  assert.equal(body.stdout, rule("CORE-001", "本地底线") + "\n" + rule("shared:CORE-001", "公共底线"));
  assert.match((await compare("--source", "shared", "--to", shared.oid)).stdout, /规则无变化/);
  await put(project, "index.md", spaced + remoteSection);
  await fails(catalog(), /Duplicate ## Sources/);
});

test("不接受整源表格、残缺的来源或含糊的采纳清单，不能悄悄退回本地或只读第一项", async (t) => {
  const { project, remote, catalog, read, compare } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const ui = sourceBlock("ui", shared.repo, shared.oid);
  await put(project, "always/constraints.md", rule("CORE-001", "本地底线"));
  for (const block of [
    `| 来源 | Git 仓库 | Commit |\n| --- | --- | --- |\n| shared | ${shared.repo} | ${shared.oid} |`,
    shared.entry + "\n\n### ui",
    shared.entry + "\n\n" + ui.replace("#### Rules", ""),
    shared.entry + "\n\n" + ui.replace("### ui", ""),
    shared.entry + "\n\n" + ui.replace("### ui", "## ui"),
    shared.entry.split("#### Rules")[0],
    shared.at(shared.oid, []),
    shared.entry + "\n#### Rules\n- CORE-002",
    shared.entry + "\nCORE-002",
    ...["CORE-001", "CORE", "*", "CORE-*", "shared:CORE-001", "CORE-01", "CORE-002 注释", "CORE-002,CORE-003"]
      .map(id => shared.entry + "\n- " + id),
  ]) {
    await put(project, "index.md", sources(block) + namespaces(core));
    for (const action of [() => catalog("--optional-source"), () => read("CORE-001"),
      () => compare("--source", "shared", "--to", shared.oid)]) {
      await fails(action(), /Sources|source|Rules|rule ID/i);
    }
  }

  await put(project, "index.md", [
    sources(shared.entry), "~~~md", ui, "- CORE-999", "~~~",
    "## 其他说明", "说明文字中可以有 A | B | C。",
  ].join("\n"));
  assert.deepEqual((await catalog()).rules.map(r => r.ruleRef), ["shared:CORE-001"]);
});

test("Namespaces 表损坏时，即使已有 CORE 也不能跳过后续规则", async (t) => {
  const { project, catalog } = await fixture(t);
  await put(project, "always/constraints.md", rule("CORE-001", "本地底线"));
  await put(project, "index.md", namespaces(core,
    "REQ | active | concerns/request.md | 请求 |",
    "| UI | active | concerns/ui.md | 界面 |",
  ));
  await fails(catalog(), /Invalid Namespaces row/);
  await put(project, "index.md", namespaces(core, "", "REQ | active | concerns/request.md | 请求"));
  await fails(catalog(), /Invalid Namespaces row/);
});

test("不同项目可同时首次访问同一仓库，缓存与来源别名无关", async (t) => {
  const { project, remote, readAt } = await fixture(t);
  const shared = await remote("shared", "团队约束");
  const projects = Array.from({ length: 6 }, (_, i) => `${project}-${i}`);
  await Promise.all(projects.map((root, i) => put(root, "index.md", sources(sourceBlock(`team${i}`, shared.repo, shared.oid)))));
  const results = await Promise.all(projects.map(root => readAt(root, "--catalog")));
  for (const [i, result] of results.entries()) {
    assert.equal(JSON.parse(result.stdout).rules[0].ruleRef, `team${i}:CORE-001`);
    assert.equal(result.stderr, "");
  }
  await rename(shared.root, shared.root + "-offline");
  await put(project, "index.md", sources(shared.entry));
  const cached = JSON.parse((await readAt(project, "--catalog")).stdout);
  assert.equal(cached.source.remotes[0].commit, shared.oid);
  assert.equal(cached.rules[0].ruleRef, "shared:CORE-001");
});

test("从业务仓的 Git 环境启动读取器也不会向业务仓写入远程对象", async (t) => {
  const { project, remote, git, env } = await fixture(t);
  const shared = await remote("shared", "公共规则");
  await put(project, "index.md", sources(shared.entry));
  await git(project, "init", "-q");
  const result = await exec(process.execPath, [reader, "--root", project, "--catalog"], {
    env: { ...env, GIT_DIR: path.join(project, ".git"), GIT_WORK_TREE: project },
  });
  assert.equal(JSON.parse(result.stdout).source.remotes[0].commit, shared.oid);
  assert.equal(await git(project, "rev-parse", "--is-bare-repository"), "false");
  await assert.rejects(git(project, "cat-file", "-e", shared.oid));
});

test("来源名只用于引用，不允许把其他仓的完整引用登记为本地定义或退役 ID", async (t) => {
  const { project, catalog } = await fixture(t);
  await put(project, "index.md", namespaces(core));
  await put(project, "always/constraints.md", rule("shared:CORE-001", "公共底线"));
  await fails(catalog(), /Invalid rule ID: shared:CORE-001/);
  await put(project, "always/constraints.md", "");
  await put(project, "retired.md", "### shared:CORE-001 底线\n- 替代：无\n- 原因：取消\n");
  await fails(catalog(), /Invalid rule ID: shared:CORE-001/);
});

test("公共退役记录的带来源替代项在完整读取和预览时报错，目录仍只校验退役 ID", async (t) => {
  const { project, remote, read, readAt, catalog, compare, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const api = await remote("api", "项目 API 底线");
  await shared.put("retired.md", "### CORE-002 原底线\n- 替代：CORE-001, api:CORE-001\n- 原因：拆分\n");
  const oid = await commit(shared.root);
  await put(project, "index.md", sources(shared.at(oid), api.entry));
  assert.equal((await catalog()).rules.length, 2);
  assert.equal(JSON.parse((await readAt(shared.root, "--public", "--catalog")).stdout).rules.length, 1);
  const invalid = /Invalid replacement ID.*CORE-002.*api:CORE-001/;
  await fails(readAt(shared.root, "--public", "CORE-002"), invalid);
  await fails(read("shared:CORE-002"), invalid);
  await fails(read("api:CORE-001", "shared:CORE-001"), invalid);
  await fails(compare("--source", "shared", "--to", oid), invalid);
  await shared.put("retired.md", "### CORE-001 底线\n- 替代：无\n- 原因：取消\n");
  await put(project, "index.md", sources(shared.at(await commit(shared.root))));
  await fails(catalog(), /both active and retired/);
});

test("公共仓和本地 REQ 既能保留同号不同义规则，也能按旧 ID 追溯异号迁移", async (t) => {
  const { project, remote, catalog, read, commit } = await fixture(t);
  const shared = await remote("shared", "公共底线");
  const request = "| REQ | active | concerns/request.md | 涉及请求时 |";
  await shared.put("index.md", namespaces(core, request));
  await shared.put("concerns/request.md", rule("REQ-003", "统一处理请求错误"));
  const oid = await commit(shared.root);
  await put(project, "index.md", sources(shared.at(oid, ["CORE-001", "REQ-003"])) + "\n" + namespaces(request));
  await put(project, "concerns/request.md", rule("REQ-003", "企业请求校验"));
  await put(project, "retired.md", "### REQ-007 原请求规范\n- 替代：shared:REQ-003\n- 原因：迁移\n");
  const { rules } = await catalog();
  assert.deepEqual(rules.map(r => r.ruleRef), ["REQ-003", "shared:CORE-001", "shared:REQ-003"]);
  const body = await read("REQ-003", "shared:REQ-003", "REQ-007");
  assert.equal(body.stdout, [
    rule("REQ-003", "企业请求校验"), rule("shared:REQ-003", "统一处理请求错误"),
    "### REQ-007 DEPRECATED\n\n- 原标题：原请求规范\n- 替代：shared:REQ-003\n- 原因：迁移\n",
  ].join("\n"));
});
