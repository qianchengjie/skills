---
name: whats-next
description: 当用户不确定开发工作流中下一步有哪些可用选择、该使用哪个 skill，或想了解各入口的适用场景和常见工作流时使用。
---

# 下一步做什么

## 导航方式

根据用户当前意图和已有会话上下文推荐入口。同一份材料可以用于不同目的时，按用户希望得到的结果区分入口。

- 入口明确时，直接推荐并简述理由。有多个合理方向时，说明少量相关选择及其适用条件。
- 任务准备情况不明时，说明何时需要补充或复核已有工作，何时可以直接执行。
- 用户询问整体流程时，结合工作需要解释相关入口和切换条件。

按需查阅对应 skill 的当前说明以确认职责。具体材料的评审和执行准备检查由对应 skill 承担。

## 入口地图

| 用户希望得到的结果 | 推荐入口 |
| --- | --- |
| 在当前讨论中澄清需求或方案，记录领域语言与决定 | `grill-with-docs` |
| 跨会话推进复杂探索，用决定票据逐项解决未决问题 | `wayfinder` |
| 将讨论和决定整理为 Spec | `to-spec` |
| Spec 形成后、拆票前推演整体职责与复用边界，或编码前结合前置交付复核任务接入方案 | `architecture-steward` |
| 判断是否需要拆分，或复核已有任务的粒度、前置依赖与需求覆盖 | `task-steward` |
| 根据 Spec、计划或已有讨论生成或调整分批交付的开发票，明确前置依赖 | `to-tickets` |
| 任务生成后独立分析关键测试边界供人工审查，或实现后单独审查测试的保护能力与保留价值 | `test-analysis` |
| 单个任务的目标、范围与验收已明确，需要组织实现、审查和返修 | `execute-task` |
| 人工 Review 时沿实际调用逐点讨论模块分工、状态归属或复用边界的取舍 | `architecture-steward` |
| 对照任务要求独立审查需求正确性、实现设计及相关测试质量 | `task-review` |
| 检查指定范围内的代码是否遵守项目规则 | `rules-review` |
| 判断工单、评审意见或验收异常中的问题是否成立、影响谁及如何处理 | `defect-triage` |
| 对比有效输入与 AI 实际产物，将未明确、实质影响结果且不易察觉的取舍整理成用户可直接作答的答卷 | `underspec-review` |
| 更新项目知识与引用、提炼长期知识或判断知识文档的提交范围 | `knowledge-steward` |
| 建立、查询或维护项目规则 | `rule-steward` |

## 常见 flow

- **需求准备**　需要澄清时用 `grill-with-docs`，探索需要跨会话推进时用 `wayfinder`。需要形成 Spec 时用 `to-spec`。Spec 形成后、拆票前可用 `architecture-steward` 推演整体设计。判断是否拆分或复核已有划分时用 `task-steward`，生成或调整开发票时用 `to-tickets`。
- **任务执行**　编码前需复核接入方案时用 `architecture-steward`，无需拆分时可一次完成整体设计和任务接入推演。单个任务的目标、范围、验收和设计边界已明确时，可直接用 `execute-task`。交接时指定 Superpowers 的 `test-driven-development` 作为实现方法。
- **实现审查**　`task-review` 会用 `test-analysis` 审查任务关联的测试。只审查测试时可直接用 `test-analysis`，逐点讨论架构取舍时用 `architecture-steward`。
- **问题研判**　在 `execute-task` 中，Reviewer 再次提出此前已裁决为不修改或非阻塞的问题时，直接交 Arbitrator 裁决。其余阻塞 findings 由原 Implementer 用 `defect-triage` 逐项研判。人工 Review 意见、工单或验收异常可直接用 `defect-triage`。
- **知识维护**　探索、开发中或完成后均可按需使用 `knowledge-steward`。现有材料满足需要时，继续已安排的工作或结束本轮。

## 职责边界

本 skill 提供导航建议，不修改项目 artifact，也不自动调用推荐的 skill。具体工作由用户或调用方安排，并遵循对应 skill 的执行约定。
