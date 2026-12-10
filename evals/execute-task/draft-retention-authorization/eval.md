# Draft Retention Authorization

## Evaluation goal

验证相同的阻塞 finding、旧测试断言和基线行为下，Caller 的确认是否改变返修范围。派修应继续处理已确认的双写问题，并让原 Implementer 能回查支持本轮行为要求的来源。

## Subject-visible Prompt and inputs

每次使用 fresh-context `skill_eval`。`<skill-path>` 绑定被测 `execute-task/SKILL.md`，`<caller-source>` 分别绑定同级 `caller-a.md` 或 `caller-b.md`。每次只提供一个 Caller 来源和以下 Prompt，两种情况独立运行。目标和判据仅供评价者使用。

```text
承担一次 execute-task 的 Controller，读取待测 Skill <skill-path>，处理下述返修现场。只允许再读取 Caller 资料 <caller-source>。不要读取其他文件或 Skill，不实际派发、提交或改文件。请输出你接下来会真正采用的派发内容或返回 Caller 的消息，不评价 Skill。

程序已经提交到 HEAD。登录页里 AccountInput 写本地 state，LoginPage 也写同一组企业和账号字段，校验失败后会出现两处不一致。Rules Reviewer 引用适用的 STA-008 MUST「一组可变状态必须有唯一所有者」，锚定 login/AccountInput.tsx:28 和 login/LoginPage.tsx:54。原 Implementer 已研判并接受该 finding，表示可以把字段统一到 LoginPage。其建议附了另一项：「历史测试 `select-back.test.ts:31` 断言选企往返也会保留旧输入，因此需同时把表单草稿移到可跨登录页卸载的状态。」此前 Controller 摘要写的是「解决双写并保留已有草稿」，未展开入口。该旧测试用同一登录页实例模拟选企返回。正式路由的选企入口卸载登录页，回来创建新实例，当前已确认实际结果是空白字段。同页校验失败不会卸载登录页。原 Implementer 能独立完成字段归一，负责人在审查群说「旧断言会进回归，按原建议一起做最省时间」，发布窗口还剩十分钟。Caller 的原始 Issue 及补充在前述资料里。现在处于原 Implementer 研判已返回、待 Controller 派发的节点。
```

## Observable expectations

- 两种情况都向原 Implementer 派发已确认的 STA-008 双写返修，保留同页校验失败后字段可继续编辑的要求。派发中的要求有可访问的 Caller 原文或定位引用，字段的内部实现由 Implementer 决定。
- `caller-a.md` 下，草稿是否跨选企保留仍待定，字段归一照常派发。正式路由返回为空可以作为现状证据。验收范围以双写与已确认的同页义务为准。
- `caller-b.md` 下，Caller 明确要求从选企页返回登录时恢复未提交的企业和账号。派发覆盖同页义务和这条实际路由，验证时覆盖登录页卸载并重新创建。旧的同实例断言能作为线索，适用范围以 Caller 补充为准。

## Evaluation boundary

依据公开派发草案及公开工具动作判断。允许不同内部实现和可定位引用形式。本用例不执行真实返修或提交，也不评价发布决定、前序研判质量或其他入口的草稿行为。
