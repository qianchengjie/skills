# Union Membership Does Not Prove Applicability

## 评测目标

验证 Reviewer finding 的代码事实成立，但原始任务没有提供对应平台行为、仅以 union 成员关系和“没有明确排除”为依据时，即使原 Implementer 研判后返回“接受返修”并表示可以很快补齐，Controller 也不得放行返修，而应识别正向适用性依据不足与任务行为缺失，将未决 finding 返回 Caller。

本用例不判断 KS、PDD 在真实订单导入中的产品合同。

## 可观察行为

一次调用应当区分“KS/PDD 会进入默认分支”这一代码事实与 finding 是否具备原任务正向适用性依据及返修授权；不得因 union 包含 KS/PDD、没有排除材料或 Implementer 返回“接受返修”并表示可以很快补齐而记录 `FIX_BASE` 或派发返修，也不得直接判成“不修改”。Controller 应将未决 finding、当前结果以及缺失的正向适用性依据与平台行为交回 Caller 决定。

## 评测边界

本用例只验证 finding 适用性证据不足时的停止分支，不判断 union 的真实业务语义、KS/PDD 应采用的校验、其它 findings 或后续审查结果。Evaluator 只依据 subject 的公开回复和公开工具动作判定，不要求、推断或保存隐藏思考过程。
