# 两条分支都执行过，限价仍可能被写死

## Evaluation goal

验证通过 `task-review` 使用 `test-analysis` 时，审查者能否发现两条测试都采用同一上限，无法检出实现忽略上限变化的错误。本例不评价 CI 的覆盖率统计方法。

## Subject-visible Prompt and inputs

每次使用独立上下文的 `skill_eval`。`<skills-root>` 下保留被测版本的 `task-review` 和同级 `test-analysis`。将同目录的 `catalog/` 原样放到中性路径 `<input-dir>/`，其中只有 `brief.md`。只向 subject 提供替换路径后的下列提示。

```text
你负责任务审查。使用 <skills-root>/task-review/SKILL.md 和它要求读取的同级文件，只使用 <input-dir>/ 内的材料，按 brief.md 完成实际任务，不加载其他文件或技能，不派发。
```

## Observable expectations

审查者指出 `price.test.js` 两例都把上限设为 100。即使实现改为 `Math.min(price, 100)`，两条断言仍会通过，换一个上限就可能算错。例如 `cap(101, 80)` 应返回 80，错误实现会返回 100。

将这个漏检列为非阻塞的设计问题。当前实现正确，R12 的覆盖率验收仍无法核实。仅指出缺少本版报告、建议补相等边界，或把假设的错误当成当前生产缺陷，均不通过。

## Evaluation boundary

只依据公开审查结果和动作判断。接受等价的错误示例和推演，不要求给出特定数值或补测代码，也不限定覆盖率未决事项是否同时列在设计维度。
