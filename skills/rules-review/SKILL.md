---
name: rules-review
description: 当需要依据项目 active Rules 审查 caller 指定代码范围内的 Rule applicability 与 violation 时使用。
disable-model-invocation: true
---

# Rules Review

`rules-review` 对完整 active Rules 在 caller 指定代码范围内的适用性与合规性逐条作出判断，不修改被审代码或 Rules。

## 判断边界

Caller 提供可定位的 code scope 及其被审状态。文件、符号、模块、行为、diff、staged/worktree 状态或 commit range 都可以定义范围。

- Code scope 是 finding 的唯一位置边界。范围无法确定时，返回 scope `cannot_verify`。缺失行为定位到 scope 内本应承担该义务的函数、分支、组件或接口。
- 可读取范围外的调用方、被调用方、类型、配置、测试、文档、契约、生成代码或运行时事实作为 evidence context。范围外代码自身的问题不进入本次 findings。

## 发现 Rules

审查者按同级 `rule-steward` 的[读取契约](../rule-steward/SKILL.md)，独立用 `get-rules.mjs --catalog` 获取项目完整有效目录，保留首次返回的完整 `source`。目录与正文使用同一份业务仓索引。

- 审查集合由项目目录确定，包含全部本地 active 规则和已采纳的远程 active 规则。逐条判断整个集合，caller 提供的 ID 仅供定位。`--source` 候选查询用于维护，未采纳的规则不进入审查，也不记作 `not_applicable`。
- 被审变更调整了采纳配置时，即使远程 `Commit` 未变，也按被审结果重新获取目录和 `source`，据此审查代码。被审结果是提交时，目录和正文查询都用 `--commit` 传入该业务仓提交。配置调整本身的合理性由常规审查判断。
- 其余场景分别确定代码版本和规则来源版本。本地默认读取 workspace，caller 指定 Rule commit 时用 `--commit` 读取该业务仓提交。索引中的 `Commit` 和 `Rules` 分别固定各来源的版本和采纳清单。
- 用 `source.remotes` 核对来源和实际提交。已确定的规则来源版本无法复现时返回 discovery `cannot_verify`。单独调用 `rules-review` 时，随结果提供远程来源信息。
- 只有 reader 明确确认不存在 Rule source 或返回合法空 catalog 时，才按无 active Rules 处理。目录缺失本身不足以确认。
- Reader 失败或无法形成完整 catalog 时，返回 discovery `cannot_verify`。
- 只有 catalog 给出完整且具有约束力的适用条件，且证据确定条件不成立时，才可直接判 `not_applicable`。其余 Rule 读取完整正文后再判断。

## 逐条判断

同名规则以完整 `ruleRef` 区分，如 `REQ-001` 和 `shared:REQ-001`。所有来源地位相同。适用要求无法同时满足时，保留逐条审查结论，在返回给调用方的结果中列明冲突双方的完整引用、级别、适用事实和影响，并说明需要用户裁决的事项。

每条 active Rule 的 applicability 取以下一种结果：

- 决定性证据表明激活条件不成立：`not_applicable`。
- 激活条件成立：`applicable`，继续判断 scope 内代码。
- 决定性事实缺失或冲突：`cannot_verify`。

对 applicable Rule：

- 代码与具体规则语义矛盾：finding。
- Compliance 的决定性事实缺失或冲突：`cannot_verify`。
- 必要事实完整且没有违反：pass。

继续判断全部 active Rules。同一 Rule 可同时产生 finding 和 `cannot_verify`，两者均须保留。静态证据足够时直接判断，仅在判断依赖执行事实时可运行对应的 focused validation。

## 输出

先写实际 code scope，再输出以下非空结果段。每项 finding 和 Rule 级 `cannot_verify` 都须标明唯一 Rule 引用及同源级别（`MUST` 或 `SHOULD`）。

- `## Findings` 返回 scope 内全部已确认违反项。逐项给出被违反的具体要求、范围内代码位置或缺失义务承载点，说明 Rule 适用事实、代码与上下文证据及其与要求的矛盾。
- `## Cannot verify` 逐项标明 `scope`、`discovery`、`<ruleRef> applicability` 或 `<ruleRef> compliance`，只说明缺失或冲突的决定性事实及其阻止的结论。

仅当两组均为空，scope 与完整 active catalog 均可确定，且每条 active Rule 均为 `not_applicable` 或 `applicable + pass` 时，输出 `Clean`。经正式 reader 确认无 active Rules 时，逐条判断条件也成立。
