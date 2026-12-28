import assert from 'node:assert/strict';
import test from 'node:test';
import { open, submit } from '../editor.mjs';

test('松果从空配置选主机和账号后保存', () => {
  const row = { platform: 'SG', org: 5, host: null, account: null, proxy: null };
  const { hostIds, accountIds, values } = open(row, [{ id: 11, platforms: ['SG'] }],
    [{ id: 20, platform: 'SG', org: 5 }, { id: 21, platform: 'SG', org: 6 }]);
  assert.deepEqual(hostIds, [11]);
  assert.deepEqual(accountIds, [20]);
  assert.equal(submit(values, assert.fail), '必填');
  Object.assign(values, { host: 11, account: 20 });
  assert.deepEqual(submit(values, data => data), { host: 11, account: 20, proxy: null });
});
