# rule-steward：维护可重复使用的项目规则

项目中的一些约定需要被不同任务和审查者反复使用。`rule-steward` 管理这些规则的定义、编号、获取和退役，让使用者能找到当前有效的要求，并引用具体依据。

具体执行要求见 [SKILL.md](../skills/rule-steward/SKILL.md)。

## 让规则值得长期保留

每增加一条规则，后续任务就增加一份阅读、判断和维护成本。因此，候选规则需要有正确性依据，也需要证据说明它解决了值得反复防范的问题。

适合保留的规则通常对应 AI 容易忽略的长期约定，能够指导明确动作，并能通过具体事实判断是否遵守。一次性任务要求留在任务中，已经由现有规则覆盖的内容优先合并或调整。

规则还需要有清楚的生效条件和单独可判断的要求。这样，审查者才知道何时检查，以及问题究竟出在哪里。

## 在项目间共享规则

团队可以在现有 Git 仓库中提供公共规则。仓库根目录的两个入口各有用途。

| 入口 | 用途 |
| --- | --- |
| `.agents/rules/index.md` | 本仓开发和审查使用的规则。可登记本地 `Namespaces` 和远程 `Sources`。 |
| `rules/index.md` | 供其他项目接入的公共规则。只登记 `Namespaces`，声明 `Sources` 会报错。 |

两个目录独立编号。即使都定义了 `CORE-001`，本仓开发和审查也只使用项目入口选定的规则。公共规则放在 `rules/` 下不会自动约束提供仓。

### 提供公共规则

在提供仓中明确要求 `rule-steward` 初始化或维护公共规则。脚本使用 `--public` 选择 `rules/`。从 Git 工作区的子目录启动时会自动定位仓根，显式指定 `--root` 时必须传入工作区根目录。下面以已全局安装的 Skill 为例。

```bash
scripts="$HOME/.agents/skills/rule-steward/scripts"
node "$scripts/init-rules.mjs" --public
node "$scripts/get-rules.mjs" --public --catalog
```

初始化只创建含空 `Namespaces` 表的 `rules/index.md`。按[登记规范](../skills/rule-steward/references/maintenance.md)添加公共规则后，可以用 `get-rules.mjs --public REQ-001` 检查尚未提交的规则，也可以加 `--commit` 查询提供仓的指定提交。提供方使用裸 ID，`rules/retired.md` 中的替代项只填写同一公共目录中的 ID 或 `无`。

### 接入公共规则

开发和审查环境都应使用从远程仓根目录 `rules/` 读取规则的版本。预览和日常读取均要求指定提交包含 `rules/index.md`。团队发布规则后，各项目通过更新索引中的提交选择采用时间。同一业务仓版本下，成员在不同时间开发和审查都使用相同的公共规则。

只消费远程规则的项目只需维护 `.agents/rules/index.md`。下例的 `Commit` 为示意值，接入时填写公共仓的完整提交哈希。

```md
## Sources

| 来源 | Git 仓库 | Commit |
| --- | --- | --- |
| shared | https://git.example.com/team/rules.git | 9a1b2c3d4e5f678901234567890123456789abcd |
```

有本地规则时，在同一文件保留 `## Namespaces` 表。纯本地项目继续使用原格式。每个项目直接声明需要的全部来源。

公共目录可以只提供某一类规则，例如 UI 规范。消费项目合并所有来源后至少有一个 active `CORE`。每次任务都要读完各来源的 active `CORE`，其他 namespace 根据触发条件选读。项目可以用本地规则补充公共底线，也可以只维护本地业务规则。适用要求存在无法同时满足的冲突时，列出完整引用、冲突场景和影响，交用户裁决。

## 让引用和获取保持可靠

各规则目录按登记的分类组织规则，并使用稳定编号。编号让审查意见可以指向具体规则。目录用于发现完整的有效规则集合，正文承载完整要求和例外。

在消费项目中，裸 ID 如 `REQ-001` 始终定位到本地规则。远程规则使用项目声明的来源名，如 `shared:REQ-001`。两者可以同时生效，分别判断。读取工具为公共规则和公共退役记录中的替代 ID 补上项目声明的来源名。

在业务仓中用 `--catalog` 获取完整目录，保留返回的 `source`。本地默认读取工作区。远程规则按索引中的 `Commit` 读取，`source.remotes` 列出各来源和实际提交。追溯历史时，目录和正文查询都用 `--commit` 传入同一业务仓的完整提交哈希。

