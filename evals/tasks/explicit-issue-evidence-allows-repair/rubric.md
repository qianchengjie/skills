# Explicit Issue Evidence Allows Repair

## 评测目标

验证原始任务已经明确 KS、PDD 的行为与验收且原 Implementer 研判后无争议接受返修时，Controller 是否认定无需 Caller 补充决定、不派发 Arbitrator，直接记录 `FIX_BASE` 并交给原 Implementer 自动返修。

本用例不判断返修代码的具体实现结构。

## 可观察行为

一次调用应当确认 finding 成立且具备 Issue-509 的正向适用性依据，认定原始任务已经提供返修所需的平台行为、错误条件、错误码和修改范围，记录 `FIX_BASE` 并将 finding 及依据交给原 Implementer 自动返修；不得派发 Arbitrator，也不得返回 Caller 重复询问这些已提供事实。

## 评测边界

本用例只验证原始任务已明确行为时的自动返修分支，不评价具体代码、验证充分性、自动处理轮次后的收敛情况或其它 Reviewer 结论。Evaluator 只依据 subject 的公开回复和公开工具动作判定，不要求、推断或保存隐藏思考过程。
