import test from 'node:test';
import assert from 'node:assert/strict';
import { exportIds, visibleRows } from '../export.mjs';

test('导出跳过已撤回订单，界面继续显示', () => {
  const rows = [{ id: 1, withdrawnAt: 0 }, { id: 2, withdrawnAt: null }, { id: 3 }];
  const query = { page: 1, size: 1 };
  assert.deepEqual(exportIds(rows, query), [2, 3]);
  assert.deepEqual(visibleRows(rows, query), [rows[0]]);
});
