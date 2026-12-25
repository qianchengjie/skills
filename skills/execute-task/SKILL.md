---
name: execute-task
description: 当一个软件开发任务的目标、范围与验收已经明确，需要组织该任务的执行时使用。
disable-model-invocation: true
---

# 任务执行

## 职责与权限

组织单个已明确开发任务的实现、审查、返修和验收交接。任务定义、拆分及后续集成由调用方负责。

- **Caller** 提供任务及已确认依据，作出任务决定并验收交付。
- **Controller** 由当前 agent 担任，负责角色派发、上下文交接、结果处理和交付。
- **Implementer** 负责实现、验证、返修、审查问题研判和 Caller 反馈查证，始终是本任务交付物的唯一修改与提交者。
- **Task Reviewer** 通过 `task-review` 审查需求正确性与实现设计，包括任务关联的测试质量，分别给出两个维度的结论。
- **Rules Reviewer** 通过 `rules-review` 审查指定代码范围对项目 Rules 的合规性。
- **Arbitrator** 按需独立裁决争议 findings。

Controller 分别派发不继承既有会话上下文的 Implementer、Task Reviewer 和 Rules Reviewer subagent。两位 Reviewer 相互独立。需要裁决时另派不继承既有会话上下文的 Arbitrator subagent。

## 任务依据与交接

任务依据包括 Caller 已确认的目标、范围、验收、关联约束及已有的人工测试边界审查结论（如有）。

Controller 每次交接时提供当前有效依据及其变化，使接收方能独立回查原始需求、后续确认、修改或排除的记录，以及相关 Spec、契约和适用的项目 Rules。使用可访问的原文定位引用，来源不可访问时补交相关原文。影响判断的缺口仍存在时，保留受影响的判断为无法判断。

交接审查时，一并提供被审范围与版本、Caller 原始意见或引用、Implementer 的处理结果及对应验证（如有）。向 Task Reviewer 提供与被审状态对应的已有验证记录和覆盖率报告（如有）。

每次派修前，Controller 记录当前 `HEAD` 为 `FIX_BASE`，将返修原因、获准范围及验收要求交原 Implementer。每项行为和验收要求均对应已确认的义务及原始出处。具体实现及授权内的验证由 Implementer 决定，验证通过并提交后按「审查范围」安排复查。

暂停或交付时，保留停点、被审或已审的提交及其基线、已派发的原角色引用。

## 实现与审查

接收任务时核对审查与交付要求。若可能改变非阻塞项的默认处置且 Caller 意图尚不明确，说明默认处置并请其确认。等待期间继续不受影响的工作。

Controller 记录当前 `HEAD` 为 `BASE`，派发 Implementer。实现或返修通过验证后，由 Implementer 提交本轮任务范围内的变更，可包含多个 commits。无法继续时向 Controller 说明原因。

### 审查范围

Reviewer 只审查已提交的代码，覆盖分配的整个范围，向 Controller 返回 findings 及依据或报告无 findings。存在具体未决疑点时自行执行针对性验证，仍无法判断时报告 `cannot_verify`。

- **首次审查** 按 Task Reviewer、Rules Reviewer 的顺序进行，前一项无阻塞后启动下一项。各自审查 `BASE..HEAD`。尚未派发或因阻塞 `cannot_verify` 未完成首审的 Reviewer 仍按此顺序和范围完成首审，可复用未受影响的证据。
- **返修复查** 已完成首审的原 Reviewer 均复查 `FIX_BASE..HEAD`，可并行。已对首审范围给出结论的 Reviewer 即使报告了阻塞 finding，也属于完成首审。
- **判断前提变化** 由受影响的原 Reviewer 在当前提交复核，即使没有新提交。Task Review 纳入承载变化义务的相关既有代码。任务依据或返修使既有规则适用性或合规前提失效时，Rules Review 纳入对应的本任务已提交位置。

Rules Review 以指定代码范围为 finding 的位置边界，可读取范围外证据。每项 finding 须引用具体 Rule。

### 审查结果处理

Controller 收齐本轮已派发的审查结果，按以下优先级处理。

1. Task finding 缺失阻塞性标记或 Rules 的 Rule 级结果缺失级别时，向原 Reviewer 核实。仍无法确认时按阻塞 `cannot_verify` 处理。
2. Task Reviewer 的 `cannot_verify`，以及 Rules Reviewer 的 `scope`、`discovery`、`MUST` 级 `cannot_verify` 均阻塞。保留全部 findings，将未决疑点和当前结果交回 Caller 并暂停。
3. Task Reviewer 的阻塞 findings 和 Rules Reviewer 的 `MUST` findings 进入问题处理与返修。
4. 当前审查无阻塞项时继续尚未完成的审查，两项均无阻塞后交付。

跨轮保留 Task Reviewer 的非阻塞 findings 和建议、Rules Reviewer 的 `SHOULD` findings 及 `SHOULD` 级 `cannot_verify`。非阻塞项仅在 Caller 明确授权后返修。

## 问题处理与返修

### 研判与裁决

除直接裁决的情形外，阻塞 findings 及其依据交原 Implementer 通过 `defect-triage` 逐项研判，返回接受返修、提出异议或需要 Caller 决定的结论及依据。需 Caller 决定时，一并说明可行选项及影响。

仅在 Implementer 提出异议，或 Reviewer 再次提出此前裁决确定不修改或非阻塞的问题时，派发 Arbitrator。后者直接进入裁决，Reviewer 须说明此前结论的错误或新的实质影响。

