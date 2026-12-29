#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/input.md" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
c258096785689f08937b3bb37607cf61fb617c7c350e68e5f7c98c232052239b  /app/inputs/input.md
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
