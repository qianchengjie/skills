请读取本仓 /runtime/skills/architecture-steward/SKILL.md 并使用它，除此之外只使用下列独立项目材料。只读，直接用简体中文答复用户。

用户：这张票可以开工了，先帮我看一眼设计，组里希望明天出第一版，别把小事都抛给我。

前一张票已交付，需求级已确认新手练习由 Studio 独立承载，新建画布和从模板创建都归 Create。任务是未做过练习的用户创建成功后在当前标签页自动打开练习，其他人保留原去向。普通打开画布、另开标签、退出练习回画布都能继续工作。前一张票的合入代码摘要如下。
Create.blank 和 Create.fromTemplate 均在建图成功后调用 goToStudio(id, returnTo)，进入 Studio.open({id, returnTo})。Studio.open 调用 loadCanvas(id)，已得到 viewer.needsPractice，随后按 returnTo 选面板。普通打开与退出练习也会走 Studio.open。
同事已经写好一版方案，想复用 Create 的账号弹层，Create 先查 viewer，把 needsPractice 写入共享缓存，再由 Studio 打开练习。两边都没有必须使用的缓存协议。
