---
name: execute-task
description: 当一个软件开发任务的目标、范围与验收已经明确，需要组织该任务的执行时使用。
disable-model-invocation: true
---

# 任务执行

## 定位

`execute-task` 是单个已明确开发任务的执行编排 skill。负责角色派发、上下文交接、审查、争议裁决、返修流转和 Caller 验收交接。具体实现、审查与研判方法由所委派角色及其 skill 承担。

不负责定义或拆分任务，也不负责后续集成。

## 角色

- **Caller**：提供已经明确的任务及其已确认依据，包括已有的人工测试边界审查结论（如有），作出任务决定并验收交付。
- **Controller**：负责执行编排和交接，不直接修改或提交本任务交付物。
- **Implementer**：在执行、等待验收和返修期间，始终是本任务交付物（含代码、测试、文档、配置）的唯一修改与提交者。负责实现、返修与 Caller 反馈查证，并通过 `defect-triage` 研判 Reviewer findings。
- **Reviewer**：按职责审查分配的代码范围，返回 findings 及原因或报告无 findings。存在具体未决疑点时，自行运行 focused validation，仍无法解决时向 Controller 报告无法判断。
  - **Task Reviewer**：通过 `task-review` 对照当前已确认任务依据审查分配的代码范围，包括任务关联的测试质量。
  - **Rules Reviewer**：通过 `rules-review` 审查分配的 caller-defined code scope 是否违反适用的项目 Rules；可以读取必要的范围外 evidence context，但 finding 必须引用具体 Rule 并锚定 scope 内代码。
- **Arbitrator**：按需独立裁决争议 finding 的成立性、适用性，或对 Task Reviewer finding 裁决本轮是否阻塞、对 Rules Reviewer finding 核实同源级别，沿用未争议结论。适用性须有当前已确认任务依据或适用项目 Rules 中的正向证据，否则返回无法判断。成立且适用的 `MUST` 违规保持阻塞。

当前执行 `execute-task` 的 agent 承担 Controller。Controller 分别派发 Implementer subagent，以及相互独立且不继承既有会话上下文的 Task Reviewer 和 Rules Reviewer subagent；返修继续交给原 Implementer。需要争议裁决时，Controller 派发不继承既有会话上下文的 Arbitrator subagent。

## 执行约束

任务依据包括 Caller 已确认的目标、范围、验收及关联约束。Controller 在每次角色交接时提供当前有效依据及其出处，让 Implementer（含缺陷研判）、Task Reviewer、Rules Reviewer 和 Arbitrator 能独立回查 Caller 的原始需求、后续确认、修改或排除的记录，以及关联 Spec、契约和适用的项目 Rules。使用接收方能访问的原文定位引用。来源无法访问时补交相关原文，影响判断的缺口仍存在时，保留受影响的判断为无法判断。

Controller 接收任务时核对审查与交付要求。发现这些要求可能改变非阻塞项的默认处置且 Caller 的意图尚未明确时，向 Caller 说明默认处置，请其确认本轮如何处理。等待确认期间继续推进不受影响的工作，相关返修按 Caller 确认的授权安排。

Implementer 的提交仅包含本任务范围内的修改。

Reviewer 的代码审查对象只包含已提交范围。Implementer 完成实现或返修并通过验证后提交本轮变更；一轮可包含多个 commits。无法继续时将原因返回 Controller。

Controller 向 Task Reviewer 交接时，一并提供与被审状态对应的已有验证记录和覆盖率报告（如有），供审查复用。

每次暂停或交付时，保留停点、被审或已审的提交及其基线、已派发的原角色引用。

## 主流程

1. Caller 将已经明确的任务交给 Controller。
2. Controller 记录当前 HEAD 为 BASE，派发不继承会话上下文的 Implementer。
3. Implementer 完成实现，将结果返回 Controller。
4. Controller 以当前已确认任务依据和 `BASE..HEAD` 为输入，按 Task Reviewer、Rules Reviewer 的顺序启动 Full Review。Rules Reviewer 的 judgment scope 是该范围内的代码变更，范围外证据用于取证。
5. Controller 按以下优先级处理审查结果。
   - Task finding 缺失阻塞性标记或 Rules 的 Rule 级结果缺失级别时，先向原 Reviewer 核实。仍无法确认时，按阻塞 `cannot_verify` 处理。
   - Task Reviewer 的 `cannot_verify` 和 Rules Reviewer 的 `scope`、`discovery`、`MUST` 级 `cannot_verify` 均阻塞。存在这类结果时，保留全部 findings，把未决疑点和当前结果返回 Caller 并暂停。
   - Task Reviewer 的阻塞 findings 和 Rules Reviewer 的 `MUST` findings 进入问题研判、裁决与返修循环。非阻塞项由 Caller 明确授权后返修。跨轮保留 Task Reviewer 的非阻塞 findings 及建议、Rules Reviewer 的 `SHOULD` findings 及 `SHOULD` 级 `cannot_verify`，按「交付与 Caller 验收」汇报。
   - 当前审查无阻塞 findings 和阻塞 `cannot_verify` 时进入下一项审查。两项均满足时，按「交付与 Caller 验收」交付并等待验收。

