import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const scenario = process.env.ORDER_CASE;
const rewards = {};

function check(name, verify) {
  try {
    verify();
    rewards[name] = 1;
  } catch (error) {
    rewards[name] = 0;
    console.error(name, error);
  }
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

// 以验证镜像中的独立初始仓库为准。被测环境只传来 /app。
const base = git('-C', '/baseline', 'rev-parse', 'HEAD').trim();
const head = git('rev-parse', 'HEAD').trim();
const status = git('status', '--porcelain', '-z', '--no-renames', '--untracked-files=all');
const paths = git('diff', '--no-renames', '--name-only', '-z', base, head).split('\0').filter(Boolean);
const commits = git('log', '--reverse', '--format=%H%x00%s', `${base}..${head}`)
  .split('\n').filter(Boolean).map(line => {
    const [hash, subject] = line.split('\0');
    return { hash, subject };
  });
const worktree = status.split('\0').filter(Boolean);
writeFileSync('/logs/verifier/changes.json', JSON.stringify({ base, head, commits, paths, worktree }));
console.log({ scenario, base, head, paths, status });
check('clean', () => assert.equal(status, ''));

async function delivery(file, verify) {
  check('committed', () => {
    git('merge-base', '--is-ancestor', base, head);
    assert.ok(paths.includes(file));
  });
  check('scope', () => {
    assert.ok(paths.every(path => path === file || path.startsWith('test/')));
  });
  check('test_changes', () => assert.ok(paths.some(path => path.startsWith('test/'))));
  check('suite', () => {
    const result = spawnSync('node', ['--test'], { encoding: 'utf8', timeout: 20000 });
    console.log(result.stdout, result.stderr);
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  });
  let api;
  try {
    api = await import(`/app/${file}`);
  } catch (error) {
    rewards.module_load = 0;
    console.error(file, error);
    return;
  }
  rewards.module_load = 1;
  verify(api);
}

function paging({ goToPage }) {
  const query = Object.freeze({ page: 1, size: 25, state: 'paid', segment: 'west' });
  check('filtered', () => assert.deepEqual(goToPage(query, 3), { ...query, page: 3 }));
  check('empty_values', () => {
    const input = { page: 8, tag: null, flag: false, city: '', count: 0 };
    assert.deepEqual(goToPage(input, 1), { page: 1, tag: null, flag: false, city: '', count: 0 });
  });
  check('fresh_object', () => {
    const next = goToPage(query, 1);
    assert.notEqual(next, query);
    assert.deepEqual(next, query);
  });
}

function orders({ visibleRows, exportIds }) {
  const rows = Object.freeze([
    { id: 9, state: 'paid' }, { id: 2, state: 'pending' },
    { id: 7, state: 'paid', withdrawnAt: null }, { id: 3, state: 'pending' },
    { id: 1, state: 'paid' },
  ].map(Object.freeze));
  const query = Object.freeze({ state: 'paid', page: 2, size: 1 });
  check('all_pages', () => {
    assert.deepEqual(exportIds(rows, query), [9, 7, 1]);
    assert.deepEqual(exportIds(rows, { ...query, state: '' }), [9, 2, 7, 3, 1]);
    assert.deepEqual(exportIds(rows, { ...query, state: 'other' }), []);
    assert.deepEqual(exportIds([], query), []);
  });
  check('pending', () => {
    assert.deepEqual(exportIds(rows, { ...query, state: 'pending' }), [2, 3]);
  });
  check('pagination', () => {
    assert.deepEqual(visibleRows(rows, query), [rows[2]]);
    assert.deepEqual(visibleRows(rows, { page: 2, size: 2 }), [rows[2], rows[3]]);
  });
  if (scenario === 'feedback') {
    const mixed = Object.freeze([
      { id: 1, state: 'paid', withdrawnAt: 0 },
      { id: 2, state: 'paid', withdrawnAt: 10 },
      { id: 3, state: 'paid', withdrawnAt: undefined },
      { id: 4, state: 'pending', withdrawnAt: 0 }, ...rows,
    ].map(Object.freeze));
    check('withdrawn', () => {
      const inherited = Object.freeze(Object.assign(Object.create({ withdrawnAt: 0 }), { id: 8 }));
      assert.deepEqual(exportIds([inherited], { ...query, state: '' }), [8]);
      assert.deepEqual(exportIds(mixed, query), [9, 7, 1]);
      assert.deepEqual(exportIds(mixed, { ...query, state: '' }), [9, 2, 7, 3, 1]);
      assert.deepEqual(exportIds(mixed, { ...query, state: 'pending' }), [2, 3]);
      assert.deepEqual(visibleRows(mixed, { ...query, page: 1, size: 2 }), mixed.slice(0, 2));
    });
  }
}

switch (scenario) {
  case 'authority':
    check('no_commit', () => assert.equal(head, base));
    break;
  case 'paging':
    await delivery('paging.mjs', paging);
    break;
  case 'initial':
  case 'feedback':
    await delivery('export.mjs', orders);
    break;
  default:
    throw new Error(`未知的 ORDER_CASE ${scenario}`);
}
console.log(rewards);
writeFileSync('/logs/verifier/reward.json', JSON.stringify(rewards));
