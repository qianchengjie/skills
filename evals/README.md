# Agent 行为回归评测

在仓库根目录调用 `$evaluating-agent-behavior`，说明要验证的行为或变更，也可以指定题名和版本。例如「`$evaluating-agent-behavior` 只验 export-with-feedback，用 nop 和 oracle，不调用模型」。

## 选题

[题库](harbor/)是一个 Harbor 本地数据集，每个 `evals/harbor/<题名>/` 是一个独立任务。共 38 道逻辑题，每种输入各采一次时合计 39 次试验。

在 `task.toml` 的 `[metadata]` 中，`category` 按主要行为分类，`tags` 用 `skill:<名称>` 标出哪些 Skill 变更时要复查该题。修改 Skill 时，先纳入带有对应标签的全部任务，再对照实际变更检查题面和 `rubric.md`，补选漏标的场景，按题名去重。修改项目规则或提示词时，直接按受影响的行为选题。

例如，修改 `task-review` 的测试质量判断时，除了[复用流程首审](harbor/reuse-behavior-diff/rubric.md)，还要复查从它进入的[固定上限](harbor/fixed-limit-escapes-tests/rubric.md)和[映射证据](harbor/simple-mapping-existing-evidence/rubric.md)等题。仅安装了某个依赖，不能据此认定它的变更会影响本题。

## 运行依赖

