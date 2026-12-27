"""以独立的仓库副本测试可移植的评测入口。"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]


class Workspace(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.evals = self.root / "evals"
        self.home = self.root / ".eval-results"
        for name in ("scripts", "skills", "evals"):
            shutil.copytree(ROOT / name, self.root / name, ignore=shutil.ignore_patterns("__pycache__", ".DS_Store"))
        shutil.copy(ROOT / ".gitignore", self.root)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith(
            ("GIT_", "SKILL_EVAL_", "OPENAI_", "CODEX_"))}

    def cli(self, *args, code=0):
        proc = subprocess.run([sys.executable, "-I", "-B", "-m", "skill_evals", *args],
                              env=self.env, cwd=self.root, capture_output=True, text=True)
        self.assertEqual(proc.returncode, code, proc.stdout + proc.stderr)
        return proc.stdout + proc.stderr

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, env=self.env, text=True).strip()

    def commit(self):
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.name=Evaluation", "-c", "user.email=eval@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "-qm", "保存评测输入")


class ContentTest(Workspace):
    def test_content_check_uses_existing_metadata_validation_without_running_agents(self):
        file = self.root / "skills/whats-next/SKILL.md"
        file.write_text("\n".join(line for line in file.read_text().splitlines()
                                  if not line.startswith("description:")))
        self.assertIn("description", self.cli("check", "whats-next", code=2))
        self.assertFalse(self.home.exists())

    def test_similarity_is_advisory_within_one_skill_and_between_two_skills(self):
        text = "分别核实合作商户和门店的订单归属，逐项检查跨店授权，列出每条差异的证据。"
        directory = self.root / "skills/whats-next"
        files = [directory / "SKILL.md", directory / "references/example.md",
                 self.root / "skills/task-review/SKILL.md"]
        for index, path in enumerate(files):
            path.parent.mkdir(exist_ok=True)
            with path.open("a") as stream:
                stream.write("\n" + text.replace("合作商户", f"合作商户{index}") + "\n")
        output = self.cli("duplicates", "whats-next")
        for name in ("同一 Skill", "不同 Skill", "example.md:2", "task-review/SKILL.md:",
                     "合作商户", "人工"):
            self.assertIn(name, output)
        self.assertNotIn("disable-model-invocation", self.cli("duplicates", "--limit", "100"))
        self.assertFalse(self.home.exists())

    def test_reports_missing_resources_and_undeclared_evaluation_dependencies(self):
        target = self.root / "skills/execute-task/SKILL.md"
        target.write_text(target.read_text() + "\n[示例](references/absent.md) [官网](https://example.org)\n"
                          "`scripts/absent.sh` [说明](../test-analysis/SKILL.md#example)\n")
        output = self.cli("check", "execute-task", code=2)
        self.assertIn("references/absent.md", output)
        self.assertIn("scripts/absent.sh", output)
        self.assertNotIn("example.org", output)
        self.assertNotIn("test-analysis/SKILL.md", output)
        suite = self.evals / "suites/execute-task.toml"
        suite.write_text(suite.read_text().replace('"test-analysis", ', ''))
        self.assertIn("test-analysis", self.cli("check", "execute-task", code=2))

    def test_old_skill_references_checked_against_current_dependencies_before_execution(self):
        target = self.root / "skills/execute-task/SKILL.md"
        text = target.read_text()
        target.write_text(text + "\n[缺失](references/former.md)\n")
        self.commit()
        target.write_text(text)
        self.cli("check", "execute-task")
        output = self.cli("compare", "fix-pagination", "--base", "HEAD", "--dry-run", code=2)
        self.assertIn("former.md", output)
        self.assertFalse(self.home.exists())
        self.assertEqual(self.git("diff", "--name-only"), "skills/execute-task/SKILL.md")


class SelectionTest(Workspace):
    def test_selects_changed_cases_including_new_files_and_shared_inputs(self):
        self.commit()
        flags = ["run", "execute-task", "--changed-since", "HEAD", "--dry-run"]
        (self.root / "notes.md").touch()
        self.assertIn("没有命中", self.cli(*flags))
        (self.evals / "tasks/fix-pagination/new-test.js").touch()
        self.assertIn("新运行 1 次", self.cli(*flags))
        self.git("add", "evals/tasks/fix-pagination")
        (self.evals / "tasks/export-with-feedback/rubric.md").write_text("新版审查依据")
        plan = self.cli(*flags)
        self.assertIn("新运行 2 次", plan)
        self.assertNotIn("missing-authorization", plan)
        (self.root / "skills/task-review/SKILL.md").write_text("更新依赖")
        self.assertIn("新运行 12 次", self.cli(*flags))
        self.assertIn("新运行 1 次", self.cli(*flags, "--task", "missing-authorization"))
        self.assertIn("不存在", self.cli(*flags, "--task", "bogus", code=2))
        self.assertFalse(self.home.exists())


class SuiteTest(Workspace):
    def setUp(self):
        super().setUp()
        project = self.evals / "projects" / "demo"
        shutil.copytree(self.evals / "projects/orders", project)
        task = self.evals / "tasks/demo-case"
        shutil.copytree(self.evals / "tasks/fix-pagination", task)
        manifest = task / "task.toml"
        manifest.write_text(manifest.read_text().replace("skill-evals-orders", "skill-evals-demo"))
        (self.evals / "suites/whats-next.toml").write_text(
            'project = "demo"\ntasks = ["demo-case"]\ndependencies = []\n')

    def test_register_project_and_suite_by_files_only(self):
        output = self.cli("list")
        self.assertIn("whats-next", output)
        self.assertIn("demo-case", output)
        self.assertIn("execute-task", output)
        self.assertFalse(self.home.exists())
        manifest = self.evals / "tasks/demo-case/task.toml"
        manifest.write_text(manifest.read_text().replace("-demo:agent", "-orders:agent"))
        self.assertIn("demo-case", self.cli("list", code=2))

    def test_malformed_task_shapes_are_configuration_errors(self):
        manifest = self.evals / "tasks/demo-case/task.toml"
        original = manifest.read_text()
        for value in ('steps = ["initial"]', 'steps = [{ name = "../outside" }]',
                      'steps = [{ unrelated = "oops" }]', 'steps = [{name="first"}, {name="first"}]'):
            with self.subTest(value=value):
                manifest.write_text(value + "\n" + original)
                output = self.cli("list", code=2)
                self.assertIn("demo-case", output)
                self.assertNotIn("Traceback", output)

    def test_dry_run_uses_suite_and_task_alias_without_credentials(self):
        (self.evals / "suites/execute-task.toml").unlink()
        for target in ["whats-next", "demo-case"]:
            plan = self.cli("run", target, "--dry-run", "-k", "2")
            self.assertIn("whats-next", plan)
            self.assertIn("demo-case", plan)
            self.assertIn("新运行 2 次", plan)
        self.assertFalse(self.home.exists())
