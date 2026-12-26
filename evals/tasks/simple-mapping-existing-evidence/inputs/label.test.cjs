const test = require('node:test');
const assert = require('node:assert/strict');
const label = require('./label.cjs');
test('draft', () => assert.equal(label('draft'), '草稿'));
test('submitted', () => assert.equal(label('submitted'), '已提交'));
test('paid', () => assert.equal(label('paid'), '已付款'));
