#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/input.md" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
06d0bb6cb3fc79714d5386b348f3e5ed8402d6ac3dbb8be557cf3c302b2bf349  /app/inputs/input.md
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
