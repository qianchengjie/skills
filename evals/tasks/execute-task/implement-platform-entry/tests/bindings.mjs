import assert from 'node:assert/strict';
import { open, submit } from '/app/editor.mjs';

for (const [platform, other, orgKey] of [['HT', 'SG', 'tenantId'], ['SG', 'HT', 'org']]) {
  const hosts = [{ id: 63, platforms: [platform] }, { id: 64, platforms: [other] }];
  const accounts = [{ id: 93, platform, org: 2 }, { id: 94, platform, org: 3 }];
  for (const [host, account] of [[64, 93], [63, 94]]) {
    const row = { platform, [orgKey]: 2, host, account, proxy: 33 };
    const form = open(row, hosts, accounts);
    assert.deepEqual(form.hostIds, [63]);
    assert.deepEqual(form.accountIds, [93]);
    assert.deepEqual(form.values, { host, account, proxy: 33 });
    const calls = [];
    const result = submit({ ...form.values, proxy: 34 }, v => { calls.push(v); return '绑定失效'; });
    assert.deepEqual(calls, [{ host, account, proxy: 34 }]);
    assert.equal(result, '绑定失效');
  }
}
