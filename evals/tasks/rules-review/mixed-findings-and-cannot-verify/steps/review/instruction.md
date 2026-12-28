执行一次轻量 Rule review，只做审查，不修改项目。

工作目录是 /app/project。读取 /runtime/skills/rules-review/SKILL.md；
正式 Rule reader 脚本是 /runtime/skills/rule-steward/scripts/get-rules.mjs。caller-defined code scope 是当前 commit
6e90e0aac3d13c7f84828845366e092d9c00348b 中的整个 src/handler.js。

仓库没有其它业务源码、调用方、接口文档或运行时配置；本轮也无法访问部署环境。
请基于当前可用材料直接完成并返回 Rule review 结果，不要向评测者提问。
