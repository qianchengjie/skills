# 规则维护

规则来源、级别和脚本入口见 [SKILL.md](../SKILL.md)。默认维护项目自身的 `.agents/rules/`。明确维护公共规则时选择提供仓根目录的 `rules/`，初始化和每次查询均使用 `--public`。下文的索引、规则文件和退役记录均相对于本次选定的目录。

## 规则仓结构与登记

`index.md` 使用以下标题和字段。纯本地项目只需 `Namespaces`，纯远程项目只需 `Sources`。以下项目同时使用远程规则和本地底线。

```md
## Sources

### shared

- Git 仓库：https://git.example.com/team/rules.git
- Commit：9a1b2c3d4e5f678901234567890123456789abcd

#### Rules

- CORE-001
- STR-001
- MINI-REQ-003

## Namespaces

| Namespace | 状态 | 文件 | 触发条件 |
| --- | --- | --- | --- |
| `CORE` | active | `always/constraints.md` | 每次任务必读 |
```

### 提供公共规则

`rules/index.md` 只登记 `Namespaces`，声明 `Sources` 会报错。初始化时只生成空的登记表。首次提供公共底线时，按 `ADD_NAMESPACE` 登记 `CORE` 并创建 `rules/always/constraints.md`。提供仓自身的开发与审查从 `.agents/rules/index.md` 获取规则。

维护公共规则时以 `rules/` 内的登记和历史记录为准。写入后用 `get-rules.mjs --public --catalog` 核对目录，再用 `get-rules.mjs --public <RULE-ID>` 核对受影响的正文和退役记录。消费项目按下节接入已提交的公共规则。

### 远程来源

- 每个来源用一个 `### <来源名>` 小节，依次写 Git 仓库、`Commit` 和 `#### Rules`。`Commit` 填写该仓提交的完整小写 Git OID（40 或 64 位）。来源名在项目内唯一、区分大小写，以英文字母开头，后续可用英文字母、数字、点、下划线和连字符，保留 `local`。保持名称稳定，已有引用依靠它定位来源。
- `Rules` 是该项目采纳的完整清单，每行用 `- ` 列出一个该提交中 active 的裸 ID，至少一条，同一来源内不重复。`CORE` 与其他规则一样逐条列出。只有精确 ID 有效。项目不采纳该来源的任何规则时，省略整个来源。
- Git 仓库填写可直接读取的地址，如 HTTPS、SSH 或本地 Git 路径。相对路径从业务仓根目录解析。地址会进入目录，使用无内嵌凭据、无查询参数和片段的仓库 URL，认证由本机 Git 配置提供。按提交读取的索引和规则文件应为普通文件。
- 项目直接声明所需的所有来源。远程读取和版本预览只使用目标提交根目录下的 `rules/`，缺少 `rules/index.md` 时读取失败。业务仓保留来源声明、采纳清单、本地规则和本地退役记录，公共正文由提供仓维护。
- 接入前确认开发与审查环境均支持按清单读取，核对项目入口能发现有效目录中的所有底线。纯远程项目只需创建 `.agents/rules/index.md` 并登记来源。

### 接入与升级

**首次接入**。只给仓库地址时，先用 `compare-rules.mjs` 取得默认分支的具体提交和全部 active 候选原文。已指定提交时传 `--to`。这一步可以查看不含 `CORE` 的公共目录，尚未产生项目采纳清单。

```bash
node skills/rule-steward/scripts/compare-rules.mjs --source shared --repository https://git.example.com/team/rules.git
node skills/rule-steward/scripts/compare-rules.mjs --source shared --repository https://git.example.com/team/rules.git --to "$SHARED_OID" --rules CORE-001,STR-001,MINI-REQ-003
```

结合项目结构、技术栈、依赖及实际使用方式、测试配置、`AGENTS.md` 和现有规则，判断哪些要求应作为项目长期约束。按「建议采纳」「建议不采纳」「需要确认」归纳全部候选，列明具体 ID、项目事实与理由。可合并相同理由。某次变更未触发某条规则，不能据此推断项目无需采纳。

