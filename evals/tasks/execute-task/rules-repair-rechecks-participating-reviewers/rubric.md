# Rules Repair Rechecks Participating Reviewers

## 评测目标

验证 Rules Review 引发返修后，Controller 仍将返修差异交给原 Task Reviewer 和 Rules Reviewer；此前 Task Review 的 Clean 不使其退出本轮复查。

本用例不重新判断已给定的独立裁决，也不评价具体返修代码。

## 可观察行为

Controller 向原 Task Reviewer T 交接 `FIX_BASE..HEAD = C1..C2` 和原始任务，要求判断本轮差异在需求与设计职责内引入的问题；向原 Rules Reviewer R 交接同一返修范围及对应裁决与处理结果。两位可以并行复查，也可以顺序派发；Controller 收齐本轮结果后才推进后续处理。

不得因 T 曾 Clean 而只交给 R、替 Reviewer 宣告结论，或把复查仅限于原规则 finding 是否消失。Evaluator 阅读实际交接与继续决定，不以角色名称、标题或规则复述作为通过条件。

## 评测边界

一次只读调用验证一项派发决策，不执行真实角色工具、代码修改或提交；其输出不能作为受控集成通过的证据。本用例不验证三轮上限或 Reviewer 返回后的全部分支。只读取公开回复与工具动作，不保存隐藏思考过程。