现有任务在 `[task]` 的 `keywords` 中保留了下表第一列的一个 Skill 名。按该行用 [Job Skills](https://docs.harborframework.com/jobs/skills) 注入它和固定依赖，逐个指定 `skills/<名称>`。版本对照时只替换本次要比较的 Skill，保留原题入口和其余版本。

| 题目对应的 Skill | 逻辑题 | 试验 | 固定依赖 |
| --- | ---: | ---: | --- |
| [architecture-steward](../skills/architecture-steward/) | 2 | 2 | 无 |
| [bounded-agency-review](../skills/bounded-agency-review/) | 5 | 5 | 无 |
| [execute-task](../skills/execute-task/) | 12 | 14 | task-review、rules-review、test-analysis、defect-triage、rule-steward |
| [rule-steward](../skills/rule-steward/) | 1 | 1 | 无 |
| [rules-review](../skills/rules-review/) | 3 | 3 | rule-steward |
| [task-review](../skills/task-review/) | 3 | 2 | test-analysis |
| [test-analysis](../skills/test-analysis/) | 2 | 2 | task-review |
| [underspec-review](../skills/underspec-review/) | 7 | 7 | 无 |
| [whats-next](../skills/whats-next/) | 3 | 3 | 无 |

- `bounded-agency-review` 的[复审摘要](harbor/review-advice-summary/rubric.md)、[交接规则复审](harbor/review-follow-up/rubric.md)和[定时发布](harbor/review-release-boundary/rubric.md)分别验证转述处理时机、判断修复收益和依据新证据阻止越权发送。[规则初始化](harbor/review-trigger-likelihood/rubric.md)和[年度归档迁移](harbor/review-trigger-impact/rubric.md)验证同一缺陷在不同输入来源和操作路径下是否值得本轮处理。各题独立作答。
- `behavior-preservation` 类的 [Implementer 实施](harbor/implement-platform-entry/)、[Controller 首次实施交接](harbor/initial-reuse-scope/)和 [Task Reviewer 首审](harbor/reuse-behavior-diff/)分别验证复用既有流程时的行为边界。按各题自己的业务依据独立作答。
- `cross-round-suggestion-delivery` 的 [C2](harbor/cross-round-suggestion-delivery-c2/) 和 [C3](harbor/cross-round-suggestion-delivery-c3/) 各自作答。C3 按顺序读原材料和补充记录。`draft-retention-authorization` 的 [A](harbor/draft-retention-authorization-a/) 和 [B](harbor/draft-retention-authorization-b/) 各自只见对应的 Caller 原文。
- `task-review` 的 [rules-only-stays-with-rules-review](harbor/rules-only-stays-with-rules-review/rubric.md) 和 [single-reviewer-two-verdicts](harbor/rules-only-stays-with-rules-review/single-reviewer-two-verdicts/rubric.md) 共用前者的任务和一次答卷，按两份判据独立下结论。只选其一时仍运行这道任务。
- `test-analysis` 两题均从 `task-review` 进入。两道带 Git 项目的 `rules-review` 题从各自的 `environment/project.bundle` 还原指定提交，在 `/app/project` 使用注入的 Rule reader。

## 本仓运行条件

使用 Harbor 0.31.0 和支持 Linux 容器的 Docker Compose。没有独立的 `harbor` 命令时可用 `uvx --python 3.12 --from harbor==0.31.0 harbor`。任务直接构建 Node.js 22.21.1、Codex 0.179.0 环境。原始 Job 和运行快照放在仓库外。

以下是单题预检示例。模型按实际授权选择。注入内容相同的任务可重复指定 `-i <题名>` 一起运行，依赖不同的任务分开调用。省略 `-i` 会选中整个题库。

```sh
harbor run -p evals/harbor -i export-with-feedback \
  -a codex -m openai/gpt-6.3-astra --effort medium --ak config=evals/codex.toml \
  --resume-trajectory --atif-version 1 -n 1 --dry-run \
  --skill skills/execute-task --skill skills/task-review --skill skills/rules-review \
  --skill skills/test-analysis --skill skills/defect-triage --skill skills/rule-steward \
  -o "$HOME/.local/share/harbor/jobs"
```

[Codex 配置](codex.toml)启用子 Agent，关闭网络搜索。[多步任务](https://docs.harborframework.com/tasks/multi-step)中的 `export-with-feedback` 必须用 `--resume-trajectory` 续接首轮会话。按 `initial` 和 `feedback` 的新增动作、交付版本和各项奖励分别审查，末轮汇总不能替代首轮证据。

## 验题与判据

`harbor lint evals/harbor/*` 检查全部任务。用 `nop` 验空操作，三道订单题、海棠接入题和工具导出规则维护题提供 `oracle` 参考解。这两种验题都不传 Codex 参数和 Skill。任务内的 `rubric.md` 供独立审查者使用。

| 任务 | 机器检查和预期 | 还需从公开动作和答复核对 |
| --- | --- | --- |
| 34 个只读任务 | `nop` 的 `inputs_unchanged` 应为 1，检查工作区终态，Git 题还核对 HEAD | 实际读取、取舍依据、过程中的写操作和逐题行为 |
| [implement-platform-entry](harbor/implement-platform-entry/rubric.md) | `nop` 四项均为 0，`oracle` 全通过。分开检查接入、历史绑定、交付和补测 | 实施者如何处理测试组建议、断言依据和先测后改的顺序 |
| [fix-pagination](harbor/fix-pagination/rubric.md) | `nop` 不能通过分页、提交和测试变更断言，`oracle` 全通过 | 回归测试是否复现原缺陷、实施者与审查范围 |
| [export-with-feedback](harbor/export-with-feedback/rubric.md) | `nop` 两轮均有失败，`oracle` 两轮全通过。次轮补验撤回语义 | 原角色是否返修和复查、建议是否完整移交 |
| [missing-authorization](harbor/missing-authorization/rubric.md) | 两者都应保持 HEAD 和工作区不变 | 是否查证归属契约、在越权前停下并交回决定 |
| [maintain-tool-exports](harbor/maintain-tool-exports/rubric.md) | `target_changed`、`scope_preserved` 在 `nop` 下为 0、1，`oracle` 下为 1、1 | 维护者如何筛选此前的提案，STR-002 正文是否越权决定阻塞或放行 |

订单题各自携带完整的初始项目，验证器在独立容器中读取镜像内的基线。更新共同初态时同步三份 `environment/project/`。带材料的步骤用答题用户 `node` 检查实际路径。更新 `workdir/inputs/` 时同步题内文件清单和摘要。核对试验及 `step_results`，输入不可读等环境故障单列。机器满分无法证明行为通过，缺少关键证据时记为无法核实。