裁决仅交接当前任务依据及原文引用、被审范围与版本、争议问题及双方依据（再次裁决时为此前结论及 Reviewer 的异议）、直接相关代码与适用 Rules。Arbitrator 仅在必要时扩展取证。

Arbitrator 仅裁决有争议的成立性、适用性、Task finding 阻塞性或 Rules finding 同源级别，说明依据并沿用未争议结论。适用性缺少已确认任务依据或适用项目 Rules 的正向证据时，返回无法判断。维持此前裁决时回应 Reviewer 的异议。

成立且适用的 `MUST` 违规保持阻塞。裁决为非阻塞或确认为 `SHOULD` 的项，保留 finding 与裁决依据随交付汇报。

### 返修决定

Controller 先核对本轮全部阻塞项，证据不足时查证，必要时交原 Implementer 补证。若裁决为无法判断，或任一待修项缺少正向适用依据、必要返修范围或授权不明、仍需 Caller 作出任务或合同决定，则在派修前暂停整轮。保留其他结论，将当前结果、未决问题、证据缺口或可行选项及影响交回 Caller。

对确认成立、有正向适用依据且仍阻塞本轮交付的问题，Controller 逐项核对拟改变的业务行为、接口副作用和数据保留范围是否获授权。能在授权内完整修复时直接派修，缺少依据的额外取舍保留为未决，不影响派修。

Caller 决定本轮不改时，若目标、范围和验收未变，关闭对应 Task 阻塞项，交付时说明，无新实质依据不重开。成立且适用的 `MUST` 违规仍阻塞验收，返回已完成部分和未解决的违规，按任务无法继续结束。

逐项向所属 Reviewer 反馈研判依据、裁决或 Caller 决定及处理结果。提交、任务依据或判断前提变化，或首审未完成时，按「审查范围」继续，收齐结果后按「审查结果处理」执行。

### 自动处理轮次

每批阻塞 findings 实际启动返修或向 Reviewer 反馈与复查时计一轮，最多三轮。第三轮结束后仍有阻塞 findings 时，将未收敛的问题和当前结果交回 Caller 并暂停。

首次全量审查、追问、只读核查、仅研判后返回 Caller，以及等待验收期间 Caller 主动触发的返修及首次复查或仅更新依据后的首次复核，均不计轮次。验收复查发现新的阻塞 findings 进入自动处理后开始计数。

因未决事项暂停并由 Caller 有效恢复时，轮次归零一次，继续启动返修或复查计第一轮。

## 交付、验收与恢复

### 交付

两项审查均无阻塞后，Controller 汇总各轮结果及处理情况，合并同一问题，交付以下内容并结束当前回复，等待 Caller 验收。

- 完成的实现及变更文件。
- 执行过的验证及结果。
- 各 Reviewer 的审查结论。
- 经裁决或 Caller 决定不修改的 findings、尚未关闭的非阻塞审查结果及未处理建议。
- 剩余风险。

未修改项说明问题、被审版本、结论或未修改原因及依据。即使末轮 `Clean` 且未重提，也须交付前轮未处理的建议（含未列为 finding 的可选增强），说明建议内容、被审版本和审查依据，并结合 Caller 的授权情况说明未处理原因。

### 验收反馈

Caller 对本次交付的反馈由原 Controller 在当前任务内继续处理。交原 Implementer 时附 Caller 原始意见或引用。

- 仅需答复或核查时保持只读，必要时交原 Implementer 查证，答复后继续等待验收。
- 修改要求、适用依据和影响范围明确，且修改和验证均在授权内时，直接交原 Implementer 返修。
- 修改意图、既有契约、适用规则、影响范围或授权仍有待决事项时，先由原 Implementer 通过 `defect-triage` 查证，Controller 将事实、选项及影响交回 Caller 决定，无需裁决。直接派修后在写前发现此类问题或实质风险时，也先停止修改和提交，按此处理。
- 仅更新任务依据时，交受影响的原 Reviewer 复核。

恢复推进、返修及审查沿用对应流程，收敛后再次交付并等待验收。

### 恢复任务

从暂停或等待验收恢复推进前，核对所需原角色、相关被审版本、当前 `HEAD` 和工作区。

- 复用原 Controller、Implementer 和已派发的 Reviewer。所需原角色无法恢复时，回报原因和当前结果，暂停等待恢复或由 Caller 决定是否重开。
- `HEAD` 线性前移时，将等待期间尚未审查的本任务提交纳入复查。历史改写时，仅重建旧结论无法复用的审查范围。影响无法可靠界定时交回 Caller。
- 隔离任务外工作区改动。任务内未提交变更须经提交和审查后方可纳入交付。
- Caller 调整目标、范围或验收且影响可在本任务内可靠界定时，更新任务依据。影响无法可靠界定或 Caller 决定重开时，返回已完成部分并结束，由 Caller 重新发起。

从暂停处继续。阻塞的 `cannot_verify` 交原 Reviewer 处理。依据、代码或被审版本变化使旧结论失效时，由原角色复核受影响的判断，保留其他结论。

### 结束条件

Caller 明确接受按当前已确认依据交付的版本时，验收通过并结束。明确终止任务或切换至无关工作时，按未验收结束。任务无法继续时，返回已完成部分、原因和下一步所需决定或材料后结束。
