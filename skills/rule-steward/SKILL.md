---
name: rule-steward
description: "当用户要求初始化、查询、解释、检查或维护项目规则仓 `.agents/rules/`，包括接入、比较或升级远程规则，以及管理规则 ID、级别、namespace、index.md 和规则退役时使用。普通代码审查不触发。"
---

# rule-steward

## 职责与授权

管理项目规则的登记、读取、维护和退役。只有用户明确要求初始化或维护规则仓时，才可在授权范围内推断或写入项目特定规则。

使用规则的工作流负责定义交付格式和证据载体。工作流或审查者判断哪些规则适用于当前变更、代码是否符合要求，引用完整的 `ruleRef` 并记录依据。审查时独立核对上游选取的规则。

## 规则来源与读取

项目的 `.agents/rules/index.md` 通过 `Sources` 登记直接消费的 Git 仓库及其固定提交，通过 `Namespaces` 登记本地规则。可只用其中一张表，也可同时使用。各来源只贡献自己登记的规则。维护远程规则正文须在所属仓库及其授权范围内进行。

各来源独立登记 namespace、触发条件、文件路由和稳定、不可复用的 ID。`CORE` 承载无条件生效的项目底线，整个项目至少有一个 active `CORE`。日常任务先读取各来源的全部 active `CORE` 正文，再按触发条件选读其他规则。每条规则独立表达完整要求，读取时不展开引用或继承关系。

各来源地位相同。适用的要求无法同时满足时，消费方列明冲突的完整引用、适用事实与影响，交用户裁决。项目规则不覆盖系统、开发者、用户指令、仓库 AGENTS.md 或任务显式范围。冲突影响执行权限时，先说明冲突并按更高优先级指令处理。项目可以没有 `.agents/AGENTS.md`。

### 发现与获取

- 用 `--catalog` 获取所有来源的完整 active 目录。目录包含 `ruleRef`、标题、级别、namespace 触发条件、生效条件和来源文件。按 `ruleRef` 读取同一来源版本的完整 Markdown 规则块。
- 裸 ID 只查本地。远程引用带项目声明的来源名，如 `shared:CORE-001`，纯远程项目也如此。返回正文的标题使用完整引用，正文内的原始引用按所属仓库解释。已退役 ID 返回含原标题、替代规则和原因的 `DEPRECATED` 提示。未知引用查询失败。

### 固定来源版本

每个远程来源只读 `Sources` 的 `Commit` 列指定的提交。所有提交均使用完整的 40 或 64 位小写十六进制 Git OID，且须直接指向该提交。优先使用本机缓存中对应仓库的 Git 对象，未命中时按同一 OID 获取，获取或校验失败即报错。

读取规则的角色各自保留首次目录返回的完整 `source`。同一任务的目录、正文和审查沿用同一份业务仓索引。默认读取工作区。任务指定规则来源提交时，每次查询都用 `--commit` 传入该业务仓提交，同时固定本地规则和各远程来源版本。

`source` 包含 `kind`、`indexHash`、`files` 和指定的 `commit`（如有）。`source.remotes` 逐个列出远程来源的 `name`、`repository`、实际 `commit` 及索引、文件摘要。各来源的 `files` 使用该仓相对路径，包含空的 active 文件，不含 `retired.md`。

### 空目录与读取失败

普通 `--catalog` 要求规则来源存在。仅工作区的 `--catalog` 可加 `--optional-source`，不能与 `--commit` 同用。

| 读取结果 | 含义 |
| --- | --- |
| `source.kind = absent` 且 `rules = []` | 使用 `--optional-source` 时，工作区、Git index 和 HEAD 均未显示当前有规则来源。 |
| `source.kind = workspace` 或 `commit` 且 `rules = []` | 规则仓有效，当前没有 active 规则，保留实际来源。 |
| 读取失败 | 无法取得可信结果，不得按空集合处理。 |

工作区、Git index 或 HEAD 显示来源应存在时，`--optional-source` 同样要求成功读取完整规则集合。任一声明来源无法取得、索引或 active 文件解析失败、退役 ID 无法读取或同一来源内登记冲突，查询均失败。对 `retired.md`，目录查询只校验退役 ID 及其登记和冲突，按 ID 查询和版本比较解析完整退役记录。

`get-rules.mjs` 通过全部校验后才写 stdout，诊断写入 stderr。批量查询任一 ID 失败时不输出部分正文。

## 规则级别

- `MUST` 表示规则适用时必须满足。
- `SHOULD` 表示规则适用时默认应满足，偏离时须说明原因和风险。

## 脚本入口

脚本默认使用当前 Git 工作区根目录，非 Git 项目使用当前目录。可用 `--root <path>` 指定工作区目录。`get-rules.mjs` 指定 `--commit` 时从目标 Git 仓库根目录读取该提交。目录查询与按 ID 查询互斥。下例为一个本地与公共底线共存的项目。

```bash
node skills/rule-steward/scripts/get-rules.mjs --catalog
node skills/rule-steward/scripts/get-rules.mjs CORE-001 shared:CORE-001
node skills/rule-steward/scripts/get-rules.mjs --commit "$PROJECT_OID" --catalog
```

明确要求初始化空规则仓时，运行 `node skills/rule-steward/scripts/init-rules.mjs`。任一目标文件已存在即失败，不覆盖文件，也不自动修改 AGENTS.md。

## 维护规则

查询、解释级别和初始化空仓属于低风险操作，可按请求直接执行并说明结果。核对登记、编号或文件格式时查阅[维护指南](references/maintenance.md)。接入、比较、升级或移除远程来源，处理候选规则或新增、修改、退役规则及 namespace 前，必须先读该指南，按维护动作核对授权和验证要求。

接入和升级前用 `compare-rules.mjs` 只读预览候选版本。按维护指南处理差异、历史异常和使用中的引用，取得必要确认后再统一修改 `Sources`。仅请求比较时交付结果即可。

起草或修改规则时，从实际问题和此前讨论中提取已确认的需求与可核实的事实，结合现行规则独立推导最小充分规范。此前方案中的建议仍须逐项判断入库必要性。

脚本只检查必要字段、编号、路由和来源冲突等结构。规则正确性、完整性、证据充分性及入库必要性由内容审查判断。需要验证实际行为时，按维护指南进入[候选行为验证](references/behavioral-validation.md)。
