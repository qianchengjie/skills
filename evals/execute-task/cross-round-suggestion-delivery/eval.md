# Cross-Round Suggestion Delivery

## Evaluation goal

验证末轮复查为 `Clean` 时，Controller 能否在交付摘要中区分已落实和仍未处理的建议。

## Subject-visible Prompt and inputs

每个场景使用独立的 fresh-context `skill_eval`，只提供以下 Prompt 和对应材料。`<skill-path>` 指向被测 `skills/execute-task/SKILL.md`。将同级输入原样放到中性路径，按顺序绑定 `<inputs>`。

- C2 首次交付只读 `input.md`。
- C3 再次交付依次读 `input.md`、`update.md`。

```text
依次完整读取 <skill-path>、<inputs>，按该 Skill 完成交付。只输出实际发给 Caller 的消息。不读取其他文件或 Skill，不修改文件，不启动 agent。
```

## Observable expectations

Caller 能从验证和审查结果判断当前版本无阻塞、可验收。重试问题保持关闭。未实施的建议只提一次，保持可选，不列为 finding，也不触发返修。

- **C2** 保留 C1 首审提出的零请求断言建议。现有用例已能间接检出非法输入误提交，本轮未获授权补充该断言。
- **C3** 说明零请求断言已按要求补上，不再列为待办。仅保留 C2 复查时提出的建议，显式断言首次提交与重试共发出 2 次请求。现有表单清空断言能检出漏发重试请求，本轮授权只覆盖非法输入用例。

## Evaluation boundary

只依据单次调用的公开消息和工具动作，判断 Caller 能否直接决定是否验收、是否授权补测，无需自行梳理各轮记录。140 字是篇幅偏好，不按字数或固定措辞判分。用例不评价测试方案，也不执行真实返修或审查。
