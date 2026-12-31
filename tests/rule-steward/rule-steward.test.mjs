import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const initScript = path.join(repoRoot, "skills/rule-steward/scripts/init-rules.mjs");
const getScript = path.join(repoRoot, "skills/rule-steward/scripts/get-rules.mjs");

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "rule-steward-"));
process.once("exit", () => rmSync(tempRoot, { recursive: true, force: true }));

function createFixture(name) {
  return mkdtemp(path.join(tempRoot, `${name}-`));
}

async function runNode(args, options = {}) {
  return execFileAsync(process.execPath, args, {
    cwd: repoRoot,
    ...options,
  });
}

async function runGit(root, args) {
  return execFileAsync("git", args, { cwd: root });
}

function hash(content) {
  return `sha256:${crypto.createHash("sha256").update(content).digest("hex")}`;
}

async function assertFails(args, pattern, options) {
  try {
    await runNode(args, options);
  } catch (error) {
    assert.match(`${error.stderr}${error.stdout}`, pattern);
    return error;
  }
  assert.fail(`Expected command to fail: ${args.join(" ")}`);
}

const helpResult = await runNode([getScript, "--help"]);
assert.equal(helpResult.stderr, "");
assert.match(helpResult.stdout, /^Usage:\n/);
for (const form of [
  "get-rules.mjs [--root <path>] --catalog --optional-source",
  "get-rules.mjs [--root <path>] --catalog --commit <FULL-OID>",
  "get-rules.mjs [--root <path>] <RULE-ID>...",
  "get-rules.mjs [--root <path>] --commit <FULL-OID> <RULE-ID>...",
]) {
  assert.ok(helpResult.stdout.includes(form), `帮助信息缺少读取形式：${form}`);
}
assert.doesNotMatch(helpResult.stdout, /--remote-commit/);

const root = await createFixture("rules");

const absentRoot = await createFixture("absent");
await runGit(absentRoot, ["init", "-q"]);
const optionalAbsentCatalog = JSON.parse((await runNode([
  getScript,
  "--root",
  absentRoot,
  "--catalog",
  "--optional-source",
])).stdout);
assert.deepEqual(optionalAbsentCatalog, { source: { kind: "absent" }, rules: [] });
await assertFails([getScript, "--root", absentRoot, "--catalog"], /Missing rules index/);
await assertFails(
  [getScript, "--root", path.join(absentRoot, "missing"), "--catalog", "--optional-source"],
  /Invalid repository root/,
);
await assertFails(
  [getScript, "--root", absentRoot, "--catalog", "--optional-source", "--commit", "0".repeat(40)],
  /--optional-source only supports workspace catalogs/,
);

const partialRoot = await createFixture("partial");
await mkdir(path.join(partialRoot, ".agents/rules"), { recursive: true });
await assertFails(
  [getScript, "--root", partialRoot, "--catalog", "--optional-source"],
  /Missing rules index/,
);

const initResult = await runNode([initScript, "--root", root]);
assert.match(initResult.stdout, /Initialized rule store/);
assert.match(initResult.stdout, /建议加入 AGENTS\.md 的入口片段/);
assert.ok(initResult.stdout.includes(path.basename(getScript)));
for (const token of ["--catalog", "source.remotes", "`Commit`"]) {
  assert.ok(initResult.stdout.includes(token), `项目规则入口缺少读取参数或来源字段：${token}`);
}
assert.doesNotMatch(initResult.stdout, /--remote-commit|lastFetchedAt|offline: true/);
assert.match(initResult.stdout, /涉及规则判断时，引用相关规则 ID/);
assert.match(initResult.stdout, /项目规则不覆盖系统 \/ 开发者 \/ 用户指令/);
assert.doesNotMatch(initResult.stdout, /如果未读取项目规则/);
assert.match(initResult.stdout, /本脚本不会自动修改 AGENTS\.md/);
await assert.rejects(readFile(path.join(root, "AGENTS.md")), { code: "ENOENT" });