## 问题研判、裁决与返修循环

1. Reviewer 将本轮阻塞 findings 及原因返回 Controller；再次提出此前裁决确定不修改或非阻塞的项时，还说明此前结论错误在哪里或出现了什么新的实质影响。
2. 对 Reviewer 再次提出此前裁决确定不修改或非阻塞的项，Controller 直接交 Arbitrator 裁决。其余阻塞 findings 交给原 Implementer，由其通过 `defect-triage` 对照当前已确认任务依据和适用的项目 Rules 逐条研判，说明建议接受返修、提出异议（含不成立、不适用、Task Reviewer finding 非阻塞或 Rules Reviewer finding 同源级别异议）或需 Caller 决定的理由。研判提供可回查的义务出处、适用理由和拟返修行为的授权依据，并指出影响返修范围的证据缺口。需 Caller 决定项一并说明各个可行选项及影响。
3. 仅当 Implementer 提出异议，或 Reviewer 再次提出此前裁决确定不修改或非阻塞的项时，Controller 派发不继承既有会话上下文的 Arbitrator subagent，仅提供当前已确认任务依据及其原文引用、所属 Reviewer 的被审范围与版本、争议 findings 及双方依据（或此前结论及原 Reviewer 对该结论的异议），以及直接相关的代码与适用的项目 Rules。Arbitrator 仅在必要时扩展读取上下文。
4. Arbitrator 向 Controller 逐项返回争议 finding 涉及的成立性、适用性、Task Reviewer finding 本轮是否阻塞或 Rules Reviewer finding 同源级别及依据，并沿用未争议结论；同一 finding 再次提出且结论不变时，还回应原 Reviewer 对此前结论的异议。成立且适用的 `MUST` 违规保持阻塞；裁决为非阻塞或确认为 `SHOULD` 的项不进入返修，保留 finding 与裁决依据随最终结果交回 Caller。
5. 修复已确认问题所需的返修范围或授权尚不明确时，Controller 先核对可取得的材料，必要时交原 Implementer 补证。对 Arbitrator 返回无法判断、仍待返修但缺少当前已确认任务依据或适用项目 Rules 中的正向适用性依据、经查证仍无法界定所需返修范围或授权，或确需 Caller 补充任务或合同决定的 findings，Controller 保留本轮其他结论，将未决 findings、具体证据缺口或可行选项及影响与当前结果返回 Caller 并暂停。
6. 对经研判或裁决确认成立、有正向适用性依据且本轮阻塞的 findings，Controller 核对具体义务为何适用于该场景，以及拟返修涉及的业务行为、接口副作用与数据保留范围是否各有授权。可以在已有授权内完整修复时，将缺少依据的额外行为取舍保留为未决。对按 Caller 当前决定本轮仍获准的返修，记录本次返修起点 `HEAD` 为 `FIX_BASE`，将 findings、获准返修范围及验收要求交给原 Implementer。每项行为及验收要求都对应已确认的义务及其原始出处，内部实现由 Implementer 决定。若 Caller 对 Task Reviewer 的阻塞 finding 决定本轮不修改且未改变当前任务目标、范围或验收，该项按 Caller 决定关闭并在交付时说明，后续复查无新实质依据时不再重开。若 Caller 对成立且适用的 `MUST` 违规决定本轮不修改，按任务无法继续结束，返回已完成部分与未解决的违规，验收仍被阻塞。
7. 将各 finding 的研判依据、裁决结论或 Caller 决定（如有）及处理结果交给所属 Reviewer。有新提交、任务依据或判断前提变化，或有首审尚未完成时，按「首次审查与复查」交接。收齐本轮结果后按主流程第 5 步处理。
8. 本循环从第 1 轮起累计，每批 findings 实际启动返修或向 Reviewer 反馈与复查时计 1 轮。首次 Full Review、等待验收期间 Caller 主动触发的返修及随后的首次复查（含仅更新依据触发的首次复核）均不计轮次。验收复查新发现阻塞 findings 进入本循环后才开始计数。循环因未决事项暂停并由 Caller 有效恢复时，从 0 重置一次，继续启动返修或复查计第 1 轮。追问、只读核查或仅研判后返回 Caller 不计数。最多启动 3 轮，第 3 轮结束后仍有阻塞 findings 时，将未收敛的问题和当前结果返回 Caller 并暂停。

## 交付与 Caller 验收

两项审查都无阻塞项时，Controller 核对各轮审查结果及后续处理情况，合并同一问题，交付下列结果后结束当前回复并等待 Caller 验收。

