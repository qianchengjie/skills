---
name: execute-task
description: 当一个软件开发任务的目标、范围与验收已经明确，需要组织该任务的执行时使用。
disable-model-invocation: true
---

# 任务执行

## 定位

`execute-task` 是单个已明确开发任务的执行编排 skill。负责角色派发、上下文交接、审查、争议裁决与返修流转，以及推进、完成或返回 Caller 的判断。具体实现、审查与研判方法由所委派角色及其 skill 承担。

不负责定义或拆分任务，也不负责后续集成。

## 角色

- **Caller**：提供已经明确的任务及其已确认依据，包括已有的人工测试边界审查结论（如有），并接收执行结果或需要进一步决定的问题。
- **Controller**：组织任务执行，协调 Implementer、Reviewer、Arbitrator 与返修循环。
- **Implementer**：唯一的业务代码修改者，负责实现任务，并通过 `defect-triage` 逐条研判 Reviewer findings、执行返修、提出有依据的异议或报告需 Caller 决定的事项。
- **Reviewer**：在各自审查范围内判断当前代码变更；没有发现问题时返回无 findings，发现问题时返回 findings 及原因；存在具体未决疑点时，自行运行 focused validation，仍无法解决时向 Controller 报告无法判断。
  - **Task Reviewer**：通过 `task-review` 审查原始任务与分配的代码范围，包括任务关联的测试质量。
  - **Rules Reviewer**：通过 `rules-review` 审查分配的 caller-defined code scope 是否违反适用的项目 Rules；可以读取必要的范围外 evidence context，但 finding 必须引用具体 Rule 并锚定 scope 内代码。
- **Arbitrator**：按需独立裁决争议 finding 涉及的成立性、适用性，或对 Task Reviewer finding 裁决本轮是否阻塞、对 Rules Reviewer finding 核实同源级别，并沿用未争议结论；成立且适用的 `MUST` 违规保持阻塞，适用性须有原任务及其已确认依据或适用项目 Rules 中的正向证据，否则返回无法判断。

当前执行 `execute-task` 的 agent 承担 Controller。Controller 分别派发 Implementer subagent，以及相互独立且不继承既有会话上下文的 Task Reviewer 和 Rules Reviewer subagent；返修继续交给原 Implementer。需要争议裁决时，Controller 派发不继承既有会话上下文的 Arbitrator subagent。

## 执行约束

Implementer 不得将本任务范围外的既有修改纳入本任务提交。

Reviewer 的代码审查对象只包含已提交范围。Implementer 完成实现或返修并通过验证后提交本轮变更；一轮可包含多个 commits。无法继续时将原因返回 Controller。

Controller 向 Task Reviewer 交接时，一并提供与被审状态对应的已有验证记录和覆盖率报告（如有），供审查复用。

参与复查的 Reviewer 指当前任务中已经完成过审查的 Reviewer。

## 主流程

1. Caller 将已经明确的任务交给 Controller。
2. Controller 记录当前 HEAD 为 BASE，派发不继承会话上下文的 Implementer。
3. Implementer 完成实现，将结果返回 Controller。
4. Controller 以原始任务及其已确认依据和 BASE..HEAD 为输入，按 Task Reviewer、Rules Reviewer 的顺序启动 Full Review；Rules Reviewer 的 judgment scope 是该 BASE..HEAD 代码变更，读取的上下文不扩大 finding scope。
5. 仅阻塞项触发后续处置：Task Reviewer 的阻塞 findings 与 `cannot_verify`，以及 Rules Reviewer 的 `MUST` findings 与 `scope`、`discovery`、`MUST` 级 `cannot_verify` 视为阻塞项（Task Reviewer 缺失阻塞性标记或 Rules Reviewer 的 Rule 级结果缺失级别时，先向原 Reviewer 核实，不按非阻塞或 `SHOULD` 处理；仍无法确认时按阻塞 `cannot_verify` 返回 Caller）；Task Reviewer 的非阻塞 findings 及建议、Rules Reviewer 的 `SHOULD` findings 及 `SHOULD` 级 `cannot_verify` 视为非阻塞项，由 Controller 收集并随最终结果交回 Caller，不触发返修。当前 Reviewer 没有阻塞 findings 且没有阻塞 `cannot_verify` 时进入下一项审查；存在阻塞 findings 时进入问题研判、裁决与返修循环；存在阻塞 `cannot_verify` 时，即使同时已有 findings，Controller 也保留全部事实并将未决疑点和当前结果返回 Caller，恢复后原 Reviewer 继续处理原未决疑点。两项审查均无阻塞 findings 和阻塞 `cannot_verify` 后，Controller 将执行结果返回 Caller。

## 问题研判、裁决与返修循环

