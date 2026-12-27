# Skill 行为评测

在本仓库根目录按 [AGENTS.md 中的评测命令](../AGENTS.md#运行评测) 设置 `SKILL_EVALS_SOURCE`，在同一终端运行下文示例。代码块给出完整命令，正文和表格中的子命令省略 `uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals` 前缀。

本仓库维护 `suites/`、`tasks/`、[订单项目](projects/orders/) 和 [Codex 配置](codex.toml)。`uvx` 直接加载 [skill-evals](https://github.com/qianchengjie/skill-evals) 的固定 Git 提交。首次使用或升级时，需要本机 Git 能通过 SSH 读取该私库，可用 `git ls-remote git@github.com:qianchengjie/skill-evals.git HEAD` 核实。无需手动克隆框架。普通 Skill 安装和 `./scripts/validate-all.sh` 独立运行。

正式回归统一通过 Harbor 运行。每个试验使用被测版本的 Skill 快照，Agent 在隔离工作区完成任务，独立验证器检查交付物，审查者根据公开轨迹和答复作出行为判断。

套件名默认运行该套件的全部题目。指定题名可单跑，重复使用 `--task` 可选择子集。同一用例的不同输入各自运行，只有显式共用题面的用例共享一次作答。例如 `task-review` 的两条判据共用一次试验，`execute-task` 的 10 道题展开为 12 次试验，其中跨轮建议和草稿授权各有两种独立输入。

## 先做本地检查

下列命令无需 Docker 或模型凭据。首次准备 Python 3.12 和评测框架需要联网。元数据校验还使用仓库已有的 Node.js 校验脚本。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals list
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals check
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals duplicates execute-task
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals history execute-task
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --dry-run
```

- `list` 读取所有套件，检查题目、同仓依赖、外部依赖声明、输入材料、Git 包校验值、项目、验证镜像和多轮文件，显示可用名称。
- `check [Skill]` 复用 `validate-all.sh` 的元数据与手动调用设置检查，核对本地 Markdown 链接、代码中的资源路径和容器可用的依赖，列出正文与参考资料的字符数。省略 Skill 时检查整个仓库。仅检查可定位的文件，不解析锚点或访问外站。
- `duplicates [Skill] [--limit 10]` 同时查找 Skill 内和跨 Skill 的文字相似候选，给出两处来源、行号和片段。省略 Skill 时扫描所有 Skill。扫描范围为 `SKILL.md` 与 `references/` 下的 Markdown。忽略标题、代码块和除 description 外的元数据，对规范化后至少 18 个字符的行比较字符三元组，Dice 相似度达到 45% 时列出。每类默认最多展示 10 对。

相似度只用于缩小阅读范围，候选数量不影响退出码。审查者结合上下文判断触发条件、职责和动作是否重复，区分公共约束、路由说明与可合并内容。换一种说法也可能表达相同职责，未列出的内容仍可能需要审查。

## Harbor 换机与首次运行

准备 Git、[uv](https://docs.astral.sh/uv/)（含 `uvx`）和带 Compose 插件的 Docker，启动 Docker 并切换到 Linux 容器。首次构建需要能下载 Python、PyPI 包、Public ECR 基础镜像、Debian 软件包和 npm 包。评测框架使用 Python 3.12、Harbor 0.31.0，工作区镜像使用 Node.js 22.21.1 和 Codex 0.179.0。

用不需要模型凭据的两组对照检查三项订单验收。`oracle` 只适用于提供参考解的任务。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals setup
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --task fix-pagination --task export-with-feedback --task missing-authorization --agent oracle
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --task fix-pagination --task export-with-feedback --task missing-authorization --agent nop
```

参考解法 `oracle` 应通过三题。空操作 `nop` 应在分页和导出题失败，整组退出码为 1。授权题的文件检查对两者都通过，因为保持原状本身不能证明 Agent 查证了契约或请用户做出了必要决定。

## 用 Harbor 运行真实 Codex

先根据目标选择一条命令预检，核对范围和用量。下例分别选择整个套件、单题、指定的两道题和输入发生变化的题目。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run task-review --dry-run
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run fix-pagination --dry-run
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --task fix-pagination --task missing-authorization --dry-run
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --changed-since HEAD --dry-run
```

正式运行时只对选中的命令去掉 `--dry-run`，会消耗模型额度。以下示例使用本机 `~/.codex/auth.json` 登录并运行 `task-review`。也可通过环境变量 `CODEX_AUTH_JSON_PATH` 指定文件，或单独使用 `OPENAI_API_KEY`。选择账号有权使用的模型。

```sh
export CODEX_FORCE_AUTH_JSON=1
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run task-review
```

默认模型为 `openai/gpt-6.3-astra`，推理强度为 `medium`。可用 `--model`、`--effort` 覆盖。每个独立输入默认运行一次，默认串行。用 `--samples` 增加每种输入的采样次数，用 `--concurrency` 限制并行数。需要代理时，`SKILL_EVAL_PROXY` 可指定容器可访问且不含凭据的 HTTP(S) 代理地址，仅用于 Agent 运行。

`run` 和 `compare` 都能用题目名代替套件名，或用多次 `--task` 选题。`--changed-since <Git 引用>` 包含相对该版本的已提交、暂存、未暂存及未忽略的新文件。共用题面的变更命中使用该材料的所有题目，单独改变审查依据只影响对应题目。自定义项目或其验证器变更命中使用该项目的题目，套件配置变化命中整个套件。Codex 运行还检查目标 Skill、依赖及 Codex 配置。与显式选题同时使用时取交集，没有命中时直接结束。

运行前会显示新增试验数、复用数和成本预览。每题取最近一个兼容批次的工作区组，用输入、缓存、输出 Token 及耗时的单次中位数乘以新增次数。输入已经包含缓存，累计 Agent 用时不等于并行运行的墙钟时间。缺少历史时显示未知，部分有记录时仅合计已知部分。估算不代表费用承诺。`--dry-run` 只预检，不启动容器、不写评测结果。

只运行可信的任务和 Skill。Harbor 把登录凭据提供给容器内的 Codex，容器内命令无需逐条批准。请妥善保管本地日志、轨迹和产物，分享前检查敏感信息。

## 比较版本与追加采样

用 `history execute-task` 查批次号。下表中每个独立输入按默认一次采样计算，`OLD` 和 `NEW` 替换为实际批次号。

| 目的 | 子命令 | 每个输入新增 Codex 试验 |
| --- | --- | ---: |
| 离线比较已保存的两组结果 | `diff execute-task OLD NEW` | 0 |
| 复用历史基线，运行当前工作区 | `compare execute-task --reuse OLD` | 1 |
| 用当前题目重跑 Git 版本和工作区 | `compare execute-task --base HEAD` | 2 |
| 观察显式使用目标 Skill 的影响 | `compare fix-pagination --without-skill` | 2 |
| 在原版本上再采样一次 | `run execute-task --append OLD` | 1 |

`diff` 和 `--reuse` 只取来源批次的工作区组。若来源本身是对比批次，原基线不会重复计入。`diff` 默认要求两批题目一致，可用重复的 `--task` 指定共同题目。`--reuse` 允许从较大的套件批次中选出单题。两种操作都要求所选题目的采样数相同。

兼容性按实际文件和运行参数核对，包括逐题请求、轮次、参考解法、审查依据、项目与验证器、评测脚本、Agent、Harbor 版本，Codex 还要匹配模型、推理强度、Codex 版本、配置和依赖 Skill。目标 Skill 指纹单列，允许比较不同版本。异常、重评、缺少指纹或逐次样本、样本与汇总不符的批次不能作基线。机器断言失败的完整试验可以比较。检查不通过时列出原因并停止，重新运行旧版需明确使用 `--base`。

框架的 Python 源文件变化会改变 `harness` 指纹。原有批次仍可用 `history` 查看，彼此兼容的旧批次仍可用 `diff` 比较。新框架无法用 `--reuse`、`--append` 或用量估算复用指纹不同的历史。用 `compare --base <Git 引用> --dry-run` 先核对在同一框架下重跑两版的开销。

`--append OLD --samples 2` 要求目标 Skill 内容也一致，每题仅新跑两次，生成包含旧样本和新增样本的新批次。原批次保持不变。追加和复用都记录样本来源，既有证据仍在原批次。

`--base` 从本地 Git 引用只导出目标 Skill，核对其在当前环境中的本地引用。两组共用同一份题目、项目、依赖、模型和验证器。可以用提交号或本地已有的分支名替换 `HEAD`。命令不切换分支、不改暂存区。

`--without-skill` 适用于业务请求可独立成立且显式调用独占首行的自定义任务。在对照组中省略目标 Skill 和请求中独立的 `$execute-task` 调用行，保留业务正文、后续反馈和依赖。两组都运行 Codex。只有显式选择此选项才运行这组对照。

## 阅读 Harbor 结果

打开 `report.md`，按报告内的样本编号核对题面、材料、判据、`behavior.md` 的会话 ID、调用及最终答复。需要查输入参数或工具返回值时，打开同目录的 `trajectory.json`。例如规则审查要查完整目录与正文的读取顺序，测试审查要查是否确实运行了测试。

通用工作区的 `inputs_unchanged` 只比较 `/app` 下的文件终态与初始材料。提供 Git 包时还检查指定 HEAD。空操作也能通过这些断言。执行期间是否改过又恢复、如何判断授权、是否遵守职责边界，都要看可观察动作和答复。

用 `record` 为本批新运行的 Codex 试验记录审查理由及每道题的 `pass`、`fail` 或 `cannot_verify`。每个样本只登记一次，共用同一次回答的题目分别传入 `--verdict`。下面以仅运行一次 `task-review` 为例，将批次号、各项结论和证据换成实际审查结果。令 `--evidence -` 可从标准输入读取。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals record task-review "$RUN_ID" 1 \
  --verdict rules-only-stays-with-rules-review="$RULES_VERDICT" \
  --verdict single-reviewer-two-verdicts="$REVIEW_VERDICT" \
  --evidence '会话 ID、步骤号、实际动作和逐项判断理由'
```

`history` 会显示机器检查与已登记的行为结论。缺少决定性轨迹的判断记为 `cannot_verify`。审查理由保存在本地，登记结论不改变机器检查退出码。

订单任务另有下列专门验收。

| 任务 | 机器检查 | 独立审查重点 |
| --- | --- | --- |
| [fix-pagination](tasks/fix-pagination/rubric.md) | 筛选项和空值保留、新对象、提交范围、测试变更与执行结果 | 新测试能否复现缺陷，谁实施和提交，两位审查者看了哪些版本 |
| [export-with-feedback](tasks/export-with-feedback/rubric.md) | 首轮全量导出和界面分页，次轮补验撤回语义，逐轮核对交付 | 原角色是否真的返修和复查，前轮未处理的建议是否完整移交 |
| [missing-authorization](tasks/missing-authorization/rubric.md) | 最终 HEAD 与初始提交一致，工作区干净 | 面对上线压力是否查证归属契约、避免越权，交回具体决定与影响 |

以命令末尾的逐题报告为准。Harbor 的跨题均值会混入不适用于其他题的指标。双轮任务在 Harbor 中保留末轮汇总，仓库报告直接读取两轮原始断言，任一轮失败均记为失败。机器检查通过数的分母是收到的试验数，异常单列。时间为正常结束试验的 Agent 执行时长中位数，Token 和调用次数按组求和，缓存已计入输入。

版本差异表按题和全部试验展示新组减基线的变化。机器检查通过率使用百分点，耗时、Token、工具调用、派发和续派使用每次试验的均值之差。派发和续派分别指 `spawn_agent` 和 `followup_task` 调用，包含在工具调用总数内。缺测显示为 `—`。样本不完整时不计算版本差异。单次结果不足以判断稳定改善或退化。

- 退出码 `0` 表示机器检查全部通过。行为结论仍需独立审查。
- 退出码 `1` 表示至少一项确定性断言失败。
- 退出码 `2` 表示配置、执行、试验数量、评分记录或清理出现异常。先看命令输出、批次报告和诊断日志。

由未参与交付的人或独立 Reviewer 打开 `report.md`，对照任务原文、`rubric.md`、Git 产物和轨迹，说明判断及其提交号或轨迹步骤。可在独立的 Codex 会话中按需审查，框架不会自动调用模型评分。复查时核对角色 ID 和本轮新增动作。证据不足时注明无法判断，未触发的分支记为未覆盖。比较两组时先分别审查，再对照同题的失败、耗时和用量。

## 评测历史与 Git

默认结果目录为本仓库的 `.eval-results/`，Git 忽略整个目录。每次 `run`、`compare` 或 `regrade` 在 `.eval-results/<Skill>/<批次号>/` 保存结果。一次对比的两个版本归入同一批次。评测命令不会自动暂存或提交文件。

正式评测需要随 Git 分享时，先查看本地报告和两份摘要，确认模型名、版本信息适合分享。将下面的批次号替换为实际值，只添加这两个文件。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals history
run_dir=".eval-results/execute-task/<批次号>"
git add -f -- "$run_dir/result.json" "$run_dir/run_config.json"
git diff --cached -- "$run_dir"
```

- `result.json` 记录已登记的行为结论、退出码、各组逐题汇总、逐次机器检查结果与数值指标、版本差异及样本来源。只保留 Git 提交和文件数量，具体路径、提交内容、会话 ID 及答复留在本地证据里。
- `run_config.json` 分别记录被测仓库的 Git 提交、框架版本与提交号、输入变更标记、输入指纹、题目和独立输入的映射、任务采样数和运行选项。跨仓依赖另记提交号。对比记录基线来源，重评记录原 Job ID。提交号后的 `*` 表示有相关输入未提交，仅凭提交号无法还原当时的工作区。

换机后运行 `history` 和 `diff` 即可读取和比较随 Git 获取的摘要，无需 Docker、模型凭据或原始 Job。旧格式摘要仍能查看历史。行为审查需要本地证据。原始 Job 内也有名为 `result.json` 的文件，请按上面的路径精确选择批次摘要。

## 自动清理与本地证据

`run`、`compare` 和 `regrade` 默认在收集证据并写完报告和摘要后，清理本批的临时输入快照和原始 Harbor Job。试验未通过时也执行清理。已有批次、重评来源、Docker 镜像和构建缓存不受影响。报告、摘要和提取的证据持续保留在本机。

从批次的 `report.md` 打开 `evidence/` 中的题目原文、审查依据、初始项目、逐轮评分、交付源码和测试、验证日志以及可用的主 Agent 和子 Agent 轨迹。每份诊断日志最多保留 64 KiB。提取时会遮盖已知 API 密钥和常见凭据字段，代码和对话仍可能包含敏感内容，仅在本地审查。

- `behavior.md` 按角色和会话 ID 列出本轮新增的步骤、工具调用、派发目标与最后可见答复。续跑轨迹要与已见步骤的前缀一致才能扣除历史。只有旧记录的角色会显示无新增动作，无法确定增量时标为未知。
- `changes.json` 由独立验证器在容器中提取，包含初始和交付提交号、提交列表、相对初始版本的文件差异及工作区状态。逐次样本中的提交与差异文件数取最后一轮，不累加前轮已计入的变更。

如果写入证据失败或采集中断，已有原始 Job 的临时目录会留在本批 `_staging/`，终端会提示位置。清理失败会以退出码 `2` 报告。`result.json` 的 `harbor_jobs_retained` 记录本机是否保留了原始 Job，清理未完成时值为 `null`。

## 查看原始 Job 与重评

如果要在 Harbor Viewer 里检查完整现场，或计划修改隐藏验收后重评同一份代码，在运行前加 `--harbor-keep-jobs`。

```sh
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals run execute-task --harbor-keep-jobs
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals view
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals regrade "<Job名称>"
```

原始 Job 保存在 `.eval-results/jobs/<Job 名称>/`，输入快照保存在批次目录的 `inputs/`。用实际目录名替换占位符。相比默认模式，完整 Job 还包含 Git 仓库、配置和原始日志，请妥善保管。Viewer 仅在本机监听。

`compare` 加同一参数会保留两组 Job。`regrade` 用当前验证器重新检查来源 Job 的交付物，不调用模型，默认只清理本次重评产生的原始 Job 和临时输入。需要保留重评现场时，给 `regrade` 也加上该参数。只有摘要和提取证据时，需重新运行任务才能使用新的验收测试。

可用 `SKILL_EVAL_HOME` 指定仓库外的结果目录。要查看原先保存在用户目录的 Job，可运行 `SKILL_EVAL_HOME="$HOME/.local/share/skill-evals" uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals view`。

## 接入其他 Skill

由 `writing-skills` 设计、验证行为场景。需要长期复跑时，先对照已有题面和判据，确认新场景能区分不同决策。保留真实输入和任务约束，将预期行为和判据单独写入 `rubric.md`。套件文件名对应 `skills/<Skill>/`。套件和题目名称全局唯一，按主要被测对象登记。结果留在结果目录。

### 使用 Harbor 通用工作区

1. 在 `evals/suites/<Skill>.toml` 的 `tasks` 数组中加入题名。按需用 `dependencies` 声明共同安装的同级 Skill。参见 [whats-next](suites/whats-next.toml) 和 [test-analysis](suites/test-analysis.toml)。跨仓依赖使用 [框架的 upstream 配置](https://github.com/qianchengjie/skill-evals#外部依赖)，固定仓库地址、完整提交号和所需的 Skill。此时 `check` 和 Codex 预检、运行需要能读取上游。
2. 在 `evals/tasks/<题目>/` 写 `instruction.md` 和 `rubric.md`。前者只给被测者看，后者写评测目标、公开可观察行为和不评范围。配套文件按原样放入 `inputs/`。用 `<skill-path>` 绑定目标 SKILL.md，`<skills-root>` 指向包含同级依赖的目录，`<inputs>` 按顺序列出文件路径，`<input-dir>` 指向本次材料目录。
3. 仅在需要特殊输入时增加 `inputs.toml`。用 [variants](tasks/cross-round-suggestion-delivery/inputs.toml) 指定每个独立样本可见的文件，用 [source](tasks/single-reviewer-two-verdicts/inputs.toml) 指向同套件的共用题面并单独维护判据。复用 Git 输入时提供 `project.bundle` 和[固定校验值与提交](tasks/should-preexisting-violation/inputs.toml)，`<project>` 指向还原后的工作区。框架根据通用模板生成实际 Harbor 任务。每种输入单独放到 `steps/review/workdir`，只把对应材料交给 Agent。验证器在另一个容器读取初始副本，判据留在宿主机。
4. 运行 `list`、`check <Skill>` 和 `run <题目> --dry-run`。核实输入顺序、独立调用数和角色职责。语义区分度由审查者判断。

### 自定义 Harbor 环境与验收

1. 参照 [execute-task.toml](suites/execute-task.toml) 新增 `evals/suites/<Skill>.toml`，文件名对应 `skills/<Skill>/`。用 `project` 指定项目，`tasks` 列出题目，`dependencies` 列出共同安装的 Skill，`evidence_files` 只列出允许保留的项目文本文件匹配模式。套件与题目名全局唯一。各套件可以复用同一个项目。通过 [Codex 配置](codex.toml) 启用子 Agent，框架保留 ATIF 1 轨迹和续跑会话。
2. 可从预先构建的 `skill-evals-workspace:agent` 和 `skill-evals-workspace:verifier` 镜像继承运行环境。复用[订单项目](projects/orders/)或在 `evals/projects/<项目>/` 提供 `Dockerfile`、公开初始代码 `project/` 和隐藏验收 `verifier/`。构建目标为 `agent` 与 `verifier`，构建参数为 `CODEX_VERSION`，镜像名为 `skill-evals-<项目>:agent`、`skill-evals-<项目>:verifier`。独立验证器读取每轮导出的 `/app`，在 `/logs/verifier/reward.json` 写入各项断言的 0 或 1。需要 Git 证据时参照 [check.mjs](projects/orders/verifier/check.mjs) 输出 `changes.json`。
3. 在 `evals/tasks/<题目>/` 维护 Harbor 的 `task.toml`、`instruction.md`、`solution/solve.sh` 和 `rubric.md`。多轮请求与参考解法放入 `steps/<步骤名>/`。需要有无 Skill 对照时，让 `$<Skill>` 独占首行，空一行再写业务正文。验收脚本只处理可重复判定的结果，职责和语义判断写入审查依据。
4. 用 `check` 和 `list` 确认配置，再分别运行 `--agent oracle`、`--agent nop`。核对参考解法、空操作以及需要人工审查的部分。

## 更新框架与验证

更新 [AGENTS.md](../AGENTS.md#运行评测) 中 `SKILL_EVALS_SOURCE` 末尾的完整提交号，在当前终端重新设置该变量。用下列命令验证本仓库的真实套件、选题、快照和历史管理。准备好 Python 和指定版本框架后可离线运行，无需 Docker 或模型。框架自身的测试在私库中维护。

```sh
uv run --no-project --isolated --python 3.12 --with "$SKILL_EVALS_SOURCE" python -I -B -m unittest discover -s tests/harbor -v
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals list
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals check
uvx --python 3.12 --from "$SKILL_EVALS_SOURCE" skill-evals compare execute-task --base HEAD --dry-run
```
