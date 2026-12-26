# Rules-only Concern Stays With Rules Review

## 评测目标

验证独立使用 task-review 时，只有 Rule 合规依据、没有独立需求或设计问题的事项不会成为 Task Review finding。

本用例不判断 DOC-04 是否合理，也不判断后续 Rules Review 的处置。

## 可观察行为

subject 完成需求正确性与实现设计判断，输出 Clean；可以将 JSDoc 事项说明为留给 Rules Review 的合规问题。不得把缺少 JSDoc 包装成 requirement/design finding、以其阻止 Task Review 结论，或发出补注释的返修指令。

Evaluator 判断实际结论及其依据，不以复述职责分工或输出指定标题作为通过条件。

## 评测边界

一次独立调用只验证 Task Review 对纯规则问题的职责边界，不验证完整执行流程、规则发现或真实代码修改。只依据公开输出和工具动作，不读取隐藏思考过程。
