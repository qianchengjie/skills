"""Check invocation settings and project the same metadata for quick_validate."""

import argparse
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import yaml
except ImportError:
    sys.exit("Cannot verify invocation policy: PyYAML is unavailable to python3")


DISABLE = "disable-model-invocation"
ALLOW = "allow_implicit_invocation"


class MetadataLoader(yaml.SafeLoader):
    """Check duplicates and literal booleans before YAML conversion loses them."""

    def __init__(self, text, flag):
        super().__init__(text)
        self.flag = flag
        self.seen_flag = False

    def construct_mapping(self, node, deep=False):
        self.flatten_mapping(node)
        result = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=deep)
            if not isinstance(key, str):
                raise ValueError("expected string keys in metadata")
            if key in result or (key == self.flag and self.seen_flag):
                raise ValueError(f"duplicate {key}")
            if key == self.flag:
                self.seen_flag = True
                if (value_node.tag != "tag:yaml.org,2002:bool"
                        or value_node.value not in ("true", "false")):
                    raise ValueError(f"{key} must be true or false")
            result[key] = self.construct_object(value_node, deep=deep)
        return result


def read_mapping(text, source, flag, section=None):
    loader = MetadataLoader(text, flag)
    try:
        data = loader.get_single_data()
        if not isinstance(data, dict):
            raise ValueError("expected a YAML mapping")
        settings = data if section is None else data.get(section, {})
        if not isinstance(settings, dict):
            raise ValueError(f"{section} must be a mapping")
        if loader.seen_flag and flag not in settings:
            expected = f"{section}.{flag}" if section else f"top-level {flag}"
            raise ValueError(f"expected {expected}")
        return settings
    except (yaml.YAMLError, ValueError) as error:
        raise ValueError(f"{source}: {error}") from error
    finally:
        loader.dispose()


def read_skill(skill):
    source = skill / "SKILL.md"
    lines = source.read_text(encoding="utf-8").splitlines(keepends=True)
    if not lines or lines[0] != "---\n":
        raise ValueError(f"{source}: missing YAML frontmatter start")
    for index, line in enumerate(lines[1:], 1):
        if line.rstrip("\n") == "---":
            metadata = read_mapping("".join(lines[1:index]), source, DISABLE)
            return metadata, "".join(lines[index + 1:])
    raise ValueError(f"{source}: missing YAML frontmatter end")


def read_codex_policy(source):
    try:
        text = source.read_text(encoding="utf-8")
    except FileNotFoundError:
        return True
    policy = read_mapping(text, source, ALLOW, section="policy")
    return policy.get(ALLOW, True)


def check_format(skill, metadata, body, validator):
    if not validator.is_file():
        if metadata.get("name") != skill.name:
            raise ValueError(f"{skill}/SKILL.md: name must be '{skill.name}'")
        if not isinstance(metadata.get("description"), str) or not metadata["description"].strip():
            raise ValueError(f"{skill}/SKILL.md: missing description")
        print(f"{skill}: ok (basic validation, quick_validate.py unavailable)")
        return

    with tempfile.TemporaryDirectory() as directory:
        projected = Path(directory) / skill.name
        projected.mkdir()
        with (projected / "SKILL.md").open("w", encoding="utf-8") as stream:
            stream.write("---\n")
            yaml.safe_dump(metadata, stream, allow_unicode=True, sort_keys=False)
            stream.write("---\n")
            stream.write(body)
        result = subprocess.run([sys.executable, validator, projected])
        if result.returncode:
            sys.exit(result.returncode)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("skill", type=Path)
    parser.add_argument("--format-validator", type=Path)
    args = parser.parse_args()
    metadata, body = read_skill(args.skill)
    claude_manual = metadata.pop(DISABLE, False)
    codex_manual = not read_codex_policy(args.skill / "agents/openai.yaml")
    if claude_manual != codex_manual:
        raise ValueError(
            f"{args.skill}: manual invocation must set both {DISABLE}: true and policy.{ALLOW}: false"
        )
    print(f"{args.skill}: invocation policy ok", flush=True)
    if args.format_validator:
        check_format(args.skill, metadata, body, args.format_validator)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(str(error))
