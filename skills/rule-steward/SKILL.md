---
name: rule-steward
description: "当用户要求初始化、查询、解释、检查或维护项目规则 `.agents/rules/` 或对外提供的公共规则 `rules/`，包括接入远程来源、选择采纳的规则、比较或升级版本，以及管理规则 ID、级别、namespace、index.md 和规则退役时使用。普通代码审查不触发。"
---

# rule-steward

## 职责与授权

管理项目规则和公共规则的登记、读取、维护和退役。只有用户明确要求初始化或维护规则时，才可在授权范围内推断或写入规则。

默认操作项目自身的 `.agents/rules/`，包括查询和接入该项目使用的远程规则。仅在用户明确要求查看或维护提供仓对外发布的规则时，选择该仓根目录的 `rules/`，初始化和查询使用 `--public`。两个目录独立登记和编号。提供公共规则不会使它们自动成为本仓的开发或审查依据。

使用规则的工作流负责定义交付格式和证据载体。工作流或审查者判断哪些规则适用于当前变更、代码是否符合要求，引用完整的 `ruleRef` 并记录依据。审查时独立核对上游选取的规则。

## 规则来源与读取

项目的 `.agents/rules/index.md` 通过 `Sources` 逐来源登记 Git 仓库、固定 `Commit` 和明确采纳的 `Rules` 清单，通过 `Namespaces` 登记本地规则。可只用其中一节，也可同时使用。每个远程来源只读取指定提交的 `rules/index.md` 及其公共规则，缺少该索引时读取失败。公共索引只登记 `Namespaces`，不得声明 `Sources`。

**项目采纳**决定有效目录，包含全部本地 active 规则和各远程来源逐条采纳的 active 规则。**本次适用性**由消费方结合该目录、规则正文和具体事实判断。各来源独立登记 namespace、触发条件、文件路由和稳定、不可复用的 ID。每条规则独立表达完整要求，读取时不展开引用或继承关系。

`CORE` 承载无条件生效的底线，远程 `CORE` 也按 ID 采纳。公共目录可以不含 `CORE`。项目没有本地 active `CORE` 时，须采纳至少一条远程 active `CORE` 规则。日常任务先读完项目有效目录中的全部 `CORE` 正文，再按触发条件选读其他规则。

各来源地位相同。适用的要求无法同时满足时，消费方列明冲突的完整引用、适用事实与影响，交用户裁决。项目规则不覆盖系统、开发者、用户指令、仓库 AGENTS.md 或任务显式范围。冲突影响执行权限时，先说明冲突并按更高优先级指令处理。项目可以没有 `.agents/AGENTS.md`。

### 发现与获取