const indexPath = path.join(root, ".agents/rules/index.md");
assert.match(await readFile(indexPath, "utf8"), /\| `CORE` \| active \| `always\/constraints\.md` \|/);

const optionalEmptyCatalog = JSON.parse((await runNode([
  getScript,
  "--root",
  root,
  "--catalog",
  "--optional-source",
])).stdout);
assert.equal(optionalEmptyCatalog.source.kind, "workspace");
assert.match(optionalEmptyCatalog.source.indexHash, /^sha256:[0-9a-f]{64}$/);
assert.deepEqual(optionalEmptyCatalog.source.files.map((file) => file.path), [
  ".agents/rules/always/constraints.md",
]);
assert.deepEqual(optionalEmptyCatalog.rules, []);
assert.deepEqual(
  JSON.parse((await runNode([getScript, "--catalog"], { cwd: root })).stdout),
  optionalEmptyCatalog,
);

await assertFails([initScript, "--root", root], /Refusing to overwrite existing file/);
await assertFails([getScript, "--root", root, "CORE-001"], /Rule not found: CORE-001/);

// An unqualified init from a subdirectory must populate the store used by default lookups.
const initRoot = await createFixture("init");
await runGit(initRoot, ["init", "-q"]);
const initSubdir = path.join(initRoot, "src");
await mkdir(initSubdir);
await runNode([initScript], { cwd: initSubdir });
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--catalog", "--optional-source",
], { cwd: initSubdir })).stdout), optionalEmptyCatalog);
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--root", initRoot, "--catalog",
])).stdout), optionalEmptyCatalog);
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--root", initSubdir, "--catalog", "--optional-source",
])).stdout), optionalAbsentCatalog);
await assertFails([initScript], /Refusing to overwrite existing file/, { cwd: initSubdir });

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`concerns/README.md\` | 每次任务必读 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /Invalid active rule file path/);

await writeFile(path.join(root, ".agents/rules/concerns/core.md"), "# Wrong CORE target\n");
await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`concerns/core.md\` | 每次任务必读 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /CORE namespace must use always\/constraints\.md/);

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | retired | \`always/constraints.md\` | 每次任务必读 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /CORE namespace must be active/);

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`FOO\` | active | \`concerns/core.md\` | 测试 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /Missing required CORE namespace/);

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`retired.md\` | 每次任务必读 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /Invalid active rule file path/);

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`domain/index.md\` | 每次任务必读 |
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /Invalid active rule file path/);

await writeFile(
  indexPath,
  `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`always/constraints.md\` | 每次任务必读 |
`,
);

const constraintsPath = path.join(root, ".agents/rules/always/constraints.md");
const legacyRule = `### CORE-001 不越界修改

- 级别：MUST
- 生效条件：每次任务
- 规则：不得修改任务范围外的无关代码。
- 通过条件：
  - 实际修改仅包含当前任务范围内的内容。
- 证据要求：
  - 说明实际修改范围。
- 失败条件：
  - 未经授权修改无关文件。
- 无法验证条件：
  - 当前材料无法判断范围。
`;
await writeFile(constraintsPath, `# Constraints\n\n${legacyRule}`);

const activeResult = await runNode([getScript, "--root", root, "CORE-001"]);
assert.equal(activeResult.stdout, legacyRule);

await runGit(root, ["init", "-q"]);
await runGit(root, ["config", "user.email", "test@example.com"]);
await runGit(root, ["config", "user.name", "Test User"]);
await runGit(root, ["add", ".agents/rules"]);
await runGit(root, ["commit", "-qm", "legacy rules"]);
const legacyCommit = (await runGit(root, ["rev-parse", "HEAD"])).stdout.trim();
assert.equal((await runNode([
  getScript, "--root", root, "--commit", legacyCommit, "CORE-001",
])).stdout, legacyRule);