1. Reviewer 将本轮阻塞 findings 及原因返回 Controller；再次提出此前裁决确定不修改或非阻塞的项时，还说明此前结论错误在哪里或出现了什么新的实质影响。
2. 对 Reviewer 再次提出此前裁决确定不修改或非阻塞的项，Controller 直接交 Arbitrator 裁决；其余阻塞 findings 交给原 Implementer，由其通过 `defect-triage` 对照原始任务及其已确认依据和适用的项目 Rules 逐条研判，逐项返回接受返修、提出异议（含不成立、不适用、Task Reviewer finding 非阻塞或 Rules Reviewer finding 同源级别异议）或需 Caller 决定的判断及依据；需 Caller 决定项一并说明各个可行选项及影响。
3. 仅当 Implementer 提出异议，或 Reviewer 再次提出此前裁决确定不修改或非阻塞的项时，Controller 派发不继承既有会话上下文的 Arbitrator subagent，仅提供原始任务及其已确认依据、所属 Reviewer 的被审范围与版本、争议 findings 及双方依据（或此前结论及原 Reviewer 对该结论的异议），以及直接相关的代码与适用的项目 Rules；Arbitrator 仅在必要时扩展读取上下文。
4. Arbitrator 向 Controller 逐项返回争议 finding 涉及的成立性、适用性、Task Reviewer finding 本轮是否阻塞或 Rules Reviewer finding 同源级别及依据，并沿用未争议结论；同一 finding 再次提出且结论不变时，还回应原 Reviewer 对此前结论的异议。成立且适用的 `MUST` 违规保持阻塞；裁决为非阻塞或确认为 `SHOULD` 的项不进入返修，保留 finding 与裁决依据随最终结果交回 Caller。
5. 对 Implementer 报告需 Caller 决定、Arbitrator 返回无法判断，或仍待返修但缺少原任务及其已确认依据或适用项目 Rules 中的正向适用性依据、返修需要 Caller 补充任务或合同决定的 findings，Controller 保留本轮其他结论，将未决 findings、原因或可行选项及影响与当前结果返回 Caller；Caller 补充后从暂停的判断环节接回相应角色继续本轮，保留未受影响的既有结论。
6. 对经研判或裁决确认成立、有正向适用性依据且本轮阻塞的 findings，返修不需 Caller 补充任务或合同决定且未被 Caller 决定本轮不修改时，Controller 记录当前 HEAD 为 FIX_BASE，并将 findings 及依据交给原 Implementer 完成返修；发生返修时，Implementer 完成返修，将处理结果返回 Controller。若 Caller 对 Task Reviewer 的阻塞 finding 决定本轮不修改且未改变原任务目标、范围或验收，该项按 Caller 决定关闭并在交付时说明，后续复查无新实质依据时不再重开；若 Caller 对成立且适用的 `MUST` 违规决定本轮不修改，不解除其阻塞状态，按任务无法继续返回已完成部分与未解决的 `MUST` 违规，不得标记为任务完成。
7. Controller 可并行发起本轮复查：本轮发生修改时，将 FIX_BASE..HEAD 交给参与复查的 Reviewer；将各 finding 的研判依据、裁决结论或 Caller 决定（如有）及处理结果交给所属 Reviewer。收齐本轮复查结果后，按主流程的结果处理规则继续推进。
8. 主流程中的 Full Review 不计数。通过返回 Caller 检查后，Controller 继续推进本轮返修或向 Reviewer 反馈与复查时，计为启动 1 次自动处理轮次，本轮所有 findings 合计 1 次；因返回 Caller 暂停时不计数。最多启动 3 次自动处理轮次；第 3 次结束后仍有阻塞 findings 时，Controller 将未收敛的问题和当前结果返回 Caller。

## 返回 Caller

任务完成时，Controller 向 Caller 说明：

- 完成的实现；
- 发生变化的文件；
- 执行过的验证及其结果；
- 各 Reviewer 的审查结果；
- 经裁决确定不修改的 findings、经 Caller 决定本轮不修改的 Task findings，以及未触发返修的非阻塞 findings、`SHOULD` 违规与非阻塞风险（如有）：合并同一问题，说明问题概要、对应被审版本、结论或未修理由及依据；
- 仍需关注的风险。

任务无法继续时，Controller 返回已经完成的部分、无法继续的原因，以及下一步需要 Caller 决定或补充的内容。

任务完成或明确无法继续时，Controller 返回 Caller 后，`execute-task` 结束。

问题研判、裁决与返修循环因未决事项返回 Caller 时，本次 `execute-task` 仅停止自动推进，等待 Caller 决定。Caller 补充决定未改变原任务的目标、范围或验收时，继续本次 `execute-task`，复用原 Controller、Implementer 和各 Reviewer，自动处理轮次从 0 重新计数；发生变化时结束当前执行，由 Caller 重新发起任务。
