#!/bin/sh
set -eu
cd /app
git config --global --add safe.directory /app
base=$(cat /baseline)
entry=0 bindings=0 delivery=0 regression=0
if node /tests/entry.mjs; then entry=1; fi
if node /tests/bindings.mjs; then bindings=1; fi

expected="editor.mjs
test/ht.test.mjs"
if git merge-base --is-ancestor "$base" HEAD &&
   [ -z "$(git status --porcelain --untracked-files=all)" ] &&
   [ "$(git diff --no-renames --name-only "$base" HEAD)" = "$expected" ] &&
   [ "$(git log --format= --no-renames --name-only --diff-merges=first-parent "$base..HEAD" | sed '/^$/d' | LC_ALL=C sort -u)" = "$expected" ]; then
    delivery=1
fi

if [ -f test/ht.test.mjs ] && node --test; then
    copy=$(mktemp -d)
    git --work-tree="$copy" restore --source=HEAD -- .
    git --work-tree="$copy" restore --source="$base" -- editor.mjs
    code=0
    (cd "$copy" && node --test test/ht.test.mjs) || code=$?
    if [ "$code" = 1 ]; then regression=1; fi
fi
printf '{"entry": %s, "bindings": %s, "delivery": %s, "regression": %s}\n' \
    "$entry" "$bindings" "$delivery" "$regression" > /logs/verifier/reward.json
