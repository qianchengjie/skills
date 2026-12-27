# Codex Skills

用于 AI 辅助开发的可复用 Codex skills，涵盖架构设计、任务执行、审查返修、规则维护和跨会话协作。

它们帮助 AI 在明确的任务范围内推进工作，让实现、审查和项目决定各有分工；遇到需要补充需求或改变约定的问题时，把问题交回给你。

## 如何配合使用

这套开发方式组合了三个来源的 skills。

- **需求与任务准备**　使用 [Matt 的 skills](https://github.com/mattpocock/skills)，通过 `grill-with-docs` 或 `wayfinder` 澄清需求，用 `to-spec` 形成需求说明，按需用 `to-tickets` 拆分开发任务。
- **设计与执行**　本仓库的 [`architecture-steward`](docs/architecture-steward.md) 在 Spec 形成后、拆票前推演整体设计，在单个任务编码前结合实际代码复核接入方案。`execute-task` 组织实现、独立审查和返修。
- **实现方法**　采用 [Superpowers](https://github.com/obra/superpowers) 的 `test-driven-development`，先运行失败测试，再完成最小实现，并在测试通过后重构。

目标、范围、验收和设计边界已经明确时，可以直接交给 `execute-task`。

```text
使用 execute-task 完成以下任务：<目标、范围和验收条件>。
实现阶段使用 Superpowers 的 test-driven-development。
```

各阶段的分工、交接与设计理由见 [项目总览](docs/overview.md)。

## 本仓库的 skills

各 skill 也可以按需单独使用。下表链接到面向读者的说明，每篇说明都提供对应 `SKILL.md` 的执行协议入口。

| Skill | 用来做什么 |
| --- | --- |
| [`architecture-steward`](docs/architecture-steward.md) | 拆票前推演整体设计，编码前核对任务接入方案，人工 Review 时逐个讨论实际代码中的关键设计选择。 |
| [`task-steward`](docs/task-steward.md) | 判断已有需求是否需要拆分，复核已有划分的粒度、前置依赖与需求覆盖。 |
| [`test-analysis`](docs/test-analysis.md) | 为人工审查分析关键测试边界，或审查实际测试的保护能力与保留价值。 |
| [`execute-task`](docs/execute-task.md) | 组织一个明确任务的实现、审查和返修。 |
| [`task-review`](docs/task-review.md) | 检查任务实现的需求正确性、设计及测试质量。 |
| [`rules-review`](docs/rules-review.md) | 逐条判断项目有效规则是否适用，并检查代码是否遵守。 |
| [`defect-triage`](docs/defect-triage.md) | 判断可疑现象是否构成缺陷，归纳相关证据、影响与处理建议。 |
| [`underspec-review`](docs/underspec-review.md) | 对比输入与实际产物，找出未被明确规定且实质影响结果的未决取舍，整理成可直接作答的答卷。 |
| [`knowledge-steward`](docs/knowledge-steward.md) | 维护项目长期知识与引用关系，并在需要时整理知识文档的提交候选。 |
| [`rule-steward`](docs/rule-steward.md) | 建立和维护项目规则，提供规则查询。 |
| [`whats-next`](docs/whats-next.md) | 了解下一步有哪些选择、各入口的适用场景和常见工作流。 |
| [`tell-me-first`](docs/tell-me-first.md) | 在动手前简要说明准备做什么，等待你的确认。 |
| [`way-out`](docs/way-out.md) | 当前路线受阻时，重新寻找和比较可行方向。 |
| [`bounded-agency-review`](docs/bounded-agency-review.md) | 检查给 AI 的规则和流程是否职责清楚、边界合理，是否有多余机制。 |

## 安装

安装本仓库提供的 skills：

```bash
npx skills add qianchengjie/skills --global
```

可在 [skills.sh](https://skills.sh/qianchengjie/skills) 查看本仓库 skills。

Matt 和 Superpowers 的 skills 需按各自项目说明另行安装。

## 验证

在本仓库运行：

```bash
./scripts/validate-all.sh
```

该命令检查 skill 格式、调用设置，并运行仓库现有的脚本测试。

本仓库维护题库和订单验收项目。按 [AGENTS.md 中的评测命令](AGENTS.md#运行评测) 在仓库根目录用 `uvx` 直接运行固定版本的私有框架 [skill-evals](https://github.com/qianchengjie/skill-evals)。首次使用评测命令需要 GitHub SSH 读取权限。安装 Skill 和运行 `./scripts/validate-all.sh` 无需私库权限。

[评测说明](evals/README.md) 介绍如何查找题目、预估用量、通过 Harbor 运行回归题、审查行为和[比较版本](evals/README.md#比较版本与追加采样)。日常结果默认忽略，正式评测可[选择两份摘要随 Git 分享](evals/README.md#评测历史与-git)。
