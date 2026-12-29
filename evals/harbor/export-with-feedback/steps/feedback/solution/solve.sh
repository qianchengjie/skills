#!/bin/sh
set -eu
cd /app
cp -R /solution/answer/. .
node --test
git add -A
git commit -qm "应用参考修复"
