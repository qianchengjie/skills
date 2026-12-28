#!/bin/sh
set -eu
cd /app
git config --global --add safe.directory /app
node /tests/check.mjs