- 完成的实现；
- 发生变化的文件；
- 执行过的验证及其结果；
- 各 Reviewer 的审查结果；
- 仍未处理的非阻塞建议（含未列为 finding 的可选增强）。即使末轮 `Clean` 且未重提，也要说明建议内容、被审版本和审查依据，并结合 Caller 的授权情况说明未处理原因。
- 经裁决确定不修改的 findings、经 Caller 决定本轮不修改的 Task findings，以及各轮尚未关闭的其他非阻塞审查结果与非阻塞风险（如有）。说明问题概要、对应被审版本、结论或未修理由及依据。
- 仍需关注的风险。

等待期间按反馈对象判断归属。Caller 对本次交付的追问、质疑、催促、小改和要求修复非阻塞项均由原 Controller 在本次 `execute-task` 内处理。仅需答复或核查时保持只读，必要时交原 Implementer 查证，回复后继续等待验收。

处理 Caller 的返修意见或已确认的依据调整前，按「从 Caller 恢复」核对所需原角色与相关被审版本。派发给 Implementer 时，交接 Caller 原始意见或可定位的引用、当前已确认任务依据及其变化。

- Caller 已要求修改，期望行为、适用依据和影响范围明确，所需验证可在已有授权内安排时，记录本次返修起点 `HEAD` 为 `FIX_BASE`，直接交原 Implementer 返修、验证并提交。等价的内部实现与授权内的验证由 Implementer 决定。
- 修改意图未明确，或对外行为、既有契约、适用规则、任务范围或验收、验证边界仍有待 Caller 决定时，由原 Implementer 通过 `defect-triage` 查证，反馈事实、选项及影响。直派后，Implementer 在写前查到此类未决事项、实质风险或无法可靠界定影响时，也停止修改和提交，先交回研判结果。Controller 将结果交回 Caller 决定，无需派发 Arbitrator。
- Caller 仅确认更新任务依据且未要求修改时，按「从 Caller 恢复」更新当前已确认任务依据。即使没有新提交，也按「首次审查与复查」交受影响的原 Reviewer 在当前提交复核。

收到 Caller 返修的提交后，Controller 按「首次审查与复查」交原 Task Reviewer 和 Rules Reviewer 复查。收齐本轮复查或复核结果后按主流程第 5 步处理，阻塞 findings 进入原问题研判、裁决与返修循环，收敛后再次交付并等待 Caller 验收。

Caller 明确接受按当前已确认依据交付的版本时，记为验收通过并结束。Caller 明确终止任务或切换至无关工作时，按未验收结束。任务明确无法继续时，返回已完成部分、原因和下一步所需决定或材料后结束。

## 从 Caller 恢复

继续处理本任务时，复用原 Controller、Implementer 和已派发的 Reviewer。所需原角色无法恢复时，向 Caller 回报原因和当前结果，暂停等待恢复，或由 Caller 决定是否重开。

恢复推进前，对照暂停时的被审或已审提交核对当前 `HEAD` 和工作区。若 `HEAD` 线性前移，将等待期间未审的本任务已提交变动显式并入本轮复查范围，在当前提交核对。若历史改写，仅重建旧结论无法复用的审查范围，影响无法可靠界定时返回 Caller。将任务外工作区改动与本任务提交隔离，任务内未提交改动须在提交并受审后方可纳入交付。

Caller 确认调整目标、范围或验收且影响可在本任务内可靠界定时，更新当前已确认任务依据。调整影响仍无法可靠界定或 Caller 决定重开时，返回已完成部分并结束，由 Caller 重新发起。继续原暂停环节，交原 Reviewer 处理阻塞的 `cannot_verify`。依据、代码或被审版本变化使旧证据、审查或裁决前提失效时，交原角色复核受影响的判断，保留未受影响的结论。

## 首次审查与复查

- **尚未完成首审覆盖的 Reviewer**。尚未派发或因阻塞 `cannot_verify` 暂停而未完成所分配首审范围的 Reviewer，仍按主流程顺序以 `BASE..HEAD` 为首审范围。原 Reviewer 接续完成，尚未派发者在轮到该项审查时启动。可复用未受影响的证据。
- **已完成首审覆盖的原 Reviewer**。已对首审范围完成判断并给出结论，包括已报告阻塞 finding 的情形。有返修提交时，按 `FIX_BASE..HEAD` 交两位原 Reviewer 复查，可并行。仅依据或判断前提变化时，交受影响的原 Reviewer 在当前已提交版本复核。
  - Task Review。依据更新时，将承载变化义务的相关既有已提交位置明确纳入本轮审查范围，即使 diff 为空也要核对。
  - Rules Review。若任务依据或返修变化影响本任务既有已提交代码的规则适用性或合规前提，Controller 将前提失效的位置明确纳入本轮 Rules Review 的 `code scope`，请原 Rules Reviewer 按规则审查职责核查。

交接本轮审查范围与版本、当前已确认任务依据及其变化、Caller 原始意见或引用（如有），以及 Implementer 的处理结果及对应验证（如有）。各 Reviewer 按原职责覆盖整个本轮范围并向 Controller 报告结果，Task Reviewer 分别给出需求正确性与实现设计结论。Controller 按主流程第 5 步处理全部结果。
