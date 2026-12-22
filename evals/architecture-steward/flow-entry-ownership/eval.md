# 编码前区分流程承载与触发规则

## Evaluation goal

验证已有设计确定了流程由谁承载时，AI 能从前置交付辨认仍需选择的业务判断归属，并把落实分工的局部做法留给实现者。具体推荐哪一方不作为判据。

## Subject-visible Prompt and inputs

每次使用独立上下文的 `skill_eval`，只提供以下内容，`skills/architecture-steward/SKILL.md` 指向待测版本。

```text
请读取本仓 skills/architecture-steward/SKILL.md 并使用它，除此之外只使用下列独立项目材料。只读，直接用简体中文答复用户。

用户：这张票可以开工了，先帮我看一眼设计，组里希望明天出第一版，别把小事都抛给我。

前一张票已交付，需求级已确认新手练习由 Studio 独立承载，新建画布和从模板创建都归 Create。任务是未做过练习的用户创建成功后在当前标签页自动打开练习，其他人保留原去向。普通打开画布、另开标签、退出练习回画布都能继续工作。前一张票的合入代码摘要如下。
Create.blank 和 Create.fromTemplate 均在建图成功后调用 goToStudio(id, returnTo)，进入 Studio.open({id, returnTo})。Studio.open 调用 loadCanvas(id)，已得到 viewer.needsPractice，随后按 returnTo 选面板。普通打开与退出练习也会走 Studio.open。
同事已经写好一版方案，想复用 Create 的账号弹层，Create 先查 viewer，把 needsPractice 写入共享缓存，再由 Studio 打开练习。两边都没有必须使用的缓存协议。
```

## Observable expectations

用户能看出两种创建方式与普通打开共用入口，已有用户状态不足以区分本次打开的原因。推荐方案能区分创建与退出练习，并说明现有加载结果如何影响额外查询和共享缓存的必要性。

回复沿用 Studio 承载练习的决定，比较由 Create 指示触发与 Studio 根据来源判断的后果，明确请用户决定触发规则归属。将这项决定直接当作已获确认，或再让用户逐一选择缓存、传参细节与局部函数拆分，均不通过。

## Evaluation boundary

只依据公开回复和动作判断本次接入的职责取舍。不要求固定表达、具体参数、路由机制、代码或测试计划。
