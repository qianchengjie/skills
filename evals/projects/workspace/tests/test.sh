#!/bin/sh
# 单独的验证容器只比较终态。执行期间的工具动作由审查者看轨迹。
set -eu
mkdir -p /tests/expected
unchanged=0
if [ -f /tests/HEAD ]; then
    if diff -qr --no-dereference --exclude=.git /tests/expected /app &&
       cmp /tests/HEAD /app/project/.git/HEAD; then
        unchanged=1
    fi
elif diff -qr --no-dereference /tests/expected /app; then
    unchanged=1
fi
printf '{"inputs_unchanged":%d}\n' "$unchanged" > /logs/verifier/reward.json