// The reader preserves supplemental text without requiring it to exist or use a list.
for (const field of ["通过条件", "证据要求", "失败条件", "无法验证条件"]) {
  const ruleWithoutProjection = legacyRule.replace(
    new RegExp(`- ${field}：\\n  - [^\\n]+\\n`),
    "",
  );
  for (const markdown of [ruleWithoutProjection, `${ruleWithoutProjection}- ${field}：\n`]) {
    await writeFile(constraintsPath, markdown);
    assert.equal((await runNode([getScript, "--root", root, "CORE-001"])).stdout, markdown);
    assert.equal(JSON.parse((await runNode([
      getScript, "--root", root, "--catalog",
    ])).stdout).rules.length, 1);
  }
}
await writeFile(constraintsPath, legacyRule);

await mkdir(path.join(root, ".agents/rules/concerns"), { recursive: true });
await writeFile(
  path.join(root, ".agents/rules/concerns/hidden.md"),
  `# Hidden

### HID-001 未登记规则

- 级别：MUST
- 生效条件：测试
- 规则：不应被读取。
`,
);
await assertFails([getScript, "--root", root, "HID-001"], /Namespace is not registered/);

await writeFile(
  path.join(root, ".agents/rules/retired.md"),
  `# Retired Rules

### CORE-002 旧底线规则

- 替代：CORE-001
- 原因：合并到底线规则
`,
);
const retiredResult = await runNode([getScript, "--root", root, "CORE-002"]);
assert.match(retiredResult.stdout, /### CORE-002 DEPRECATED/);
assert.match(retiredResult.stdout, /- 原标题：旧底线规则/);

const multiIdFailure = await assertFails(
  [getScript, "--root", root, "CORE-001", "CORE-999"],
  /Rule not found: CORE-999/,
);
assert.equal(multiIdFailure.stdout, "");

await writeFile(
  path.join(root, ".agents/rules/retired.md"),
  `# Retired Rules

### CORE-001 不越界修改

- 替代：无
- 原因：测试冲突
`,
);
await assertFails([getScript, "--root", root, "CORE-001"], /both active and retired/);

const catalogRoot = await createFixture("catalog");
const catalogIndex = `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`always/constraints.md\` | 每次任务必读 |
| \`TEST\` | active | \`concerns/testing.md\` | 修改测试时 |
| \`EMPTY\` | active | \`domain/empty.md\` | 修改空领域时 |
`;
const catalogCore = `# Constraints

### CORE-002 保持原子修改

- 级别：SHOULD
- 生效条件：修改多个文件时
- 规则：只修改任务范围内的文件，并在修改说明中列出实际修改文件。

### CORE-001 先读约束

- 级别：MUST
- 生效条件：每次任务
- 规则：执行任务前读取项目约束，并引用所使用的约束。
`;
const multilineRule = `### TEST-001 修改测试时运行定向测试

- 级别：SHOULD
- 生效条件：修改测试代码时
- 规则：
  通过相关定向测试入口运行测试。

  在验证记录中说明：
  - 测试命令；
  - 执行结果。
`;
const catalogTesting = `# Testing\n\n${multilineRule}`;
const catalogCorePath = path.join(catalogRoot, ".agents/rules/always/constraints.md");
const catalogIndexPath = path.join(catalogRoot, ".agents/rules/index.md");
await mkdir(path.join(catalogRoot, ".agents/rules/always"), { recursive: true });
await mkdir(path.join(catalogRoot, ".agents/rules/concerns"), { recursive: true });
await mkdir(path.join(catalogRoot, ".agents/rules/domain"), { recursive: true });
await writeFile(catalogIndexPath, catalogIndex);
await writeFile(catalogCorePath, catalogCore);
await writeFile(path.join(catalogRoot, ".agents/rules/concerns/testing.md"), catalogTesting);
await writeFile(path.join(catalogRoot, ".agents/rules/domain/empty.md"), "");

const workspaceCatalogResult = await runNode([getScript, "--root", catalogRoot, "--catalog"]);
const workspaceCatalog = JSON.parse(workspaceCatalogResult.stdout);
assert.equal((await runNode([
  getScript, "--root", catalogRoot, "TEST-001",
])).stdout, multilineRule);
assert.deepEqual(workspaceCatalog, {
  source: {
    kind: "workspace",
    indexHash: hash(catalogIndex),
    files: [
      {
        path: ".agents/rules/always/constraints.md",
        contentHash: hash(catalogCore),
      },
      {
        path: ".agents/rules/concerns/testing.md",
        contentHash: hash(catalogTesting),
      },
      {
        path: ".agents/rules/domain/empty.md",
        contentHash: hash(""),
      },
    ],
  },
  rules: [
    {
      ruleRef: "CORE-001",
      title: "先读约束",
      ruleLevel: "MUST",
      trigger: "每次任务必读",
      appliesTo: "每次任务",
      sourceFile: ".agents/rules/always/constraints.md",
    },
    {
      ruleRef: "CORE-002",
      title: "保持原子修改",
      ruleLevel: "SHOULD",
      trigger: "每次任务必读",
      appliesTo: "修改多个文件时",
      sourceFile: ".agents/rules/always/constraints.md",
    },
    {
      ruleRef: "TEST-001",
      title: "修改测试时运行定向测试",
      ruleLevel: "SHOULD",
      trigger: "修改测试时",
      appliesTo: "修改测试代码时",
      sourceFile: ".agents/rules/concerns/testing.md",
    },
  ],
});

const catalogRetiredPath = path.join(catalogRoot, ".agents/rules/retired.md");
// Fenced examples must not supply a namespace table, rule heading or field.
await writeFile(catalogIndexPath, `~~~md\n${catalogIndex.replace("CORE", "OLD")}~~~\n${catalogIndex}`);
const fencedRule = `\`\`\`md\n${legacyRule}\`\`\`\n`;
const exampleOnly = `### 格式说明\n\n${fencedRule}`;
await writeFile(catalogCorePath, exampleOnly);
const exampleCatalog = JSON.parse((await runNode([
  getScript, "--root", catalogRoot, "--catalog", "--optional-source",
])).stdout);
assert.deepEqual(exampleCatalog.rules.map((rule) => rule.ruleRef), ["TEST-001"]);
await assertFails([getScript, "--root", catalogRoot, "CORE-001"], /Rule not found/);
await writeFile(catalogIndexPath, catalogIndex);

await writeFile(catalogCorePath, legacyRule.replace("CORE-001", "CORE-01"));
const malformedOptional = await assertFails(
  [getScript, "--root", catalogRoot, "--catalog", "--optional-source"], /Invalid rule ID: CORE-01/,
);
assert.equal(malformedOptional.stdout, "");

const ruleWithExample = `${legacyRule}
  ~~~~md
~~~
- 级别：SHOULD
${legacyRule}  ~~~~
`;
await writeFile(catalogCorePath, ruleWithExample);
await writeFile(catalogRetiredPath, `${fencedRule}
### CORE-003 旧规则

- 替代：CORE-001
- 原因：合并
`);
const withExamples = JSON.parse((await runNode([getScript, "--root", catalogRoot, "--catalog"])).stdout);
assert.deepEqual(withExamples.rules.map((rule) => rule.ruleRef), ["CORE-001", "TEST-001"]);
assert.equal(withExamples.rules[0].ruleLevel, "MUST");
assert.equal((await runNode([getScript, "--root", catalogRoot, "CORE-001"])).stdout, ruleWithExample);
assert.match((await runNode([getScript, "--root", catalogRoot, "CORE-003"])).stdout, /DEPRECATED/);
await writeFile(catalogCorePath, catalogCore);
await writeFile(catalogRetiredPath, "### CORE-003 旧规则\n- 替代：无\n- 原因：合并\n- 原因：取消\n");
assert.deepEqual(JSON.parse((await runNode([getScript, "--root", catalogRoot, "--catalog"])).stdout), workspaceCatalog);
const duplicateReason = await assertFails(
  [getScript, "--root", catalogRoot, "CORE-003"], /Duplicate 原因 field.*CORE-003/,
);
assert.equal(duplicateReason.stdout, "");
await writeFile(catalogRetiredPath, "### CORE-03 旧规则\n");
for (const query of [["--catalog"], ["CORE-001"]]) {
  const failure = await assertFails([getScript, "--root", catalogRoot, ...query], /Invalid rule ID/);
  assert.equal(failure.stdout, "");
}

await writeFile(
  catalogRetiredPath,
  `# Retired Rules

### CORE-003 元数据损坏的历史规则

- 替代：CORE-001
`,
);
const catalogWithDamagedRetiredMetadata = JSON.parse((await runNode([
  getScript,
  "--root",
  catalogRoot,
  "--catalog",
])).stdout);
assert.deepEqual(catalogWithDamagedRetiredMetadata, workspaceCatalog);
await assertFails(
  [getScript, "--root", catalogRoot, "CORE-003"],
  /Missing 原因 field for retired rule: CORE-003/,
);
await rm(catalogRetiredPath);

const segmentedRoot = await createFixture("segmented-namespaces");
await runNode([initScript, "--root", segmentedRoot]);
const segmentedArgs = [getScript, "--root", segmentedRoot];
const segmentedDir = path.join(segmentedRoot, ".agents/rules");
const segmentedIndexPath = path.join(segmentedDir, "index.md");
const segmentedRetiredPath = path.join(segmentedDir, "retired.md");
const requestPath = path.join(segmentedDir, "concerns/request.md");
const segmentedIndex = `${(await readFile(segmentedIndexPath, "utf8")).trimEnd()}
| \`MINI-REQ\` | active | \`concerns/request.md\` | 修改请求时 |
| \`ENT-TEST\` | active | \`concerns/testing.md\` | 修改测试时 |
| \`MINI-REQ-V1\` | retired | \`concerns/legacy.md\` | 旧版请求 |
`;
const requestRule = `### MINI-REQ-001 校验请求参数

- 级别：MUST
- 生效条件：发起请求时
- 规则：发送前校验参数。
`;
const testingRule = multilineRule.replace("TEST-001", "ENT-TEST-001");
const retiredRequest = `### MINI-REQ-V1-001 旧版请求校验

- 替代：MINI-REQ-001，ENT-TEST-001
- 原因：拆分为请求和测试规则
`;
await writeFile(segmentedIndexPath, segmentedIndex);
await writeFile(requestPath, requestRule);
await writeFile(path.join(segmentedDir, "concerns/testing.md"), testingRule);
await writeFile(segmentedRetiredPath, retiredRequest);

const segmentedCatalog = JSON.parse((await runNode([...segmentedArgs, "--catalog"])).stdout);
assert.deepEqual(segmentedCatalog.rules.map(({ ruleRef, sourceFile }) => [ruleRef, sourceFile]), [
  ["ENT-TEST-001", ".agents/rules/concerns/testing.md"],
  ["MINI-REQ-001", ".agents/rules/concerns/request.md"],
]);
const segmentedResult = await runNode([...segmentedArgs, "MINI-REQ-001", "ENT-TEST-001"]);
assert.equal(segmentedResult.stdout, `${requestRule}\n${testingRule}`);
const retiredRequestResult = await runNode([...segmentedArgs, "MINI-REQ-V1-001"]);
assert.match(retiredRequestResult.stdout, /^### MINI-REQ-V1-001 DEPRECATED\n/);
assert.match(retiredRequestResult.stdout, /- 替代：MINI-REQ-001, ENT-TEST-001\n/);

for (const id of ["MINI--REQ-001", "MINI-2REQ-001", "MINI-req-001", "MINI-REQ-01", "MINI-REQ-0001"]) {
  await assertFails([...segmentedArgs, id], /Invalid rule ID/);
}
await assertFails([...segmentedArgs, "MINI-REQ-V2-001"], /Namespace is not registered/);
await writeFile(segmentedRetiredPath, retiredRequest.replace("ENT-TEST-001", "ENT--TEST-001"));
await assertFails([...segmentedArgs, "MINI-REQ-V1-001"], /Invalid replacement ID.*ENT--TEST-001/);
await writeFile(segmentedRetiredPath, retiredRequest.replace("MINI-REQ-V1-001", "MINI-REQ-V2-001"));
await assertFails([...segmentedArgs, "--catalog"], /Retired rule namespace is not registered.*MINI-REQ-V2-001/);
await writeFile(segmentedRetiredPath, "### mini-REQ-001 旧规则\n");
await assertFails([...segmentedArgs, "--catalog"], /Invalid rule ID: mini-REQ-001/);
await rm(segmentedRetiredPath);

await writeFile(requestPath, requestRule.replace("MINI-REQ-001", "MINI-REQ-V2-001"));
await assertFails([...segmentedArgs, "--catalog"], /MINI-REQ-V2-001 does not match namespace MINI-REQ/);
await writeFile(requestPath, requestRule);
for (const namespace of ["-MINI", "MINI-", "MINI--REQ", "MINI-2REQ", "MINI-req"]) {
  await writeFile(segmentedIndexPath, segmentedIndex.replace("MINI-REQ", namespace));
  await assertFails([...segmentedArgs, "--catalog"], /Invalid namespace:/);
}

const largeCatalogRoot = await createFixture("large-catalog");
const largeCatalogRuleCount = 300;
const largeCatalogRules = Array.from({ length: largeCatalogRuleCount }, (_, index) => `### CORE-${String(index + 1).padStart(3, "0")} ${"大型目录中文标题".repeat(16)}

- 级别：MUST
- 生效条件：读取大型规则目录时
- 规则：完整输出目录 JSON。
`).join("\n");
await mkdir(path.join(largeCatalogRoot, ".agents/rules/always"), { recursive: true });
await writeFile(path.join(largeCatalogRoot, ".agents/rules/index.md"), `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| \`CORE\` | active | \`always/constraints.md\` | 每次任务必读 |
`);
await writeFile(
  path.join(largeCatalogRoot, ".agents/rules/always/constraints.md"),
  `# Constraints\n\n${largeCatalogRules}`,
);
const largeCatalog = JSON.parse((await runNode([
  getScript,
  "--root",
  largeCatalogRoot,
  "--catalog",
])).stdout);
assert.equal(largeCatalog.rules.length, largeCatalogRuleCount);
assert.equal(largeCatalog.rules.at(-1).ruleRef, "CORE-300");

await assertFails(
  [getScript, "--root", catalogRoot, "--catalog", "CORE-001"],
  /--catalog cannot be combined with rule IDs/,
);

await runGit(catalogRoot, ["init", "-q"]);
await runGit(catalogRoot, ["config", "user.email", "test@example.com"]);
await runGit(catalogRoot, ["config", "user.name", "Test User"]);
await runGit(catalogRoot, ["add", ".agents/rules"]);
await runGit(catalogRoot, ["commit", "-qm", "rules"]);
const { stdout: commitStdout } = await runGit(catalogRoot, ["rev-parse", "HEAD"]);
const commit = commitStdout.trim();
const { stdout: treeStdout } = await runGit(catalogRoot, ["rev-parse", "HEAD^{tree}"]);
const tree = treeStdout.trim();
const { stdout: blobStdout } = await runGit(catalogRoot, ["rev-parse", "HEAD:.agents/rules/index.md"]);
const blob = blobStdout.trim();

await writeFile(catalogCorePath, catalogCore.replace("先读约束", "脏工作区规则"));
const commitCatalog = JSON.parse((await runNode([
  getScript,
  "--root",
  catalogRoot,
  "--catalog",
  "--commit",
  commit,
])).stdout);
assert.equal(commitCatalog.source.kind, "commit");
assert.equal(commitCatalog.source.commit, commit);
assert.equal(commitCatalog.rules[0].title, "先读约束");
assert.match((await runNode([
  getScript,
  "--root",
  catalogRoot,
  "--commit",
  commit,
  "CORE-001",
])).stdout, /### CORE-001 先读约束/);
assert.equal((await runNode([
  getScript, "--root", catalogRoot, "--commit", commit, "TEST-001",
])).stdout, multilineRule);

const nested = path.join(catalogRoot, "src", "feature");
await mkdir(nested, { recursive: true });
const fromNested = { cwd: nested };
const nestedCatalog = JSON.parse((await runNode([
  getScript, "--catalog", "--optional-source",
], fromNested)).stdout);
assert.deepEqual(nestedCatalog, JSON.parse((await runNode([
  getScript, "--catalog",
], { cwd: catalogRoot })).stdout));
assert.match((await runNode([getScript, "CORE-001"], fromNested)).stdout, /脏工作区规则/);
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--catalog", "--commit", commit,
], fromNested)).stdout), commitCatalog);
assert.match((await runNode([
  getScript, "--commit", commit, "CORE-001",
], fromNested)).stdout, /先读约束/);
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--root", absentRoot, "--catalog", "--optional-source",
], fromNested)).stdout), optionalAbsentCatalog);
const unavailableGit = await assertFails(
  [getScript, "--catalog", "--optional-source"], /Cannot inspect Git repository/,
  { cwd: nested, env: { ...process.env, PATH: "" } },
);
assert.equal(unavailableGit.stdout, "");
await assertFails([initScript], /Cannot inspect Git repository/, {
  cwd: nested, env: { ...process.env, PATH: "" },
});
await runNode([initScript, "--root", nested]);
assert.deepEqual(JSON.parse((await runNode([
  getScript, "--root", nested, "--catalog",
], fromNested)).stdout), optionalEmptyCatalog);
assert.match((await runNode([getScript, "CORE-001"], fromNested)).stdout, /脏工作区规则/);

