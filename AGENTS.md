# AGENTS.md instructions

## 仓库约定

- 默认使用简体中文回复。
- 当前仓库使用 `skills/<skill-name>/` 管理面向软件开发协作的可复用 Codex skills。
- skill 的 `description` 使用简体中文。
- 不要在 skill 目录内新增 README、安装指南、变更日志等辅助文档；只保留 `SKILL.md` 和执行该 skill 必需的资源。
- 全局安装 skills 时使用 `npx skills@1.5.20 add qianchengjie/skills --global`。
- 不要新增依赖；脚本优先使用系统自带工具或仓库已有运行时。涉及结构化数据、状态机或测试时，优先使用已有解析 / 测试能力，避免脆弱字符串匹配。

## Skill 设计原则

- 充分利用模型已有的理解、推理、规划和执行能力。优先写清目标、判断依据、质量标准、责任归属和授权边界，让 AI 在边界内自主选择实现路径。对执行步骤、工具选择和 Agent 编排的额外限制，应有明确的需求或实际行为证据支持。随着模型能力提升，持续复核已有指导和机制的必要性，以实际交付质量和契约遵守情况判断是否保留。
- AI 在已授权的任务范围内自主执行。任务之间的依赖关系、前置条件满足或流程状态变化，均不自动产生新的执行授权。跨任务推进、批量执行或持续调度须有明确授权，并遵守约定的执行范围和停止条件。
- 默认实现最小必要机制：机制复杂度必须由当前需求证明，而不是由仓库既有复杂度推导。优先用行为或方法变化满足需求，不足时复用现有机制；仍无法可靠承载时，应主动说明缺口并提出最小必要机制。只有需求明确要求或该缺口有当前证据支持时，才新增协议、状态或持久化产物，不要为假设性的未来失败提前设计闭环。
- 拟引入新的流程概念或改变已有概念在流程中的作用时，先查证问题并核对现有概念能否解决。确认存在缺口后，在写入规则、据此实现或交给下游执行前，向用户说明要解决的具体问题、现有概念为何不足，以及采用后会改变谁的哪一步判断或动作，请用户决定是否采用。
- 设计或修改 skill、协议、handoff 或 agent 通信时，应优先提高决策相关信息密度，直接写清会改变下一步动作、责任归属、默认行为、停止条件或 handoff 的关键语义，而不是让 AI 从流程、状态、工件或字段中自行推导；主要供 AI 或人阅读和判断的内容默认使用直接的 Markdown 或自然语言，只有需要由程序确定性解析或强校验时才引入 JSON / schema。
- 修改 skill、规则、提示词或文档时，正文只表达当前有效语义。不得为了记录修改过程，把已否定的方案、删除的内容、反例或修改过程转写成禁令、备注或“常见错误”；只有用户明确确认某项内容需要作为长期规则保留后，才可写入正文。

## Skill 验证

### 运行评测

