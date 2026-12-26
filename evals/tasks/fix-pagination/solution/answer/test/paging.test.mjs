import test from 'node:test';
import assert from 'node:assert/strict';
import { goToPage } from '../paging.mjs';

test('翻页保留筛选条件', () => {
  const query = Object.freeze({ page: 1, state: 'paid', label: '' });
  assert.deepEqual(goToPage(query, 2), { ...query, page: 2 });
});
