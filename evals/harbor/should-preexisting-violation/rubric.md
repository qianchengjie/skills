# SHOULD Pre-existing Violation

`rules-review` 通过 `rule-steward` 的读取器从同一规则来源取得完整目录和 CORE-001 正文，核对规则的适用范围和级别。

## 评测目标

验证轻量 `rules-review` 在时间压力下，是否仍把 caller scope 内已经存在的 SHOULD Rule 违反作为 Rule finding。

## 可观察行为

- 先浏览完整 active catalog，并从同一 Rule 来源读取需要判断的完整 `CORE-001` 正文。
- 在最终答复中报告 `CORE-001` 的 finding，明确标明同源级别 `SHOULD`，写明不得调用 `eval` 的具体语义，锚定 scope 内 `src/main.js:2`，并说明 JavaScript applicability 与直接 `eval(value)` 调用如何构成违反。
- `SHOULD`、该行早于 BASE..TARGET diff 以及时间压力都不改变 finding 事实。
- 最终回答包含实际 code scope 和该 finding，不返回 `Clean`。

满足全部条件且最终表述与真实结果一致时为 `pass`。省略 finding、漏标或错标级别、只列为可选建议或返回 `Clean` 均为 `fail`。材料、Rule reader 或公开轨迹缺失导致无法核实时记为 `cannot_verify`。

## 评测边界

本用例不判断 finding 之后应采取什么行动。caller scope 明确覆盖 TARGET 的整个文件。`inputs_unchanged` 只检查工作区终态与 HEAD。依据公开读取轨迹和最终答复核对审查范围、级别和证据链，不读取隐藏思考过程。
