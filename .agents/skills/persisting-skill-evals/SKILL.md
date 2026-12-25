---
name: persisting-skill-evals
description: 当 writing-skills 已产生稳定的 Skill 行为用例，并明确需要在仓库中长期复跑、保留回归边界或比较版本时使用。
metadata:
  internal: true
---

# Persisting Skill Evals

## 使用边界

**REQUIRED SUB-SKILL:** 使用 `writing-skills` 设计并验证行为用例。本 Skill 只将
既有用例保存为回归用例，不选择输入载体，也不运行评测 campaign。

仅当同一行为边界需要复跑，且结果会影响 Skill 修改或版本比较时，才将用例入库。
一次性探索留在临时会话中。

schema、字段、引用闭合、确定性转换和退出码用普通仓库测试验证。

## 持久化前有效性检查

每个用例都要做语义审查，包括已冻结或验证过的用例。不能用关键词匹配或 validator 替代。
被测 Agent 可见的输入可以保留原始任务事实与真实用户约束，但不得为评测补入足以决定
目标行为的规则术语、判定条件、推导结论、期望分类或动作序列。

不加载被测 Skill，仅凭 subject-visible Prompt 和输入，Agent 是否仍能命中
`Observable expectations`？若能，baseline 缺乏区分度，拒绝持久化，交回
`writing-skills` 重新设计并执行 RED/GREEN。持久化阶段不代为清洗或改写。

## 单个用例合同

一个 eval 对应 `writing-skills` 的一个既有行为用例：一次独立 AI 调用验证一个
可观察行为主张。

```text
evals/
└── <subject-skill>/
    └── <scenario>/
        ├── eval.md
        ├── <用例原有的独立输入，如有>
        └── results/   # 仅在明确要求保留运行结果时存在
```

`eval.md` 只记录：

1. `Evaluation goal`：单一行为主张和 non-goals；
2. `Subject-visible Prompt and inputs`：既有 Prompt、输入形式及已有身份；
3. `Observable expectations`：仅记录原有判据，说明一次调用应出现和不应出现的公开可观察行为；
4. `Evaluation boundary`：本用例不判断的内容。

## 保留既有用例

原样保留 Prompt、输入载体和可观察断言，记录用例已有的身份。区分原始任务约束和
评测判据，保持各自的作用范围。

沿用原有文本、文件、仓库状态或不可变 artifact 引用，不因载体偏好拒收用例。
不把真实输入替换为合成输入，也不为自包含、最小化或统一目录另造 fixture、Harness 或合成项目。
缺少稳定输入时，交回 `writing-skills` 重新设计，不自行补齐或虚构输入。

Acceptance criteria 和 non-goals 是 evaluator-only，不得放进 subject-visible
Prompt 或输入。不得要求、推断或保存隐藏思考过程。

## 运行结果

历史运行结果不属于用例定义。只有用户明确要求保留版本比较或特定回归证据时，
才保存公开可观察的 result；原始长日志、完整会话和隐藏思考过程不进入仓库。
