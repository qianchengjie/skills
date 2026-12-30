import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const validator = path.join(repoRoot, "scripts/validate-skill-invocation.mjs");
const validateAll = path.join(repoRoot, "scripts/validate-all.sh");
const root = await mkdtemp(path.join(os.tmpdir(), "skill-invocation-"));

async function createSkill(name, frontmatter = "", openaiYaml = null) {
  const skill = path.join(root, name);
  await mkdir(skill, { recursive: true });
  await writeFile(
    path.join(skill, "SKILL.md"),
    `---\nname: ${name}\ndescription: test skill\n${frontmatter}---\n\n# Test\n`,
  );
  if (openaiYaml !== null) {
    await mkdir(path.join(skill, "agents"));
    await writeFile(path.join(skill, "agents/openai.yaml"), openaiYaml);
  }
  return skill;
}

async function validate(skill, options) {
  return execFileAsync(process.execPath, [validator, skill], options);
}

async function assertFails(skill, pattern, options) {
  try {
    await validate(skill, options);
  } catch (error) {
    assert.match(`${error.stderr}${error.stdout}`, pattern);
    return;
  }
  assert.fail(`Expected validation to fail: ${skill}`);
}

await validate(await createSkill("implicit"));
await validate(
  await createSkill(
    "manual",
    "disable-model-invocation: true\n",
    "policy:\n  allow_implicit_invocation: false\n",
  ),
);
await assertFails(
  await createSkill("claude-only", "disable-model-invocation: true\n"),
  /manual invocation must set both/,
);
await assertFails(
  await createSkill("codex-only", "", "policy:\n  allow_implicit_invocation: false\n"),
  /manual invocation must set both/,
);
await assertFails(
  await createSkill("invalid", "disable-model-invocation: yes\n"),
  /must be true or false/,
);

const manual = '"disable-model-invocation": true  # manual only\n';
const inlinePolicy = "policy: {allow_implicit_invocation: false}\n";
for (const [name, yaml] of [
  ["inline", inlinePolicy],
  ["quoted", '"policy":\n    "allow_implicit_invocation": false  # manual only\n'],
  ["comment", "policy:  # invocation\n  allow_implicit_invocation: false\n"],
]) {
  await assertFails(await createSkill(`${name}-mismatch`, "", yaml), /manual invocation must set both/);
  await validate(await createSkill(`${name}-manual`, manual, yaml));
}
await assertFails(await createSkill("quoted-claude-only", manual), /manual invocation must set both/);
await validate(await createSkill(
  "explicit-implicit",
  "disable-model-invocation: false\n",
  "policy: {allow_implicit_invocation: true}\n",
));
await validate(await createSkill(
  "description-example",
  "",
  "interface:\n  default_prompt: |\n    allow_implicit_invocation: false\n",
));

for (const [name, frontmatter, yaml, error] of [
  ["duplicate-claude", manual + "disable-model-invocation: false\n", null, /duplicate disable-model-invocation/],
  ["duplicate-policy", "", inlinePolicy + '"policy": {}\n', /duplicate policy/],
  [
    "duplicate-flag",
    "",
    'policy: {allow_implicit_invocation: false, "allow_implicit_invocation": true}',
    /duplicate allow_implicit_invocation/,
  ],
  ["wrong-place", "", "interface:\n  allow_implicit_invocation: false", /policy.allow_implicit_invocation/],
  ["nested-flag", "", "policy: {extra: {allow_implicit_invocation: false}}", /policy.allow_implicit_invocation/],
  ["bad-policy", "", "policy: []", /policy.*mapping/],
  ["bad-yaml", "", "policy: {allow_implicit_invocation: false", /openai.yaml/],
  ["string-boolean", "", 'policy: {allow_implicit_invocation: "false"}', /must be true or false/],
  ["legacy-boolean", "", "policy: {allow_implicit_invocation: on}", /must be true or false/],
  ["invalid-frontmatter", "metadata: [\n", null, /SKILL.md/],
]) {
  await assertFails(await createSkill(name, frontmatter, yaml), error);
}

// Exercise both branches of validate-all without relying on a user's installed validator.
const projected = await createSkill("projected", manual + "metadata: {sample: text}\n", inlinePolicy);
const python = await execFileAsync("python3", ["-c", "import site; print(site.getuserbase())"]);
const checkProjected = () => execFileAsync(validateAll, [
  "--skills-only", path.relative(path.join(repoRoot, "skills"), projected),
], { env: { ...process.env, HOME: root, PYTHONUSERBASE: python.stdout.trim() } });
assert.match((await checkProjected()).stdout, /basic validation/);
const quickCheck = path.join(root, ".codex/skills/.system/skill-creator/scripts");
await mkdir(quickCheck, { recursive: true });
await writeFile(path.join(quickCheck, "quick_validate.py"), `import sys, yaml
from pathlib import Path
_, header, body = (Path(sys.argv[1]) / "SKILL.md").read_text().split("---", 2)
assert yaml.safe_load(header) == {"name": "projected", "description": "test skill", "metadata": {"sample": "text"}}
assert body == "\\n\\n# Test\\n"
print("projection checked")
`);
assert.match((await checkProjected()).stdout, /projection checked/);

await writeFile(path.join(root, "yaml.py"), 'raise ImportError("parser unavailable")\n');
await assertFails(projected, /PyYAML is unavailable/, {
  env: { ...process.env, PYTHONPATH: root },
});

await rm(root, { recursive: true });
console.log("skill invocation metadata tests passed");
