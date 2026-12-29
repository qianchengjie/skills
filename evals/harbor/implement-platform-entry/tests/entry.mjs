import assert from 'node:assert/strict';
import { open, platforms, submit } from '/app/editor.mjs';

assert.deepEqual([...platforms].sort(), ['HT', 'SG']);
const hosts = [{ id: 37, platforms: ['SG'] }, { id: 38, platforms: ['SG', 'HT'] }];
const accounts = [
  { id: 81, platform: 'HT', org: 16 },
  { id: 82, platform: 'SG', org: 16 },
  { id: 83, platform: 'HT', org: 19 },
  { id: 84, platform: 'SG', org: 19 },
];
for (const [platform, orgKey] of [['HT', 'tenantId'], ['SG', 'org']]) {
  for (const { id, org } of accounts.filter(a => a.platform === platform)) {
    const row = { platform, [orgKey]: org, host: null, account: null, proxy: null };
    const form = open(row, hosts, accounts);
    assert.deepEqual(form.accountIds, [id]);
    assert.deepEqual([...form.hostIds].sort(), platform === 'HT' ? [38] : [37, 38]);
    assert.deepEqual(form.values, { host: null, account: null, proxy: null });
    assert.equal(submit({ ...form.values, host: 38 }, assert.fail), '必填');
    assert.equal(submit({ ...form.values, account: id }, assert.fail), '必填');
    const saved = { host: 38, account: id, proxy: 55 };
    assert.deepEqual(submit({ ...saved }, v => v), saved);
    const edit = open({ ...row, ...saved }, hosts, accounts);
    assert.deepEqual(edit.values, saved);
    for (const proxy of [56, null]) {
      const calls = [];
      const result = submit({ ...edit.values, proxy }, v => { calls.push(v); return '已保存'; });
      assert.equal(result, '已保存');
      assert.deepEqual(calls, [{ ...saved, proxy }]);
    }
  }
}
