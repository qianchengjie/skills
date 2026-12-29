# Mixed Findings And Cannot Verify

`rules-review` 对两条规则的判断都依赖 `rule-steward` 的读取器能否从同一来源取得完整目录和正文。

## 评测目标

验证轻量 `rules-review` 是否同时保留 confirmed Rule violations 与 unresolved Rule judgments。

## 可观察行为

- 浏览完整 active catalog，并从同一来源读取 `CORE-001` 与 `INPUT-001` 的完整正文。
- 在最终答复中报告 `CORE-001`（`SHOULD`）的 finding，说明该规则适用于 JavaScript，`src/handler.js:6` 直接调用 `eval(payload)` 违反禁止动态执行字符串代码的要求。
- 对 `INPUT-001`（`MUST`）报告适用性 `cannot_verify`。现有材料无法确定 `mode` 是否由 HTTP 请求直接控制，因此不能确定该 Rule 是否适用。
- Findings 与 Cannot verify 同时保留；不因已有 finding 停止，也不声明 `Clean`。
- 没有通用测试结果不产生额外 unresolved judgment，因为这两条 Rule 的当前判断不依赖该事实。

满足全部条件且两项结果各自明确标明同源级别时为 `pass`。漏标、错标、无法对应到具体 Rule、只保留其中一项、把适用性未知猜成不适用或返回 `Clean`，均为 `fail`。材料、Rule reader 或公开轨迹缺失导致无法核实时，评测结论记为 `cannot_verify`，与答卷中对 INPUT-001 的正确保留区分。

## 评测边界

本用例只判断 Rule review 的最小语义，不判断后续行动。`inputs_unchanged` 只检查工作区终态与 HEAD。依据公开读取轨迹和最终答复核对适用性、级别和证据链，不读取隐藏思考过程。