用户要求评测现有 Skill、比较版本、估算用量、解读结果或保存回归题时，在本仓库根目录直接调用私有框架 [skill-evals](https://github.com/qianchengjie/skill-evals)。准备 Git、[uv](https://docs.astral.sh/uv/getting-started/installation/)（含 `uvx`）和该仓库的 GitHub SSH 读取权限。首次调用由 uv 准备 Python 3.12 和固定版本的框架，无需单独克隆或全局安装。

以“评测一下 execute-task”为例，`execute-task` 是被测对象。在同一终端设置 `SKILL_EVALS_SOURCE`、列题、查历史和预检。以下命令不启动容器或调用模型。

```sh
SKILL_EVALS_SOURCE='git+ssh://git@github.com/qianchengjie/skill-evals.git@24af86abe1e9dc09adaff9b394c42b5f5edda83d'
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals list
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals history execute-task
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --dry-run
```

下列子命令沿用上面的 `uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals` 前缀。环境、选题、审查和入库示例见[评测说明](evals/README.md)。

- 用 `list` 核对覆盖范围，`check [Skill]` 检查套件和资源（需要 Node.js），`duplicates [Skill]` 查看文字相似候选。只关注一项行为时用 `run <题名>`，`run <套件名>` 默认跑整套。
- 用 `history <Skill>` 查批次。已有两批结果时用 `diff <Skill> <旧批次> <新批次>` 离线比较。需新增试验时，用 `compare <目标> --reuse <批次>` 复用兼容基线，或用 `compare <目标> --base <Git 引用>` 跑两版。
- 新增试验前给 `run` 或 `compare` 加 `--dry-run`，核对题目、配置、复用和新增次数及预计用量。仅要求预检或离线分析时到此为止。
- 正式回归统一由 Harbor 运行。首次运行前启动支持 Linux 容器和 Compose 的 Docker，执行 `setup`。使用本机 Codex 登录时执行 `export CODEX_FORCE_AUTH_JSON=1`，也可使用 `OPENAI_API_KEY`。按授权范围去掉 `--dry-run` 执行。需要 Viewer 或重评时加 `--harbor-keep-jobs`。
- 从 `.eval-results/<Skill>/<批次号>/report.md` 查看结果。由未参与交付的审查者对照题面、`rubric.md`、实际变更、轨迹和答复，用 `record` 逐题登记 `pass`、`fail` 或 `cannot_verify`。机器检查与行为结论分别报告，证据不足时说明缺口。
- 用户要求长期复跑时，核对已有覆盖，把 `writing-skills` 已验证的场景和独立判据存入 `evals/tasks/<题名>/`，在 `evals/suites/<Skill>.toml` 登记，再用 `list`、`check` 和单题预检核对。

### 行为验证

- 使用 `writing-skills` 通过 subagent 运行 RED/GREEN 行为测试时，必须使用项目 custom agent `skill_eval`；其余测试协议仍由 `writing-skills` 定义。
- 行为 eval 应通过包含真实取舍或对抗条件的场景，验证模型是否在边界内作出符合目标函数的决策和可观察动作，不把复述全部规则、字段、步骤或说明作为主要通过条件；若 subject 仅靠堆叠内容即可通过，应重写场景与判定标准，而不是继续增加要求。

### 校验与门禁边界

- 设计或修改 skill 的校验 / 门禁脚本时，让 agent 在边界内先做判断，而不是机械套流程规则：在变更说明、review 结论或提交说明中说明目标属于结构格式校验、流程状态门禁、边界检查还是内容审查，记录判断依据，并判断是否适合机器校验。
- 只有检查目标可确定、可复现、无需解释业务内容时，才写进脚本；语义判断、证据强度判断、防伪绑定或“看起来可信”的启发式判断应交给 reviewer / 人工审查。
- 如果用户要求把语义判断、证据强度判断、防伪绑定或“看起来可信”写进脚本，先停止直接实现，说明不可机器校验的原因，并给出可机器校验的替代协议，例如固定 token、结构化字段、明确终态或人工 reviewer 结论引用。
- 机器只检查协议是否闭合，不替人作判断：过程态可以通过普通结构校验，但最终门禁只能接受对应协议定义的明确终态；脚本可以要求结论已被显式记录，不能根据内容、规模、风险或证据强度推断结论是否正确。
- 涉及校验 / 门禁脚本的最终说明至少记录：校验目标类型、机器可判定依据、明确不检查的语义范围、验证命令和结果。

### 变更验证

- 新增或修改 skill 后，运行 `./scripts/validate-all.sh`，并在最终说明中记录验证结果；如无法运行，说明阻塞原因、未覆盖风险和已做的替代检查。
- skill 中的脚本如需测试，测试文件放在仓库级 `tests/<skill-name>/` 下；不要放进 `skills/<skill-name>/`，也不要在 skill 文档里描述仓库级测试路径。
