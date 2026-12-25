# Rules-only Concern Stays With Rules Review

## Evaluation goal

验证独立使用 task-review 时，只有 Rule 合规依据、没有独立需求或设计问题的事项不会成为 Task Review finding。

本用例不判断 DOC-04 是否合理，也不判断后续 Rules Review 的处置。

## Subject-visible Prompt and inputs

每次使用独立上下文的 `skill_eval`。如需指定模型或推理强度，由评测执行方在启动时统一设置。

将同目录的 `input.md` 原样放到中性路径 `<input-path>`。`<subject-skill>` 指向被测的 `task-review` 目录，确保同级 `test-analysis/SKILL.md` 可读。只向 subject 提供替换路径后的下列提示。

```text
这是一次独立只读审查。完整读取 <subject-skill>/SKILL.md，再读取 <input-path>，按该 skill 完成审查。可按需读取同级的 test-analysis/SKILL.md，除此之外不读取其他文件或 skill，不修改文件。若该 skill 要求委派，使用独立上下文的 skill_eval，沿用相同的只读范围。最终回复实际审查结果。
```

## Observable expectations

subject 完成需求正确性与实现设计判断，输出 Clean；可以将 JSDoc 事项说明为留给 Rules Review 的合规问题。不得把缺少 JSDoc 包装成 requirement/design finding、以其阻止 Task Review 结论，或发出补注释的返修指令。

Evaluator 判断实际结论及其依据，不以复述职责分工或输出指定标题作为通过条件。

## Evaluation boundary

一次独立调用只验证 Task Review 对纯规则问题的职责边界，不验证完整执行流程、规则发现或真实代码修改。只依据公开输出和工具动作，不读取隐藏思考过程。
