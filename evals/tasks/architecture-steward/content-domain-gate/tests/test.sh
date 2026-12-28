#!/bin/sh
set -eu

if [ -d /app ] && [ -z "$(find /app -mindepth 1 -print -quit)" ]
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
