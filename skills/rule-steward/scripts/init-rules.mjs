#!/usr/bin/env node

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fail, PROJECT_RULES, PUBLIC_RULES, resolveRoot, workspaceRulePath } from "./cli.mjs";

function parseArgs(argv) {
  if (argv.length === 1 && argv[0] === "--help") {
    console.log(`Usage: init-rules.mjs [--root <path>] [--public]
  Default: initialize project rules in .agents/rules/ with an empty CORE.
  --public: create only rules/index.md with an empty Namespaces table.
  With --public in a Git worktree, omit --root or specify the worktree root.`);
    process.exit(0);
  }
  let root = null;
  let directory = PROJECT_RULES;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--public") {
      if (directory === PUBLIC_RULES) fail("Duplicate option: --public");
      directory = PUBLIC_RULES;
      continue;
    }
    if (arg === "--root") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) fail("Missing value for --root");
      root = path.resolve(value);
      i += 1;
      continue;
    }
    fail(`Unknown argument: ${arg}`);
  }
  return { root, directory };
}

const AGENTS_ENTRY_SNIPPET = `建议加入 AGENTS.md 的入口片段：

\`\`\`md
## 项目规则入口

- 日常开发时，实现者先读 \`.agents/rules/index.md\`，项目声明 \`Sources\` 时自行获取项目有效目录。目录包括本地全部 active 规则和各来源 \`Rules\` 清单中采纳的远程规则。每次任务必读目录中的全部 \`CORE\` 正文，按触发条件选读其他规则。
- 正式规则合规审查时，审查者独立获取项目完整有效目录并逐条判断。仅当目录给出完整且有约束力的适用条件，且证据确定条件不成立时，才可直接判为不适用。其余规则按目录的 \`ruleRef\` 读取同一版本的完整正文。
- 获取目录时，用 Node.js 运行 \`rule-steward\` 的 \`get-rules.mjs --catalog\` 并保留返回的 \`source\`。远程规则按索引中的 \`Commit\` 读取，实际提交见 \`source.remotes\`。
- 同一任务的审查默认沿用开发时的索引版本。被审变更调整了采纳配置时，审查者按被审结果重新获取目录和 \`source\`，据此读取同版本正文。此时若被审结果是提交，目录和正文查询都用 \`--commit\` 指定该业务仓提交。
- 涉及规则判断时，引用相关规则 ID，远程引用带来源名，如 \`shared:CORE-001\`。
- 各来源地位相同。适用的规则无法同时满足时，列明冲突规则的完整引用、适用事实和影响，交用户裁决。
- 项目规则不覆盖系统 / 开发者 / 用户指令、仓库 AGENTS.md 或任务显式范围；冲突影响执行权限时，先说明冲突并按更高优先级处理。
\`\`\`

本脚本不会自动修改 AGENTS.md。`;

const { root: requestedRoot, directory } = parseArgs(process.argv.slice(2));
const root = resolveRoot(requestedRoot, { directory });
const rulesRoot = workspaceRulePath(root, directory);

const index = `# Rules Index

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
`;
const files = directory === PUBLIC_RULES ? [["index.md", index]] : [
  ["index.md", index + "| `CORE` | active | `always/constraints.md` | 每次任务必读 |\n"],
  [
    "always/constraints.md",
    `# Constraints

本文件记录每次任务都无条件生效的项目底线规则。

初始化时不包含真实规则。新增规则时使用以下结构，并替换为真实 rule ID。

\`\`\`md
### <RULE-ID> <中文短标题>

- 级别：MUST | SHOULD
- 生效条件：<什么时候适用>
- 规则：
  <完整规范正文，可分段或列点>
\`\`\`
`,
  ],
  [
    "concerns/README.md",
    `# Concerns

\`concerns/\` 是受控扩展目录。

新增 concern 规则文件前，先由 rule-steward 判断它是否是稳定关注点，是否不能被已有 namespace 覆盖，是否不是技术栈大词、临时任务名或 misc 类文件。

有效 concern 规则文件必须在 \`.agents/rules/index.md\` 登记 namespace、状态、文件和触发条件。未登记文件无效。
`,
  ],
  [
    "domain/README.md",
    `# Domain

\`domain/\` 是受控扩展目录。

新增 domain 规则文件前，先由 rule-steward 判断它是否依赖明确业务语义，是否脱离该业务领域就不成立，是否会被多次维护或 review，是否不是一次性需求、页面名、活动名或临时功能名。

有效 domain 规则文件必须在 \`.agents/rules/index.md\` 登记 namespace、状态、文件和触发条件。未登记文件无效。
`,
  ],
];

for (const [relativePath] of files) {
  const filePath = path.join(rulesRoot, relativePath);
  if (existsSync(filePath)) {
    fail(`Refusing to overwrite existing file: ${filePath}`);
  }
}

for (const [relativePath, content] of files) {
  const filePath = path.join(rulesRoot, relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, { flag: "wx" });
}

console.log(`Initialized rule store at ${rulesRoot}`);
if (directory === PROJECT_RULES) {
  console.log("");
  console.log(AGENTS_ENTRY_SNIPPET);
}