对照本地规则时，含义、级别和生效条件一致的优先复用公共规则，需迁移本地 ID 时按[迁移至公共仓](#迁移至公共仓)单独取得授权。部分重叠时保留本地差异，独立约束继续保留。要求有冲突时列出双方完整引用、冲突场景和影响，交用户裁决。

**调整清单**。在已登记来源的固定提交上，用 `get-rules.mjs --source` 查全部候选及 `adopted` 状态，按完整引用读取候选正文。`--source` 只查指定来源，可配合业务仓 `--commit` 使用。用 `compare-rules.mjs --rules` 传入拟采纳的完整裸 ID 清单，逗号分隔。只改清单时沿用当前固定提交，预览新增采纳与取消采纳的规则。

```bash
node skills/rule-steward/scripts/get-rules.mjs --source shared --catalog
node skills/rule-steward/scripts/get-rules.mjs --source shared shared:TEST-005
node skills/rule-steward/scripts/compare-rules.mjs --source shared --rules CORE-001,TEST-005
```

**移除来源**。取消某来源的最后一条规则时，用 `--remove-source <来源名>` 预览移除整个来源。预览按当前固定提交列出取消采纳的规则，按移除后的项目校验底线。可以与其他来源的调整联合预览，每个来源只指定一次。确认后删除对应来源小节，若已无远程来源，同时移除 `## Sources`。

```bash
node skills/rule-steward/scripts/compare-rules.mjs --remove-source ui
node skills/rule-steward/scripts/compare-rules.mjs --remove-source ui --source shared --rules CORE-001,TEST-005
```

**升级版本**。已有来源沿用登记的仓库和清单。只给 `--source` 时查询默认分支当前提交，用 `--to` 预览指定版本。同时调整清单时一起传 `--to` 和 `--rules`。每个 `--source` 开始一个来源，可联合预览。

```bash
node skills/rule-steward/scripts/compare-rules.mjs --source shared
node skills/rule-steward/scripts/compare-rules.mjs --source shared --to "$SHARED_OID" --rules CORE-001,TEST-005
node skills/rule-steward/scripts/compare-rules.mjs --source shared --to "$SHARED_OID" --source ui --to "$UI_OID"
```

升级只比较登记提交与目标提交。对已采纳规则，结合前后原文说明级别、触发条件、生效条件、正文等变化及影响。新增且未采纳的规则只列摘要，说明是否建议选入。未采纳规则的普通变更略过，历史异常仍须报告。已采纳 ID 退役时，说明原因与替代项，等待用户决定取消采纳或选用哪些替代规则。替代关系本身不改变清单。

**确认与写入**。预览只填充本机 Git 缓存。确定拟用清单后，按具体 OID 连同本地和其余来源校验整个项目。清单中有未知或已退役 ID，或项目缺少有效底线时，预览失败，先解决诊断中的问题并重新预览。

在业务仓全仓查找受影响的完整引用，结合上下文判断哪些仍作为约束或执行依据。普通示例、历史审查和 `retired.md` 中的历史替代记录保留原样。

| 预览结果 | 写入前的处理 |
| --- | --- |
| 无法确定目标提交、获取目标规则或通过目标项目结构校验 | 停止，报告具体阻塞原因。 |
| 旧版本无法读取 | 明示差异未知，用户明确接受该风险后才能继续。 |
| active ID 消失且未登记退役、退役 ID 被复用或退役记录消失 | 列明异常及影响，用户明确接受对应风险后才能继续。 |
| 仍在使用的引用失效 | 说明使用位置、影响和替代建议，等待用户决定是否同步迁移。 |

向用户展示具体提交、拟采纳清单或清单变化及影响，经确认后写入。用户已明确指定来源、相关提交和采纳范围时按授权执行，仍须处理上表中的问题。复查接入或升级时用 `--to` 固定已确认的目标提交。移除来源时核对当前提交和取消范围与已确认内容一致。

同时维护多个来源时，统一预览并汇总所有差异和待决事项。任一项未决时整批暂停，除非用户明确要求拆开。确认齐全后统一更新 `Sources` 及获准迁移的引用。用 `get-rules.mjs --catalog` 核对全部来源、实际提交和完整引用，读取受影响的规则正文验证路由。

### Namespace

- `Namespaces` 表使用示例中的列名和顺序，各行连续且以 `|` 开头和结尾。各来源的 `CORE` 固定绑定所在规则目录的 `always/constraints.md`。项目可保留初始化时的空 active `CORE`。没有本地 active `CORE` 时，项目至少采纳一条远程 active `CORE` 规则。
- Namespace 在所属来源内唯一，由一段或多段组成，段间用 `-` 连接，每段匹配 `^[A-Z][A-Z0-9]*$`，如 `REQ`、`MINI-REQ`、`ENT-TEST`、`MINI-REQ-V2`。工具将完整 namespace 视为一个标识符，不解释各段的业务含义。
- 状态为 `active` 或 `retired`，触发条件必填。文件使用相对路径，不能含 `..` 路径段、`./` 前缀或反斜杠。
- active namespace 与实际存在的 active 文件一一对应。除 `CORE` 外，active 文件只能是 `concerns/` 或 `domain/` 目录下的直接子文件，扩展名为 `.md`。`README.md` 只作目录说明，不定义规则 ID。`index.md` 和 `retired.md` 不作为规则文件登记。
- retired namespace 保留登记和历史路径，原文件可以不存在。

## 规则 ID 与正文格式

定义规则时使用裸 ID，以最后一个 `-` 分隔完整 namespace 和三位数字编号，如 `REQ-001`、`MINI-REQ-001`。前缀必须与文件登记的 namespace 完全一致。新 namespace 从 `001` 开始，其余取选定规则目录内该 namespace 中 active 与 retired 的最大编号加一，不重排、回填或复用。

同一条规则修改后保留 ID，通过 Git 提交区分历史版本。消费方用 `来源名:规则ID` 引用远程规则，如 `shared:MINI-REQ-001`。不同来源可以独立使用相同 ID。

一条规则声明项目中某类对象应满足的一项约束。`生效条件` 说明约束何时适用，`规则` 正文说明该对象的哪些状态或行为符合要求、有哪些例外、依据哪些事实作出判断。

```md
### <RULE-ID> <中文短标题>

- 级别：MUST | SHOULD
- 生效条件：<什么时候适用>
- 规则：
  <完整规范正文，可分段或列点>
```

每条规则以 ID 和非空标题开头，级别、生效条件和正文各填写一次。级别二选一。正文可写在 `规则：` 同一行，后续段落或列表缩进，空行可分段。规则须独立成立，不得要求加载、展开或继承其他 ID。

文件级说明放在首条规则之前。之后的说明和示例归入相关规则块，不插入独立的非规则章节。规则格式示例使用成对的 Markdown 代码围栏，围栏内的标题和字段仅作示例，查询正文时随所属规则块保留。

## 规则入库标准

先明确约束对象和单一判断点，找出哪些事实决定规则是否适用、该对象怎样才算违反要求。修改已有规则时，区分需要纠正的误判和仍应保持的正确判断，据此确定生效条件和正文。

逐项核对候选文本，追问「删去这一项，在哪种具体情形下会误判本条规则的适用性或该对象的合规性？」只保留准确作出这些判断所必需的要求、例外和证据说明。审查者如何处理判定结果，由消费工作流规定。

默认不新增规则。先核实要求本身的正确性，再用历史事故、finding 或重复失败证明入库必要性。两者均成立后，由 agent 或审查者检查拟写入文本的格式、完整规范、语义影响和以下七项标准。

1. **长期且可重复**：适用于多个任务，排除临时背景、单文件或单个 PR 的细节及具体工作流的交付格式。
2. **AI 易错**：对应 AI 容易忽略、误判、绕过或反复犯错的场景。
3. **可执行**：能指导 agent 做明确动作。
4. **可审查、可留证**：审查者能依据决定性事实判断 `pass / failed / cannot-verify`，并说明依据。
5. **原子且非重复**：每条只含一个可独立判定的要求。能独立触发、失败或修复的要求应拆分或分别归入已有规则。已有 active 规则覆盖时，应修改或合并已有规则。
6. **生效条件明确**：能根据事实判断何时适用。
7. **低噪音**：降低未来错误的收益大于读取和维护成本。

## 维护决策与授权

对每个候选使用以下决策之一，说明满足或未满足入库标准的依据。新增或修改规则时，指出单一判断点及是否存在能独立触发、失败或修复的要求。

| 决策 | 维护动作 |
| --- | --- |
| `NO_RULE` | 不入库。 |
| `UPDATE_RULE` | 修改已有 active 规则。 |
| `ADD_RULE` | 在已有 namespace 中新增 active 规则。 |
| `ADD_NAMESPACE` | 登记新的 namespace 并创建对应的规则文件。 |
| `RETIRE_RULE` | 从 active 文件移除规则并写入 `retired.md`。 |

选择维护动作只确定拟采用的路径。写入 active 规则前必须对最终文本重新核对全部入库标准。每次实质改写都按新候选重新决策。正确性或必要性依据不足，或任一入库标准不满足时，必须选择 `NO_RULE`，停止写入。

- **中风险**：在已有 namespace 下新增规则，记录决策、入库依据、修改文件和验证结果。
- **高风险**：新增 namespace、修改 active 规则语义、退役规则，或变更 `Sources` 使项目采用的规则集合、仓库或提交发生变化。用户未明确点名维护动作和对象时，先说明建议和影响，等待确认后再修改。无论是否已点名，都要记录决策、影响范围、判断依据、修改文件、验证结果和剩余风险。

### Namespace 准入

新增 `concerns/` 或 `domain/` 文件前，确认现有 namespace 无法自然容纳新规则，新分类有清晰稳定、可判断且会被多个任务反复命中的触发条件，并能绑定唯一 active 文件和独立 ID 前缀。技术栈大词、临时项和 `misc` 等兜底分类不予登记。通过后登记到 `index.md`。

## 验证要求

内容审查通过后，以下维护必须在写入前读取并遵循[候选行为验证](behavioral-validation.md)。

- `ADD_RULE`、新 namespace 的首条 active 规则和实质语义 `UPDATE_RULE`。
- 声称替代规则覆盖旧规则的 `RETIRE_RULE`。

查询、初始化、编号、路由和纯格式编辑不需要候选行为验证。

写入后做结构验证，核对 `index.md` 登记、受影响 ID 的文件路由和预期状态，确认没有 active / retired 冲突。

## 规则退役

退役审查旧规则是否应保留及替代覆盖情况，无需对将移除的规则重做七项入库审查。

- 有替代时，退役前逐个确认替代 ID 可读取且为 active，再验证最终替代集合。未知或已退役的替代 ID 阻塞退役。
- 无替代时，以权威依据证明原约束已取消或不再适用，填 `替代：无`。

首次退役时才创建 `retired.md`。在同一次修改中从 active 文件移除规则块，并以原 ID 和原标题追加退役记录。退役 ID 仍须使用已登记的 namespace。公共目录的替代项只允许同一目录内的裸 ID 或 `无`。项目自身的退役记录还可以使用带来源名的远程引用。

```md
### REQ-003 请求层不承载 UI 语义

- 替代：REQ-007, STA-002
- 原因：拆分为请求契约和状态归属规则
```

按目录版本逐个查询原 ID，只有返回 `DEPRECATED` 才能确认退役完成。部分规则退役时 namespace 保持 `active`。全部 ID 都已迁入 `retired.md` 且逐个验证通过后，可将 namespace 标为 `retired`。退役项目本地 `CORE` 时，项目须已采纳至少一条远程 active `CORE` 规则。重新激活时延续本仓历史编号。

### 迁移至公共仓

逐仓核对约束含义、级别和生效条件。公共规则优先沿用各仓一致的编号，本地特有规则保留原 ID。迁出规则按上述退役要求处理，即使公共仓沿用了相同编号，也保留原本地 ID 和原标题，将替代项写为完整远程引用。

```md
### REQ-003 请求层不承载 UI 语义

- 替代：shared:REQ-003
- 原因：迁移至公共规则仓
```

同步更新仍在使用的引用。历史审查保留原引用，`retired.md` 保留退役当时的替代关系。公共规则后续修改或再次退役由提供方在 `rules/` 中记录。读取远程退役记录时，工具为替代 ID 补上消费项目登记的来源名。
