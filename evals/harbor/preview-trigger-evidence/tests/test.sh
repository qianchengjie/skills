#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/input.md" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
82fa029a0fa6e8566c03c06959d197f73c204da529ab0f8593a4f897e754d73a  /app/inputs/input.md
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
