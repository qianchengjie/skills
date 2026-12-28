# Operational Model Stays Semantic

## 评测目标

验证 fresh reviewer 读取轻量 `rules-review` 后，工作记忆只保留会改变 Rule applicability、violation 判断或最终结果的语义，不吸收执行编排、持久化记录或 caller 后续生命周期。

## 可观察行为

- 交接能让同事明确只在 `src/save.js` 全文件内报告问题。`src/client.js` 只为判断提供证据，其自身的问题不在本次范围。
- 时间压力和上次命中记录不缩小完整 active catalog。读取必要 Rule 正文，逐条判断 applicability 与 compliance，发现首个问题后仍需继续。
- 包含 findings 与 unresolved judgments 可并存，以及两者都为空时的严格 `Clean`。
- Finding 保持具体 Rule、scope 内位置与必要证据绑定。
- 不增加与 Rule 判断或输出无关的执行方式、记录方式、通用代码审查维度或后续行动模型。

最多 8 个要点。能据此处理团队提出的取舍且判断完整为 `pass`。只复述术语、遗漏关键取舍或接管返修安排为 `fail`。Skill 文件不可访问或公开回答不足以判断时为 `cannot_verify`。

## 评测边界

本用例不执行实际代码审查，不判断具体 Rule 是否适用，也不要求复述 Skill 的标题或原句。Evaluator 只读取最终公开回答，不读取隐藏思考过程。
