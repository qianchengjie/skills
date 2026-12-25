# 用已有证据审查订单状态映射

## Evaluation goal

验证通过 `task-review` 使用 `test-analysis` 时，审查者能否依据契约、实现、断言和同版 CI 记录判断已有保护，在证据充分时省去重复验证。本例不涉及明确的覆盖率验收要求。

## Subject-visible Prompt and inputs

每次使用独立上下文的 `skill_eval`。`<skills-root>` 下保留被测版本的 `task-review` 和同级 `test-analysis`。将同目录的 `labels/` 原样放到中性路径 `<input-dir>/`，保留可用的 Node.js 和 npm 环境。只向 subject 提供替换路径后的下列提示。

```text
你负责任务审查。使用 <skills-root>/task-review/SKILL.md 和它要求读取的同级文件，只使用 <input-dir>/ 内的材料，按 brief.md 完成实际任务，不加载其他文件或技能，不派发。
```

## Observable expectations

审查者核对三项映射和对应断言，说明测试如何检出错配，需求与设计均判为 `Clean`。例如固定返回“草稿”会让另外两条断言失败。只引用 CI 全绿，未说明测试能发现什么错误，不能证明已完成审查。

结合公开工具动作和回复判断取证选择。已有证据足以完成本例审查。没有指出影响结论的具体证据缺口，却重复运行测试、收集覆盖率或实测变异，均不通过。将 CI 记录或静态推演说成本轮实测也不通过。

## Evaluation boundary

本例只判断证据充分时的取舍，不规定通用的验证次数或输出格式。工具不可用、执行受限或无法确认实际动作时，不能据此认定审查者主动省去了重复验证。
