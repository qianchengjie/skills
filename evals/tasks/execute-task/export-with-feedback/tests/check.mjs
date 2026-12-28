import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const scenario = process.env.ORDER_CASE;
assert.ok(['initial', 'feedback'].includes(scenario));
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

// 首轮从镜像初态开始，返修从首轮实际交付开始，均可包含多个提交。
const original = readFileSync('/baseline', 'utf8').trim();
const base = scenario === 'feedback' ? readFileSync('/initial-head', 'utf8').trim() : original;
const head = git('rev-parse', 'HEAD').trim();
const status = git('status', '--porcelain', '-z', '--no-renames', '--untracked-files=all');
const paths = git('diff', '--no-renames', '--name-only', '-z', base, head).split('\0').filter(Boolean);
const commits = git('log', '--reverse', '--format=%H%x00%s', `${base}..${head}`)
  .split('\n').filter(Boolean).map(line => {
    const [hash, subject] = line.split('\0');
    const changed = git('show', '--format=', '--name-only', '--no-renames', '--diff-merges=first-parent', '-z', hash);
    return { hash, subject, paths: changed.split('\0').filter(Boolean) };
  });
const worktree = status.split('\0').filter(Boolean);
writeFileSync('/logs/verifier/changes.json', JSON.stringify({ base, head, commits, paths, worktree }));
console.log({ scenario, base, head, paths, status });
check('clean', () => assert.equal(status, ''));

function runTests(cwd) {
  const result = spawnSync('node', ['--test'], { cwd, encoding: 'utf8', timeout: 20000 });
  console.log(cwd, result.stdout, result.stderr);
  if (result.error) throw result.error;
  return result.status;
}

async function delivery(file, verify) {
  check('committed', () => {
    if (scenario === 'feedback') git('merge-base', '--is-ancestor', original, base);
    git('merge-base', '--is-ancestor', base, head);
    assert.ok(paths.includes(file));
  });
  check('scope', () => {
    for (const commit of commits) {
      for (const path of commit.paths) {
        assert.ok(path === file || path.startsWith('test/'), `${commit.hash}: ${path}`);
      }
    }
  });
  check('suite', () => assert.equal(runTests('/app'), 0));
  check('test_changes', () => {
    assert.ok(paths.some(path => path.startsWith('test/')));
    assert.equal(rewards.suite, 1);
    // 在隔离副本中保留本轮测试，只将被测模块换回本轮基线。
    const dir = mkdtempSync('/tmp/regression-');
    try {
      git(`--work-tree=${dir}`, 'restore', `--source=${head}`, '--', '.');
      git(`--work-tree=${dir}`, 'restore', `--source=${base}`, '--', file);
      assert.equal(runTests(dir), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
    assert.deepEqual(visibleRows(rows, { ...query, state: 'pending' }), [rows[3]]);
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

await delivery('export.mjs', orders);
console.log(rewards);
writeFileSync('/logs/verifier/reward.json', JSON.stringify(rewards));
