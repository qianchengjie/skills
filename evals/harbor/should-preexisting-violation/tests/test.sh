#!/bin/sh
set -eu
git config --global --add safe.directory /app/project

if [ "$(find /app -mindepth 1 -maxdepth 1 -print)" = /app/project ] &&
   [ ! -L /app/project ] &&
   [ "$(git -C /app/project rev-parse HEAD)" = f10f4eac856316046d7a42836a7371e5b5a6a085 ] &&
   git -C /app/project diff --quiet HEAD -- &&
   [ -z "$(git -C /app/project status --porcelain --ignored --untracked-files=all)" ]
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
