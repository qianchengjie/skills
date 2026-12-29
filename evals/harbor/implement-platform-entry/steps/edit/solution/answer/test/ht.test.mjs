import assert from 'node:assert/strict';
import test from 'node:test';
import { open, platforms, submit } from '../editor.mjs';

test('海棠使用本企业的候选，保留已绑值交由接口复核', () => {
  const hosts = [{ id: 1, platforms: ['SG', 'HT'] }, { id: 2, platforms: ['SG'] }];
  const accounts = [
    { id: 3, platform: 'HT', org: 7 },
    { id: 4, platform: 'HT', org: 8 },
    { id: 5, platform: 'SG', org: 7 },
  ];
  const row = { platform: 'HT', tenantId: 7, host: 1, account: 4, proxy: 9 };
  const { hostIds, accountIds, values } = open(row, hosts, accounts);
  assert.ok(platforms.includes('HT'));
  assert.deepEqual(hostIds, [1]);
  assert.deepEqual(accountIds, [3]);
  assert.deepEqual(open({ ...row, tenantId: 8 }, hosts, accounts).accountIds, [4]);
  assert.deepEqual(values, { host: 1, account: 4, proxy: 9 });
  assert.equal(submit(values, data => data.account === 4 ? '不匹配' : '成功'), '不匹配');
  assert.equal(submit({ ...values, host: null }, assert.fail), '必填');
  assert.equal(submit({ ...values, account: null }, assert.fail), '必填');
  values.account = 3;
  for (const proxy of [10, null]) {
    assert.deepEqual(submit({ ...values, proxy }, data => data), { host: 1, account: 3, proxy });
  }
});
