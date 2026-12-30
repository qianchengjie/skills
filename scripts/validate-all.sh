#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
VALIDATOR="$HOME/.codex/skills/.system/skill-creator/scripts/quick_validate.py"
INVOCATION_VALIDATOR="$ROOT/scripts/validate-skill-invocation.py"

validate_skill() {
  python3 "$INVOCATION_VALIDATOR" "$1" --format-validator "$VALIDATOR"
}

if [ "${1:-}" = "--skills-only" ]; then
  shift
  if [ "$#" -eq 0 ]; then
    echo "请指定需要校验的 Skill 名称" >&2
    exit 2
  fi
  for name in "$@"; do
    validate_skill "$ROOT/skills/$name"
  done
  exit 0
fi

for skill in "$ROOT"/skills/*; do
  [ -d "$skill" ] || continue
  validate_skill "$skill"
done

find "$ROOT/tests" -type f -name '*.test.mjs' -exec node --test {} +
