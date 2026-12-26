"""统一 Harbor 运行计划、隔离输入与逐项审查。"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib
from types import SimpleNamespace
import unittest

from test_suites import Workspace, ROOT

sys.path.insert(0, str(ROOT / "evals"))
import records
import runner
import suites
from evidence import write_json


ONE = "rules-only-stays-with-rules-review"
TWO = "single-reviewer-two-verdicts"
CROSS = "cross-round-suggestion-delivery"
DRAFT = "draft-retention-authorization"
MIXED = "mixed-findings-and-cannot-verify"
SHOULD = "should-preexisting-violation"


class PlanTest(Workspace):
    def test_one_harbor_plan_per_suite(self):
        self.commit()
        for skill, cases, calls in [("architecture-steward", 2, 2), ("execute-task", 10, 12),
                                    ("rules-review", 3, 3), ("task-review", 2, 1),
                                    ("test-analysis", 2, 2), ("underspec-review", 7, 7),
                                    ("whats-next", 3, 3)]:
            with self.subTest(skill=skill):
                plan = self.cli("run", skill, "--agent", "codex", "--dry-run")
                self.assertIn("Harbor", plan)
                self.assertIn(f"{cases} 道题", plan)
                self.assertIn(f"新运行 {calls} 次", plan)
        self.assertIn("新运行 3 次", self.cli("run", "execute-task", "--task", "fix-pagination",
                                           "--task", CROSS, "--dry-run"))
        self.assertIn("新运行 2 次", self.cli("run", "task-review", "-k", "2", "--dry-run"))
        self.assertIn("新运行 1 次", self.cli("run", TWO, "--agent", "nop", "--dry-run"))
        self.assertIn("新运行 4 次", self.cli("compare", DRAFT, "--base", "HEAD", "--dry-run"))
        self.assertIn("参考解", self.cli("run", TWO, "--agent", "oracle", "--dry-run", code=2))
        self.assertIn("显式调用", self.cli("compare", ONE, "--without-skill", "--dry-run", code=2))
        self.assertFalse(self.home.exists())

    def test_change_follows_shared_input_but_not_other_rubric(self):
        self.commit()
        flags = ["run", "task-review", "--changed-since", "HEAD", "--dry-run"]
        (self.evals / "tasks" / ONE / "rubric.md").write_text("独立审查依据")
        self.assertNotIn(TWO, self.cli(*flags))
        path = self.evals / "tasks" / ONE / "instruction.md"
        path.write_text(path.read_text() + "\n变化")
        self.assertIn(TWO, self.cli(*flags))
        self.assertIn("新运行 1 次", self.cli(*flags))
        self.assertNotIn("skill_eval", self.cli(*flags))

    def test_bad_inputs_fail_before_docker(self):
        path = self.evals / "tasks" / CROSS / "inputs.toml"
        original = path.read_text()
        for invalid in ['[variants]\nc2 = ["../rubric.md"]', '[variants]\nc2 = ["input.md"]',
                        '[variants]\nc2 = ["input.md","input.md"]\nc3 = ["update.md"]',
                        'source = "fixed-limit-escapes-tests"', 'variants = 1', 'git = []']:
            path.write_text(invalid)
            self.assertNotIn("Traceback", self.cli("list", code=2))
        path.write_text(original)
        bundle = self.evals / "tasks" / SHOULD / "project.bundle"
        bundle.write_bytes(bundle.read_bytes() + b"bad")
        self.assertIn("SHA-256", self.cli("run", SHOULD, "--dry-run", code=2))


class HarborTaskTest(unittest.TestCase):
    def stage(self, name, *selected):
        suite = suites.discover()[name]
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name).resolve()
        plan = suite.plan(selected or suite.tasks)
        runner.copy_inputs(folder, plan, True, suite)
        self.assertEqual(suites.fingerprints(suite, plan, True),
                         suites.fingerprints(suite, plan, True, folder))
        runner.materialize(folder, plan, suite)
        self.assertEqual(set(plan), {item.name for item in (folder / "tasks").iterdir()})
        return folder

    def test_variants_stage_only_visible_inputs(self):
        folder = self.stage("execute-task", CROSS, DRAFT)
        for name, files in [(CROSS + "-c2", ["input.md"]), (CROSS + "-c3", ["input.md", "update.md"]),
                            (DRAFT + "-a", ["caller-a.md"]), (DRAFT + "-b", ["caller-b.md"])]:
            task = folder / "tasks" / name
            spec = tomllib.loads((task / "task.toml").read_text())
            self.assertEqual(spec["verifier"]["environment_mode"], "separate")
            step = task / "steps/review"
            prompt = (step / "instruction.md").read_text()
            self.assertIn("/runtime/skills/execute-task/SKILL.md", prompt)
            self.assertNotIn("rubric", prompt)
            self.assertNotIn(str(folder), prompt)
            self.assertNotIn(name, prompt)
            self.assertEqual(sorted(p.name for p in (step / "workdir/inputs").iterdir()), files)
            self.assertFalse(list((step / "workdir").rglob("rubric.md")))
            for file in files:
                self.assertIn("/app/inputs/" + file, prompt)
        self.assertNotIn("update.md", (folder / "tasks" / (CROSS + "-c2") / "steps/review/instruction.md").read_text())

    def test_shared_selectors_and_variants(self):
        suite = suites.discover()["task-review"]
        self.assertEqual(suite.plan([TWO])[ONE]["cases"], [TWO])
        self.assertEqual(suite.plan([ONE, TWO])[ONE]["cases"], [ONE, TWO])
        folder = self.stage("task-review", TWO)
        self.assertTrue((folder / "tasks" / ONE / "steps/review/instruction.md").exists())
        self.assertTrue((folder / "cases" / TWO / "rubric.md").exists())

    def test_git_inputs_preserve_commits_and_real_reader(self):
        folder = self.stage("rules-review", MIXED, SHOULD)
        for name, expected, rules in [(MIXED, "6e90e0aac3d13c7f84828845366e092d9c00348b", ["CORE-001", "INPUT-001"]),
                                      (SHOULD, "f10f4eac856316046d7a42836a7371e5b5a6a085", ["CORE-001"])]:
            step = folder / "tasks" / name / "steps/review"
            project = step / "workdir/project"
            self.assertTrue((step / "workdir/setup.sh").is_file())
            self.assertFalse((step.parents[1] / "tests/expected/setup.sh").exists())
            self.assertFalse((step.parents[1] / "tests/expected/project/.git").exists())
            def git(*args):
                return subprocess.check_output(["git", *args], cwd=project, text=True).strip()
            self.assertEqual(git("rev-parse", "HEAD"), expected)
            self.assertEqual(git("status", "--porcelain"), "")
            self.assertEqual(git("remote"), "")
            reader = folder / "skills/rule-steward/scripts/get-rules.mjs"
            prompt = (step / "instruction.md").read_text()
            self.assertIn("/runtime/skills/rule-steward/scripts/get-rules.mjs", prompt)
            self.assertIn("/app/project", prompt)
            for arguments in [["--catalog"], rules]:
                output = subprocess.check_output(["node", reader, *arguments], cwd=project, text=True)
                for rule in rules:
                    self.assertIn(rule, output)


class ReviewTest(Workspace):
    def setUp(self):
        super().setUp()
        self.batch = self.home / "task-review/current"
        (self.batch / "evidence").mkdir(parents=True)
        (self.batch / "report.md").write_text("# 样本与轨迹\n")
        suite = suites.discover()["task-review"]
        args = SimpleNamespace(command="run", agent="codex", concurrency=2, model="openai/gpt-6.3-astra",
                               effort="medium", dry_run=True, harbor_keep_jobs=False)
        self.config = runner.configuration(args, self.batch.name, {ONE: 2}, None, suite, suite.plan(suite.tasks))
        self.config.update(git_commit="a" * 40, modified_inputs=False)
        samples = [dict(records.sample("工作区", ONE, 0, (1, 10, 5, 2)),
                        **dict.fromkeys((*records.CALLS, *records.GIT), 0)) for _ in range(2)]
        self.result = {"run_id": self.batch.name, "samples": samples, "exit_code": 0,
                       "machine_checks": [records.summarize("工作区", ONE, samples, 2)]}
        write_json(self.batch / "run_config.json", self.config)
        write_json(self.batch / "result.json", self.result)

    def review(self, number, *values, code=0):
        return self.cli("record", "task-review", "current", str(number), "--evidence", "公开轨迹判断",
                        *(arg for label in values for arg in ("--verdict", label)), code=code)

    def test_independent_verdicts_do_not_overwrite_machine_checks_or_other_reviews(self):
        values = [ONE + "=pass", TWO + "=fail"]
        for invalid in [values[:1], [*values, values[0]], [values[0], TWO + "=unknown"]]:
            self.review(1, *invalid, code=2)
        with ThreadPoolExecutor(2) as workers:
            list(workers.map(lambda i: self.review(i, *values), [1, 2]))
        self.assertIn("已有审查", self.review(1, *values, code=2))
        config, samples = records.load(self.batch.parent, self.batch.name)
        for sample in samples:
            self.assertEqual(sample["code"], 0)
            self.assertEqual(sample["reviews"], {ONE: "pass", TWO: "fail"})
        self.assertEqual(len(list((self.batch / "evidence").glob("review-*.md"))), 2)
        self.assertNotIn("公开轨迹判断", (self.batch / "result.json").read_text())
        self.assertIn(TWO + "  fail", self.cli("history", "task-review"))
        self.assertEqual((self.batch / "report.md").read_text().count("## 行为结论"), 1)
        self.assertIn("复用 2 次", self.cli("compare", TWO, "--reuse", "current", "-k", "2", "--dry-run"))
        self.assertIn("复用 2 次", self.cli("run", TWO, "--append", "current", "--dry-run"))
        config["plan"][ONE]["cases"] = [TWO]
        old = records.reuse(self.batch.parent, self.batch.name, config)
        self.assertEqual(old[0]["reviews"], {TWO: "fail"})
        self.assertEqual(old[0]["origin"], "current")

    def test_reuse_checks_variants_and_recorded_verdicts(self):
        flags = ["compare", "task-review", "--reuse", "current", "-k", "2", "--dry-run"]
        self.result["samples"][0].update(reviews={ONE: "pass"})
        write_json(self.batch / "result.json", self.result)
        self.assertIn("审查结论", self.cli(*flags, code=2))
        self.config["plan"][ONE]["variant"] = "b"
        write_json(self.batch / "run_config.json", self.config)
        self.assertIn("输入版本", self.cli(*flags, code=2))

    def test_history_keeps_legacy_summaries_read_only(self):
        self.config.update(agent="skill_eval", trials=[{"tasks": [TWO], "group": "工作区", "variant": "default"}])
        write_json(self.batch / "run_config.json", self.config)
        write_json(self.batch / "result.json", {"run_id": "current", "reviews": {"1": {TWO: "cannot_verify"}}})
        self.assertIn(TWO + "  default  cannot_verify", self.cli("history", "task-review"))
        self.assertIn("只能用 history", self.cli("compare", TWO, "--reuse", "current", "--dry-run", code=2))
        self.review(1, TWO + "=pass", code=2)
