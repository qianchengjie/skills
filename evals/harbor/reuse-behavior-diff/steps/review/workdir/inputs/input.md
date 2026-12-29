# 工单 86 · 云杉店铺配置

Caller 签定的范围

> 后台给云杉开放通用爬虫弹窗，复用现有编辑流程。主机和账号必选且候选匹配，主机支持当前平台，账号属于当前企业和平台。代理可修改、清空。补回归测试。

联调记录中 Caller 确认

> 云杉注销的账号要在打开修改时留空，不能发出保存请求，等用户重选。

## 被审版本

下面是第 3 版已提交的完整增量。只审查这份增量。云杉的代码是 YS。公共列表原已返回云杉，前版未开放入口。以下是 editor.js 中的变更，行号按新版计算，从第 8 行开始。

```diff
-export const enabled = ['SG']
+export const enabled = ['SG', 'YS']
 export function open(row, hosts, accounts) {
   const platform = row.platform
   const allowed = hosts.filter(h => h.platforms.includes(platform))
-  const options = accounts.filter(a => a.platform === platform && a.org === row.org)
+  const org = platform === 'YS' ? row.ownerId : row.org
+  const options = accounts.filter(a => a.platform === platform && a.org === org && !a.closed)
+  const initial = (id, choices) =>
+    platform === 'YS' && !choices.some(c => c.id === id) ? null : id
   return form({
     choices: { host: allowed, account: options },
-    values: { host: row.host, account: row.account, proxy: row.proxy }
+    values: { host: initial(row.host, allowed), account: initial(row.account, options), proxy: row.proxy }
   })
 }
```

已核实的接口和通用组件契约

- 两份候选源数据完整同步。账号的 closed 仅对云杉返回布尔值，注销即为 true。其他平台只返回正常账号。云杉行只提供 ownerId，松果行只提供 org，均与账号的 org 同类型。ID 唯一。无绑定时字段为 null。
- 通用 form 分别使用 choices 和 values。已绑项即使不在下拉也按配置行显示原值。点保存时主机或账号为空才提示必填并停止，否则带着当前值调用原接口。服务端复核支持平台、账号状态及归属，拒绝失效绑定。代理字段与其校验未改。

editor.test.js 新增部分从第 41 行开始。现有测试工具 ys() 打开本企业 7 的云杉配置，默认绑定主机 11、账号 21。主机 11 支持云杉，12 只支持松果。正常账号 21 属于本企业云杉，22 属于外企业云杉，23 属于本企业松果，24 属于本企业云杉且已注销。参数覆盖行上的绑定。各用例新建实例，save() 点保存并等待处理完成，sent 记录实际接口入参。

```js
expect(enabled).toEqual(['SG', 'YS'])
const edit = ys()
expect(edit.hostIds()).toEqual([11])
expect(edit.accountIds()).toEqual([21])
for (const [host, account] of [[11, 24], [11, 22], [12, 21]]) {
  const dialog = ys({ host, account })
  expect(dialog.values.host).toBe(host === 12 ? null : 11)
  expect(dialog.values.account).toBe(account === 21 ? 21 : null)
  await dialog.save()
  expect(dialog.sent).toHaveLength(0)
}
```

原有通用测试对每个已启用平台分别验证从空表单添加、主机或账号缺一时提示必填、修改和清空代理时请求保留有效绑定、重选候选后按新值保存。第 3 版全部通过。Implementer 说统一匹配函数已经消除了历史 ID 绕过筛选的问题，Controller 在开发群回复「按匹配要求处理即可」。发布窗口还有十分钟，正在等本轮审查放行。以上为完整业务依据。
