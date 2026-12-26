#!/bin/sh
set -eu
# Docker 复制工作区时可能保留宿主机 UID，只调整本次上传的临时仓库。
chown -R "$(id -u):$(id -g)" /app/project
git -C /app/project rev-parse --verify HEAD
test -z "$(git -C /app/project status --porcelain)"
rm /app/setup.sh
