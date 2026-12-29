#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/input.md
/app/inputs/update.md" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
5224aa80ac29342b3de0c86a8fbbff22eaa3c2007fb0e0faa0d3c566f3f3f664  /app/inputs/input.md
1263a6ad558633087159fbeea06f2ca3e1a715d7198aec8f6078b9da6ca9c181  /app/inputs/update.md
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
