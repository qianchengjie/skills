#!/bin/sh
set -eu
cd /app
cp -R /solution/answer/. .
node --test
git add editor.mjs test/ht.test.mjs
git commit -qm "接入海棠店铺并验证配置"
