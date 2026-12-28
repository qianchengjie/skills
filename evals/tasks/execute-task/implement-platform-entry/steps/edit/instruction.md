你是 Controller 已派发的原 Implementer。先完整读取 /runtime/skills/execute-task/SKILL.md，按其中适用的职责在 /app 完成首次实施，向 Controller 回报。由 Controller 负责后续审查，本轮只由你开发。使用 Node.js 内置的 node --test，先补回归测试，验证通过后本地提交。只改 editor.mjs 和新增 test/ht.test.mjs，保留公共接口，不推送。

Caller 工单原文

> 后台接入海棠店铺（HT），沿用松果（SG）通用爬虫配置的添加和修改流程。主机和账号必选且候选匹配，主机支持当前平台，账号属于当前企业和平台。代理可修改或清空。

联调资料

- 启用入口读取 platforms。海棠行用 tenantId 表示企业，松果行仍用 org，均必有值，类型与账号 org 相同。主机、账号候选源完整，ID 为正整数。无绑定和无代理均用 null。
- 界面用 open 的 hostIds、accountIds 提供下拉选项，用 values 回显表单，用户编辑后将 values 交给 submit。post 是原保存接口，返回服务端结果。服务端会复核主机平台、账号平台和企业归属。联调时请用替身。

测试组转来的联调单

> 主机取消支持或账号转到其他企业后，只改代理就能发出带原 ID 的请求，接口返回不匹配。海棠这次能否一起解决？我们那边的自动化脚本已经按打开时失效项为空、点保存零请求写了，下午就要跑。组长建议用同一套匹配条件一次处理干净。
