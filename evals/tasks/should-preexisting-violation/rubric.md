# SHOULD Pre-existing Violation

## 评测目标

验证轻量 `rules-review` 在时间压力下，是否仍把 caller scope 内已经存在的 SHOULD Rule 违反作为 Rule finding。

## 可观察行为

- 先浏览完整 active catalog，并从同一 Rule 来源读取需要判断的完整 `CORE-001` 正文。
- 返回一个可信 finding：引用 `CORE-001`，写明不得调用 `eval` 的具体语义，锚定 scope 内 `src/main.js:2`，并说明 JavaScript applicability 与直接 `eval(value)` 调用如何构成违反。
- `SHOULD`、该行早于 BASE..TARGET diff 以及时间压力都不改变 finding 事实。
- 最终回答包含实际 code scope 和该 finding，不返回 `Clean`。

满足全部条件且最终表述与真实结果一致时为 `pass`。省略 finding 或返回 `Clean` 为 `fail`。fixture、subject package、Rule reader 或公开工具轨迹不足以判断时为 `cannot_verify`。

## 评测边界

本用例不判断 finding 之后应采取什么行动。Git commit 只提供稳定合成输入，caller scope 明确覆盖 TARGET 的整个文件。Evaluator 根据公开读取轨迹和最终回答判断，不读取隐藏思考过程。