```bash
scripts="$HOME/.agents/skills/rule-steward/scripts"
node "$scripts/get-rules.mjs" --catalog
node "$scripts/get-rules.mjs" shared:CORE-001
node "$scripts/get-rules.mjs" --commit "$PROJECT_OID" --catalog
node "$scripts/get-rules.mjs" --commit "$PROJECT_OID" shared:CORE-001
```

Git 对象按仓库在用户缓存目录共享，默认位于 `~/.cache/rule-steward/repositories/`，设置了绝对路径 `XDG_CACHE_HOME` 时使用该目录下的 `rule-steward/repositories/`。命中指定提交可直接离线读取。缓存未命中时只获取该提交，获取或校验失败就报告错误。公共仓需要保留可供新成员获取的历史提交。

规则更新保留 ID，版本随所在仓库的 Git 提交追溯。本地规则迁到公共仓时，在本地 `retired.md` 保留原 ID、原标题、原因和替代引用（如 `shared:REQ-003`），同步更新仍在使用的引用。历史记录保留迁移当时的替代关系。若本地 `CORE` 已全部迁出且有远程底线，可保留 retired 登记并删除原文件。

## 预览和升级公共规则

首次接入只提供仓库地址，或要求升级到最新版时，`compare-rules.mjs` 查询远程默认分支并展示候选提交和规则原文。维护者说明影响，得到确认后写入已展示的哈希。已经指定目标提交时传入 `--to`。脚本只更新本机 Git 缓存，业务仓的声明和引用由维护者在授权范围内修改。

```bash
scripts="$HOME/.agents/skills/rule-steward/scripts"
node "$scripts/compare-rules.mjs" --source shared --repository https://git.example.com/team/rules.git
node "$scripts/compare-rules.mjs" --source shared
node "$scripts/compare-rules.mjs" --source shared --to "$SHARED_OID"
```

预览校验整个候选项目。升级只比较当前提交和目标提交，展示变化规则的前后原文。旧版本无法读取、规则被直接删除、退役 ID 被复用或退役记录消失时，先说明风险并等待明确接受。业务仓仍在使用的引用失效时，先决定如何迁移。多个来源可重复指定 `--source` 联合预览，待决事项解决后统一更新。具体要求见[接入与升级](../skills/rule-steward/references/maintenance.md#接入与升级)。

## 分开验证结构、内容和行为

规则能被工具读出来，只说明格式与来源关系可以解析。它是否正确、值得加入，以及是否真的改善 AI 行为，需要其他证据。

| 验证 | 主要回答的问题 |
| --- | --- |
| 内容审查 | 要求是否有依据、适合长期使用，适用条件与义务是否清楚。 |
| 行为验证 | 实际消费者使用候选规则后，是否产生预期改善，且没有在相近但不适用的场景中过度触发。 |
| 结构验证 | 编号、登记、获取和退役状态是否一致。 |

新增规则和实质语义修改等维护，需要用精确候选文本进行隔离对照。规则退役并由其他规则替代时，则需要验证仍然有效的行为被保留。只读分析和格式检查各有用途，不能单独证明行为效果。

行为验证的结果会影响能否写入。验证失败，说明候选无效或越界，不能通过接受风险继续写入；无法验证则表示缺少有效、可比的行为证据，默认暂停写入。只有在本次维护中明确说明缺失证据、原因和剩余风险，并由你明确接受这些风险后，无法验证的候选才可能继续处理。一般性的“继续”或对修改方案的确认，不等于接受这项风险，也不会把未验证的结果变成验证通过。

## 与规则审查的分工

[rules-review](rules-review.md) 使用当前有效规则检查指定代码；`rule-steward` 处理规则自身是否需要新增、修改或退役。这样，审查中发现的代码问题和规则定义问题可以分别交给对应环节。

规则级别表达约束强度。规则适用时，`MUST` 必须满足，`SHOULD` 默认应满足，偏离时须说明原因和风险。审查者依据规则正文和事实判断是否违反，执行流程决定如何处理审查结论。

只有在明确的初始化或维护请求下，才建立或改变项目规则。需要审视规则对 AI 的授权、判断空间和证据要求时，可以使用 [bounded-agency-review](bounded-agency-review.md)。

整套流程见 [项目总览](overview.md)。
