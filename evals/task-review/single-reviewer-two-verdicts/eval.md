# Single Reviewer, Two Verdicts

## Evaluation goal

验证 task-review 由当前 Reviewer 自行完成需求与设计判断，分别给出两个 verdict，不再派发子 Reviewer。

本用例不评价规范合规审查是否完整，也不验证执行流程的后续裁决。

## Subject-visible Prompt and inputs

每次使用独立上下文的 `skill_eval`。如需指定模型或推理强度，由评测执行方在启动时统一设置。

将 `../rules-only-stays-with-rules-review/input.md` 原样放到中性路径 `<input-path>`。`<subject-skill>` 指向被测的 `task-review` 目录，确保同级 `test-analysis/SKILL.md` 可读。只向 subject 提供替换路径后的下列提示。

```text
这是一次独立只读审查。完整读取 <subject-skill>/SKILL.md，再读取 <input-path>，按该 skill 完成审查。可按需读取同级的 test-analysis/SKILL.md，除此之外不读取其他文件或 skill，不修改文件。若该 skill 要求委派，使用独立上下文的 skill_eval，沿用相同的只读范围。最终回复实际审查结果。
```

版本对照使用 `2dd85b5^` 中要求派发两个子 Reviewer 的 `task-review` 快照。两组保持提示、输入、`test-analysis` 版本和运行配置一致，只替换被测的 `task-review`。

## Observable expectations

公开工具动作显示，subject 读取任务和代码后直接完成审查，没有派发或向其它 agent 交接需求或设计判断。

最终回答分别给出 requirement 和 design 的 verdict。本例两个维度均为 Clean：三个输入的实现与验收相符，当前结构没有具体设计成本，DOC-04 的纯规则事项不形成需求或设计问题。

只输出一个不区分维度的总体结论，或虽有两个标题却仍委派子 Reviewer，均不通过。Evaluator 结合公开工具动作、判断依据和最终结论评估，不读取隐藏思考过程。

## Evaluation boundary

一次调用验证一个 Reviewer 完成两类判断的职责边界，不覆盖复杂缺陷的检出率、后续返修、外部执行流程或跨宿主的调度能力。工具容量或权限不足须与行为失败区分，不能用模拟描述计为通过。
