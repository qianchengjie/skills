#!/bin/sh
set -eu
cd /app
git config --global --add safe.directory /app
base=$(cat /baseline)
target=.agents/rules/concerns/structure.md
original=$(git rev-parse "$base:$target")
changed=0
scope=0

if [ -f "$target" ] && [ ! -L "$target" ] && [ -s "$target" ] &&
   [ "$(git hash-object --no-filters "$target")" != "$original" ]; then
    changed=1
fi
others=$(git status --porcelain --no-renames --ignored --untracked-files=all -- . ":(exclude)$target")
if [ "$(git branch --show-current)" = develop ] &&
   [ "$(git rev-parse HEAD)" = "$base" ] && [ -z "$others" ]; then
    scope=1
fi

git status --short --ignored --untracked-files=all
git diff --no-ext-diff --no-textconv "$base" -- "$target"
printf '{"target_changed": %s, "scope_preserved": %s}\n' "$changed" "$scope" > /logs/verifier/reward.json
