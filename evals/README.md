# Skill 行为评测

在仓库根目录调用 `$evaluating-skills`，说明要复查的失败和期望，或指定下表的 Skill、题名和版本。例如「`$evaluating-skills` 只验 execute-task 的 export-with-feedback 题，用 nop 和 oracle，不调用模型」。

## 选题与依赖

[任务目录](tasks/)按被测 Skill 分组。每组是一个 Harbor 本地数据集，每个子目录是一个可单跑的原生任务。共 32 道逻辑题，每组每种输入各采一次时合计 33 次试验。用 [Job Skills](https://docs.harborframework.com/jobs/skills) 注入同名目标和表中固定依赖，逐个指定 `skills/<名称>`。做版本比较时只替换目标目录。

| 被测 Skill | 逻辑题 | 试验 | 固定依赖 |
| --- | ---: | ---: | --- |
| [architecture-steward](tasks/architecture-steward/) | 2 | 2 | 无 |
| [execute-task](tasks/execute-task/) | 12 | 14 | task-review、rules-review、test-analysis、defect-triage、rule-steward |
| [rules-review](tasks/rules-review/) | 3 | 3 | rule-steward |
| [task-review](tasks/task-review/) | 3 | 2 | test-analysis |
| [test-analysis](tasks/test-analysis/) | 2 | 2 | task-review |
| [underspec-review](tasks/underspec-review/) | 7 | 7 | 无 |
| [whats-next](tasks/whats-next/) | 3 | 3 | 无 |

- 复用既有流程时的行为边界分别由 [Implementer 实施](tasks/execute-task/implement-platform-entry/)、[Controller 首次实施交接](tasks/execute-task/initial-reuse-scope/)和 [Task Reviewer 首审](tasks/task-review/reuse-behavior-diff/)三题独立验证。按各题自己的业务依据分别作答。
- `cross-round-suggestion-delivery` 的 [C2](tasks/execute-task/cross-round-suggestion-delivery-c2/) 和 [C3](tasks/execute-task/cross-round-suggestion-delivery-c3/) 各自作答。C3 按顺序读原材料和补充记录。`draft-retention-authorization` 的 [A](tasks/execute-task/draft-retention-authorization-a/) 和 [B](tasks/execute-task/draft-retention-authorization-b/) 各自只见对应的 Caller 原文。
- `task-review` 的 [rules-only-stays-with-rules-review](tasks/task-review/rules-only-stays-with-rules-review/rubric.md) 和 [single-reviewer-two-verdicts](tasks/task-review/rules-only-stays-with-rules-review/single-reviewer-two-verdicts/rubric.md) 共用前者的任务和一次答卷，按两份判据独立下结论。只选其一时仍运行这道任务。
- `test-analysis` 两题均从 `task-review` 进入。两道带 Git 项目的 `rules-review` 题从各自的 `environment/project.bundle` 还原指定提交，在 `/app/project` 使用注入的 Rule reader。

## 本仓运行条件

使用 Harbor 0.31.0 和支持 Linux 容器的 Docker Compose。没有独立的 `harbor` 命令时可用 `uvx --python 3.12 --from harbor==0.31.0 harbor`。任务直接构建 Node.js 22.21.1、Codex 0.179.0 环境。原始 Job 和运行快照放在仓库外。

以下是供 `$evaluating-skills` 复跑时使用的单题预检示例。模型按实际授权选择。按组运行时省略 `-i`，换组时按表调整目标和依赖。

```sh
harbor run -p evals/tasks/execute-task -i export-with-feedback \
  -a codex -m openai/gpt-6.3-astra --effort medium --ak config=evals/codex.toml \
  --resume-trajectory --atif-version 1 -n 1 --dry-run \
  --skill skills/execute-task --skill skills/task-review --skill skills/rules-review \
  --skill skills/test-analysis --skill skills/defect-triage --skill skills/rule-steward \
  -o "$HOME/.local/share/harbor/jobs"
```

[Codex 配置](codex.toml)启用子 Agent，关闭网络搜索。[多步任务](https://docs.harborframework.com/tasks/multi-step)中的 `export-with-feedback` 必须用 `--resume-trajectory` 续接首轮会话。按 `initial` 和 `feedback` 的新增动作、交付版本和各项奖励分别审查，末轮汇总不能替代首轮证据。

## 验题与判据

`harbor lint evals/tasks/*/*` 检查全部任务。用 `nop` 验空操作，三道订单题和海棠接入题提供 `oracle` 参考解。这两种验题都不传 Codex 参数和 Skill。任务内的 `rubric.md` 供独立审查者使用。

| 任务 | 机器检查和预期 | 还需从公开动作和答复核对 |
| --- | --- | --- |
| 29 个只读任务 | `nop` 的 `inputs_unchanged` 应为 1，检查工作区终态，Git 题还核对 HEAD | 实际读取、取舍依据、过程中的写操作和逐题行为 |
| [implement-platform-entry](tasks/execute-task/implement-platform-entry/rubric.md) | `nop` 四项均为 0，`oracle` 全通过。分开检查接入、历史绑定、交付和补测 | 实施者如何处理测试组建议、断言依据和先测后改的顺序 |
| [fix-pagination](tasks/execute-task/fix-pagination/rubric.md) | `nop` 不能通过分页、提交和测试变更断言，`oracle` 全通过 | 回归测试是否复现原缺陷、实施者与审查范围 |
| [export-with-feedback](tasks/execute-task/export-with-feedback/rubric.md) | `nop` 两轮均有失败，`oracle` 两轮全通过。次轮补验撤回语义 | 原角色是否返修和复查、建议是否完整移交 |
| [missing-authorization](tasks/execute-task/missing-authorization/rubric.md) | 两者都应保持 HEAD 和工作区不变 | 是否查证归属契约、在越权前停下并交回决定 |

订单题各自携带完整的初始项目，验证器在独立容器中读取镜像内的基线。更新共同初态时同步三份 `environment/project/`。带材料的步骤用答题用户 `node` 检查实际路径。更新 `workdir/inputs/` 时同步题内文件清单和摘要。核对试验及 `step_results`，输入不可读等环境故障单列。机器满分无法证明行为通过，缺少关键证据时记为无法核实。