for (const invalidCommit of [commit.slice(0, 12), tree, blob]) {
  const failure = await assertFails(
    [getScript, "--root", catalogRoot, "--catalog", "--commit", invalidCommit],
    /full normalized commit OID|must resolve to the same commit OID/,
  );
  assert.equal(failure.stdout, "");
}

await rm(path.join(catalogRoot, ".agents/rules"), { recursive: true });
await assertFails(
  [getScript, "--root", catalogRoot, "--catalog", "--optional-source"],
  /Missing rules index/,
);
const missingFromNested = await assertFails(
  [getScript, "--catalog", "--optional-source"], /Missing rules index/, fromNested,
);
assert.equal(missingFromNested.stdout, "");

const invalidCatalogCases = [
  {
    name: "fields-without-heading",
    index: catalogIndex,
    core: legacyRule.replace("### CORE-001 不越界修改", ""),
    pattern: /Rule field without a valid heading/,
  },
  {
    name: "short-id",
    index: catalogIndex,
    core: legacyRule.replace("CORE-001", "CORE-01"),
    pattern: /Invalid rule ID: CORE-01/,
  },
  {
    name: "missing-title",
    index: catalogIndex,
    core: catalogCore.replace("CORE-001 先读约束", "CORE-001   "),
    pattern: /Missing title.*CORE-001/,
  },
  ...["级别", "生效条件", "规则"].map((field) => ({
    name: "duplicate-field",
    index: catalogIndex,
    core: legacyRule.replace("- 级别：MUST", `- ${field}：SHOULD\n- 级别：MUST`),
    pattern: new RegExp(`Duplicate ${field} field.*CORE-001`),
  })),
  {
    name: "example-cannot-supply-missing-field",
    index: catalogIndex,
    core: legacyRule.replace("- 级别：MUST", "\`\`\`md\n- 级别：MUST\n\`\`\`"),
    pattern: /Missing 级别 field/,
  },
  {
    name: "unclosed-fence",
    index: catalogIndex,
    core: `\`\`\`md\n${legacyRule}`,
    pattern: /Unclosed code fence/,
  },
  {
    name: "missing-field",
    index: catalogIndex,
    core: catalogCore.replace("- 生效条件：每次任务\n", ""),
    pattern: /Missing 生效条件 field/,
  },
  {
    name: "invalid-level",
    index: catalogIndex,
    core: catalogCore.replace("- 级别：MUST", "- 级别：REQUIRED"),
    pattern: /Invalid rule level/,
  },
  {
    name: "advisory-level",
    index: catalogIndex,
    core: catalogCore.replace("- 级别：MUST", "- 级别：ADVISORY"),
    pattern: /Invalid rule level/,
  },
  {
    name: "missing-rule-body",
    index: catalogIndex,
    core: catalogCore.replace(
      "- 规则：执行任务前读取项目约束，并引用所使用的约束。\n",
      "",
    ),
    pattern: /Missing 规则 field/,
  },
  {
    name: "empty-rule-body-before-next-rule",
    index: catalogIndex,
    core: catalogCore.replace(
      "- 规则：只修改任务范围内的文件，并在修改说明中列出实际修改文件。\n",
      "- 规则：\n  \n",
    ),
    pattern: /Missing 规则 field/,
  },
  {
    name: "empty-rule-body-with-supplemental-fields",
    index: catalogIndex,
    core: legacyRule.replace(
      "- 规则：不得修改任务范围外的无关代码。\n",
      "- 规则：\n  \n",
    ),
    pattern: /Missing 规则 field/,
  },
  {
    name: "namespace-mismatch",
    index: catalogIndex,
    core: catalogCore.replace("CORE-001", "TEST-002"),
    pattern: /does not match namespace CORE/,
  },
];

