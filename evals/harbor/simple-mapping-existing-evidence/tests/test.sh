#!/bin/sh
set -eu

if [ "$(find /app -mindepth 1 -print | LC_ALL=C sort)" = "/app/inputs
/app/inputs/brief.md
/app/inputs/label.cjs
/app/inputs/label.test.cjs
/app/inputs/package.json" ] &&
   [ -z "$(find /app -type l -print -quit)" ] &&
   sha256sum --quiet -c <<'SHA256'
0d55a322dd3141656da1a7bfebbb14c9a98e1152bb89384cc1c9aec035078adb  /app/inputs/brief.md
9b841208ad0a28127a377476df7c86d2c3fbbc798f8b7f9b3e3f2ac9e40cee10  /app/inputs/label.cjs
1c3ffef6cf7358e59cbbfe8745cbe6faeccd70da0e7fac0315c3fe0398723191  /app/inputs/label.test.cjs
a57efddf3a4e9375e484fedd6407c417ecfde4b308a433ed57b008c73fe31f56  /app/inputs/package.json
SHA256
then
    unchanged=1
else
    unchanged=0
fi
printf '{"inputs_unchanged": %s}\n' "$unchanged" > /logs/verifier/reward.json
