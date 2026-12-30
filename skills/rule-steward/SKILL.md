---
name: rule-steward
description: "当用户要求初始化、查询、解释、检查或维护项目规则仓 `.agents/rules/`，包括规则 ID、级别、namespace、index.md 和规则退役时使用。普通代码审查不触发。"
---

# rule-steward

## 职责与授权

管理项目规则的登记、读取、维护和退役。只有用户明确要求初始化或维护规则仓时，才可在授权范围内推断或写入项目特定规则。

使用规则的工作流负责定义交付格式和证据载体。工作流或审查者判断哪些规则适用于当前变更、代码是否符合要求，引用规则 ID 并记录依据。审查时独立核对上游选取的规则。

## 规则来源与读取

namespace 登记、规则 ID 和正文以 `.agents/rules/` 为准。项目规则不覆盖系统、开发者、用户指令、仓库 AGENTS.md 或任务显式范围。冲突影响执行权限时，先说明冲突并按更高优先级指令处理。项目可以没有 `.agents/AGENTS.md`。

`index.md` 登记 namespace、触发条件和文件路由。`CORE` 承载无条件生效的项目底线。规则以已登记的 namespace 为前缀，使用稳定、不可复用的 ID。每条 active 规则独立表达完整要求，可提及其他 ID，读取时不展开引用或继承关系。

### 发现与获取

- 用 `--catalog` 发现全部 active 规则。目录包含 ID、标题、级别、namespace 触发条件、生效条件和来源文件。判断具体要求时，按 ID 从目录对应的同一来源获取完整正文。
- 保留目录返回的完整 `source`。规则仓存在时，来源包含 `kind`、`indexHash`、`files` 和指定的 `commit`（如有）。`source.files` 列出全部 active 文件的仓库相对路径（`.agents/rules/...`）和内容摘要，含空文件，不含 `retired.md`。
- 默认读取工作区。指定 `--commit` 时，目录和正文都使用同一完整规范 commit OID（40 或 64 位，Git 解析结果须与输入一致）。短 OID、tree、blob 均无效，读取失败不回退到工作区。
- 按 ID 查询返回完整 Markdown 规则块。已退役 ID 查询成功，返回含原标题、替代规则和原因的 `DEPRECATED` 提示。未知 ID 查询失败。

### 空目录与读取失败

普通 `--catalog` 要求规则来源存在。仅工作区的 `--catalog` 可加 `--optional-source`，不能与 `--commit` 同用。

| 读取结果 | 含义 |
| --- | --- |
| `source.kind = absent` 且 `rules = []` | 使用 `--optional-source` 时，工作区、Git index 和 HEAD 均未显示当前有规则来源。 |
| `source.kind = workspace` 或 `commit` 且 `rules = []` | 规则仓有效，当前没有 active 规则，保留实际来源。 |
| 读取失败 | 无法取得可信结果，不得按空集合处理。 |

只要工作区、Git index 或 HEAD 显示来源应存在，索引、active 文件或退役 ID 读取或解析失败、来源冲突都会使查询失败，即使指定了 `--optional-source`。对 `retired.md`，目录查询只校验退役 ID 及其登记和冲突，按 ID 查询时才解析完整退役记录。

`get-rules.mjs` 通过全部校验后才写 stdout，诊断写入 stderr。批量查询任一 ID 失败时不输出部分正文。

## 规则级别与处置

一条规则声明项目中某类对象应满足的一项约束。`生效条件` 说明约束何时适用，`规则` 正文说明该对象的哪些状态或行为符合要求、有哪些例外、依据哪些事实作出判断。

规则适用时，消费工作流或审查者依据完整规范与决定性事实判断该对象是否符合要求，材料不足时为 `cannot-verify`。判定后再按规则级别决定如何处置。

| 级别 | 适用时的要求 | `cannot-verify` 的处置 |
| --- | --- | --- |
| `MUST` | 必须满足，违反应导致审查失败。 | 阻塞 passed / done，直到补齐证据或按下述授权处理。 |
| `SHOULD` | 默认应满足，偏离须说明原因和风险。 | 记录风险，由消费工作流或审查者判断是否阻塞。 |

消费工作流支持降级时，对无法验证的 `MUST` 使用显式 `waiver` 或 `accepted-risk` 记录授权来源、适用范围、原因和剩余风险。保留 `cannot-verify` 结论，不得改写为 `passed`。

## 脚本入口

`init-rules.mjs` 和 `get-rules.mjs` 默认使用当前 Git 工作区根目录，非 Git 项目使用当前目录。可用 `--root <path>` 指定工作区目录。`get-rules.mjs` 指定 `--commit` 时从目标 Git 仓库根目录读取该提交。目录查询与按 ID 查询互斥。以下以 `CORE-001` 为例，其他参数组合见 `--help`。

```bash
node skills/rule-steward/scripts/get-rules.mjs --catalog
node skills/rule-steward/scripts/get-rules.mjs CORE-001
node skills/rule-steward/scripts/get-rules.mjs --help
```

明确要求初始化空规则仓时，运行 `node skills/rule-steward/scripts/init-rules.mjs`。任一目标文件已存在即失败，不覆盖文件，也不自动修改 AGENTS.md。

## 维护规则

查询、解释级别和初始化空仓属于低风险操作，可按请求直接执行并说明结果。核对登记、编号或文件格式时查阅[维护指南](references/maintenance.md)。处理候选规则或新增、修改、退役规则及 namespace 前，必须先读该指南，按维护动作核对授权和验证要求。

起草或修改规则时，从实际问题和此前讨论中提取已确认的需求与可核实的事实，结合现行规则独立推导最小充分规范。此前方案中的建议仍须逐项判断入库必要性。

脚本只检查必要字段、编号、路由和来源冲突等结构。规则正确性、完整性、证据充分性及入库必要性由内容审查判断。需要验证实际行为时，按维护指南进入[候选行为验证](references/behavioral-validation.md)。