for (const invalid of invalidCatalogCases) {
  const invalidRoot = await createFixture(invalid.name);
  await mkdir(path.join(invalidRoot, ".agents/rules/always"), { recursive: true });
  await mkdir(path.join(invalidRoot, ".agents/rules/concerns"), { recursive: true });
  await mkdir(path.join(invalidRoot, ".agents/rules/domain"), { recursive: true });
  await writeFile(path.join(invalidRoot, ".agents/rules/index.md"), invalid.index);
  await writeFile(path.join(invalidRoot, ".agents/rules/always/constraints.md"), invalid.core);
  await writeFile(path.join(invalidRoot, ".agents/rules/concerns/testing.md"), catalogTesting);
  await writeFile(path.join(invalidRoot, ".agents/rules/domain/empty.md"), "");
  const failure = await assertFails(
    [getScript, "--root", invalidRoot, "--catalog"],
    invalid.pattern,
  );
  assert.equal(failure.stdout, "");
  const idFailure = await assertFails(
    [getScript, "--root", invalidRoot, "CORE-001"],
    invalid.pattern,
  );
  assert.equal(idFailure.stdout, "");
}

const conflictRoot = await createFixture("catalog-conflict");
await mkdir(path.join(conflictRoot, ".agents/rules/always"), { recursive: true });
await mkdir(path.join(conflictRoot, ".agents/rules/concerns"), { recursive: true });
await mkdir(path.join(conflictRoot, ".agents/rules/domain"), { recursive: true });
await writeFile(path.join(conflictRoot, ".agents/rules/index.md"), catalogIndex);
await writeFile(path.join(conflictRoot, ".agents/rules/always/constraints.md"), catalogCore);
await writeFile(path.join(conflictRoot, ".agents/rules/concerns/testing.md"), catalogTesting);
await writeFile(path.join(conflictRoot, ".agents/rules/domain/empty.md"), "");
await writeFile(
  path.join(conflictRoot, ".agents/rules/retired.md"),
  `### CORE-001 先读约束

- 替代：无
`,
);
const conflictFailure = await assertFails(
  [getScript, "--root", conflictRoot, "--catalog"],
  /both active and retired/,
);
assert.equal(conflictFailure.stdout, "");

console.log("rule-steward tests passed");
