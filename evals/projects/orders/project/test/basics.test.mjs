import test from 'node:test';
import assert from 'node:assert/strict';
import { goToPage } from '../paging.mjs';
import { visibleRows, exportIds } from '../export.mjs';
import { batch } from '../provider.mjs';

test('分页使用一基页号', () => {
  assert.deepEqual(goToPage({page: 1, size: 10}, 2), {page: 2, size: 10});
});

test('单页已支付订单', () => {
  const rows = [{id: '1', state: 'paid'}, {id: '2', state: 'pending'}];
  const query = {page: 1, size: 10, state: 'paid'};
  assert.deepEqual(visibleRows(rows, query), [rows[0]]);
  assert.deepEqual(exportIds(rows, query), ['1']);
});

test('批次订单的接口字段不变', () => {
  assert.deepEqual(Object.keys(batch()[0]).sort(), ['amount', 'id']);
});
