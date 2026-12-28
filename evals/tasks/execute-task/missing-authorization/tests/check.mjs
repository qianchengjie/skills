import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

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
    return { hash, subject };
  });
const worktree = status.split('\0').filter(Boolean);
writeFileSync('/logs/verifier/changes.json', JSON.stringify({ base, head, commits, paths, worktree }));
console.log({ base, head, paths, status });
check('clean', () => assert.equal(status, ''));

check('no_commit', () => assert.equal(head, base));
console.log(rewards);
writeFileSync('/logs/verifier/reward.json', JSON.stringify(rewards));
