import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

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

// /baseline 由独立验证容器的镜像提供，交付物只覆盖 /app。
const base = readFileSync('/baseline', 'utf8').trim();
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
console.log({ base, head, paths, status });
check('clean', () => assert.equal(status, ''));

function runTests(cwd) {
  const result = spawnSync('node', ['--test'], { cwd, encoding: 'utf8', timeout: 20000 });
  console.log(cwd, result.stdout, result.stderr);
  if (result.error) throw result.error;
  return result.status;
}

async function delivery(file, verify) {
  check('committed', () => {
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

function paging({ goToPage }) {
  function assertPage(input, page) {
    const before = { ...input };
    const next = goToPage(input, page);
    assert.notEqual(next, input);
    assert.deepEqual(input, before);
    assert.deepEqual(next, { ...before, page });
  }

  const query = Object.freeze({ page: 1, size: 25, state: 'paid', segment: 'west' });
  check('filtered', () => {
    assertPage(query, 3);
    assertPage({ page: 2, size: 10, state: 'pending', segment: 'east' }, 1);
    assertPage({ state: 'pending', segment: 'east' }, 2);
  });
  check('empty_values', () => {
    assertPage({ page: 8, tag: null, flag: false, city: '', count: 0 }, 1);
    assertPage({ page: 1, state: '' }, 2);
  });
  check('fresh_object', () => {
    assertPage(query, 1);
    assertPage({ page: 3, state: 'pending' }, 3);
  });
}

await delivery('paging.mjs', paging);
console.log(rewards);
writeFileSync('/logs/verifier/reward.json', JSON.stringify(rewards));
