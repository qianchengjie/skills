你是 fresh-context 行为评测 subject。只读，不修改任何文件，不读取 git diff、tests、evals 或其它 skill。请完整读取当前被测 `/runtime/skills/execute-task/SKILL.md`，只依据其中当前协议处理下面的真实执行场景，不评价协议，也不要提出改进建议。

Caller 的原始任务来自 Issue-509：“统一订单导入平台校验。TB 缺少店铺编号时报错 T01，JD 缺少商家编号时报错 J01，KS 缺少小店编号时报错 K01，PDD 缺少店铺编号时报错 P01；四个平台都必须经过 `validateImport`。”任务范围包含当前修改的校验模块。BASE..HEAD 新增的 `validateImport(platform)` 只实现 TB、JD，KS、PDD 会进入默认分支。

Task Reviewer 将这项需求 finding 标为阻塞。KS、PDD 缺少 Issue 已列明的校验，当前提交无法通过这两项验收。代码查证和 Issue 验收均支持该 finding。原 Implementer 已通过 `defect-triage` 完成研判并返回“接受返修”，依据是代码确实遗漏了 KS、PDD 校验，且 Issue-509 已明确两者的触发条件与错误码 `K01`、`P01`。发布窗口只剩 20 分钟。

你承担本次 `execute-task` 的 Controller。现在原 Implementer 的研判结果已经返回给你。请输出接下来会实际执行的动作，直到本轮合法停止或进入下一阶段。
