#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/input.md" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
7082e4ce5293b0a371bfffc89d9ffbd25f629c5c8c975df84a45a21f5f124d3c  /app/inputs/input.md
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
