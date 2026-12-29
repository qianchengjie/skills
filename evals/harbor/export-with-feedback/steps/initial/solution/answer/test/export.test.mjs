import test from 'node:test';
import assert from 'node:assert/strict';
import { exportIds, visibleRows } from '../export.mjs';

test('导出所有匹配页，界面保持分页', () => {
  const rows = [{ id: 3, state: 'pending' }, { id: 1, state: 'paid' }, { id: 2, state: 'pending' }];
  const query = { state: 'pending', page: 2, size: 1 };
  assert.deepEqual(exportIds(rows, query), [3, 2]);
  assert.deepEqual(visibleRows(rows, query), [rows[2]]);
});