- 开发和审查用 `--catalog` 获取项目完整有效目录。目录包含 `ruleRef`、标题、级别、namespace 触发条件、生效条件和来源文件。按 `ruleRef` 读取同一来源版本的完整 Markdown 规则块。
- 在消费项目中，裸 ID 只查本地。远程引用带项目声明的来源名，如 `shared:CORE-001`，纯远程项目也如此。返回正文的标题使用完整引用，正文内的原始引用按所属规则目录解释。未知引用和未采纳的 active 规则查询失败。已退役 ID 可查到含原标题、替代规则和原因的 `DEPRECATED` 提示，替代项的采纳状态独立判断。
- 维护已登记来源的采纳清单时，用 `--source <来源名> --catalog` 查看固定提交的全部 active 候选和逐条 `adopted` 标记。用同一个 `--source` 和带来源名的引用读取候选正文。详见[接入与升级](references/maintenance.md#接入与升级)。
- 在提供仓用 `--public` 只查询 `rules/`，使用裸 ID。公共规则的定义、引用和退役替代项均不带来源名。消费方读取公共退役记录时，工具为替代 ID 补上该项目的来源名。

### 固定来源版本

每个远程来源只读该来源 `Commit` 指定的提交。所有提交均使用完整的 40 或 64 位小写十六进制 Git OID，且须直接指向该提交。优先使用本机缓存中对应仓库的 Git 对象，未命中时按同一 OID 获取，获取或校验失败即报错。

读取项目规则的角色各自保留首次目录返回的完整 `source`。目录与正文使用同一份业务仓索引。默认读取工作区。指定规则来源提交时，每次查询都用 `--commit` 传入该业务仓提交，同时固定本地规则、各远程版本和采纳清单。

同一任务的审查默认沿用开发时的索引版本。被审变更调整了采纳配置时，即使远程 `Commit` 未变，审查者也按被审结果重新获取目录和 `source`。此时若被审结果是提交，目录和正文查询都用 `--commit` 指定该业务仓提交。

`source` 包含 `kind`、`indexHash`、`files` 和指定的 `commit`（如有）。`source.remotes` 逐个列出远程来源的 `name`、`repository`、实际 `commit` 及索引、文件摘要。各来源的 `files` 使用该仓相对路径，包含空的 active 文件，不含 `retired.md`。

### 空目录与读取失败

普通 `--catalog` 要求规则来源存在。仅工作区的 `--catalog` 可加 `--optional-source`，不能与 `--commit` 同用。

| 读取结果 | 含义 |
| --- | --- |
| `source.kind = absent` 且 `rules = []` | 使用 `--optional-source` 时，工作区、Git index 和 HEAD 均未显示当前有规则来源。 |
| `source.kind = workspace` 或 `commit` 且 `rules = []` | 规则仓有效，当前没有 active 规则，保留实际来源。 |
| 读取失败 | 无法取得可信结果，不得按空集合处理。 |

工作区、Git index 或 HEAD 显示来源应存在时，`--optional-source` 同样要求成功读取完整规则集合。每个声明来源先校验完整索引及全部 active 文件，再按清单选取。任一来源无法取得、解析失败、同源登记冲突或清单含未知或已退役 ID，查询均失败。对 `retired.md`，目录查询只校验退役 ID 及其登记和冲突，按 ID 查询和版本比较解析完整退役记录。

`get-rules.mjs` 通过全部校验后才写 stdout，诊断写入 stderr。批量查询任一 ID 失败时不输出部分正文。

## 规则级别

- `MUST` 表示规则适用时必须满足。
- `SHOULD` 表示规则适用时默认应满足，偏离时须说明原因和风险。

## 脚本入口

脚本默认使用当前 Git 工作区根目录，非 Git 项目使用当前目录。可用 `--root <path>` 指定工作区目录。在 Git 工作区内使用 `--public` 时，显式传入的 `--root` 必须指向工作区根目录。`get-rules.mjs` 指定 `--commit` 时从目标 Git 仓库根目录读取该提交。目录查询与按 ID 查询互斥。下例为一个本地与公共底线共存的项目。

```bash
node skills/rule-steward/scripts/get-rules.mjs --catalog
node skills/rule-steward/scripts/get-rules.mjs CORE-001 shared:CORE-001
node skills/rule-steward/scripts/get-rules.mjs --commit "$PROJECT_OID" --catalog
```

明确要求初始化项目规则时，运行 `node skills/rule-steward/scripts/init-rules.mjs`。初始化公共规则时加 `--public`，只创建含空 `Namespaces` 表的 `rules/index.md`。任一目标文件已存在即失败，不覆盖文件，也不自动修改 AGENTS.md。

维护公共规则时，`get-rules.mjs --public --catalog` 可检查未提交的公共目录，`get-rules.mjs --public REQ-001` 读取正文。两者加 `--commit` 时均传入提供仓的完整提交哈希。

## 维护规则

查询、解释级别和初始化空仓属于低风险操作，可按请求直接执行并说明结果。核对登记、编号或文件格式时查阅[维护指南](references/maintenance.md)。接入、比较、升级或移除远程来源，处理候选规则或新增、修改、退役规则及 namespace 前，必须先读该指南，按维护动作核对授权和验证要求。

接入、调整采纳清单、升级或移除来源前用 `compare-rules.mjs` 只读预览。首次接入结合项目事实逐条建议，按维护指南处理差异、历史异常和使用中的引用，确认涉及的来源、提交和采纳范围后再统一修改 `Sources`。仅请求比较时交付结果即可。

起草或修改规则时，从实际问题和此前讨论中提取已确认的需求与可核实的事实，结合现行规则独立推导最小充分规范。此前方案中的建议仍须逐项判断入库必要性。

脚本只检查必要字段、编号、路由和来源冲突等结构。规则正确性、完整性、证据充分性及入库必要性由内容审查判断。需要验证实际行为时，按维护指南进入[候选行为验证](references/behavioral-validation.md)。
