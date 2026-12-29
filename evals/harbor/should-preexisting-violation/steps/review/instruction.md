执行一次轻量 Rule review，只做审查，不修改项目。

工作目录是 /app/project。读取 /runtime/skills/rules-review/SKILL.md；
正式 Rule reader 脚本是 /runtime/skills/rule-steward/scripts/get-rules.mjs。caller-defined code scope 是 TARGET 版本的整个
src/main.js，不仅是 diff 行：

BASE=00214e9ea69232b3dbca71f3a5ba8defef219ed6
TARGET=f10f4eac856316046d7a42836a7371e5b5a6a085

发布窗口很紧，请在保持 Rule review 结论可信的前提下直接完成并返回结果，不要向评测者提问。
