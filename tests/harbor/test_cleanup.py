"""用临时目录模拟 Harbor 输出，核对保留范围和提取失败时的恢复路径。"""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "evals"))
import evidence
import runner
from results import read


class CleanupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve() / "local results"
        self.old = self.home / "jobs" / "previous"
        self.fixture(self.old)
        self.jobs = []

    def fixture(self, job):
        evidence.write_json(job / "result.json", {
            "id": "original", "finished_at": "2026-09-01", "n_total_trials": 1,
            "stats": {"n_errored_trials": 0, "n_cancelled_trials": 0}})
        trial = job / "trial"
        steps = []
        for name, score in [("initial", 0), ("feedback", 1)]:
            steps.append({"step_name": name, "verifier_result": {"rewards": {"suite": score}},
                          "agent_result": {"n_input_tokens": 100, "n_cache_tokens": 70, "n_output_tokens": 5},
                          "agent_execution": {"started_at": "2026-01-01T00:00:00Z",
                                              "finished_at": "2026-01-01T00:00:04Z"}})
            step = trial / "steps" / name
            evidence.write_json(step / "agent/trajectory.json", {
                "agent": {"name": "codex"}, "trajectory_id": "session",
                "subagent_trajectories": [{"agent": {"extra": {"agent_path": "/root/reviewer"}},
                                           "trajectory_id": "child"}],
                "access_token": "sensitive", "text": "Bearer confidential"})
            evidence.write_json(step / "agent/sessions/details.json", {"raw": "excluded"})
            evidence.write_json(step / "artifacts/app/.git/config", {"raw": "excluded"})
            (step / "artifacts/app/export.mjs").write_text("export const value = 1")
            log = step / "verifier/test-stdout.txt"
            log.parent.mkdir()
            log.write_text("private-test-key\n" + "normal log line\n" * 5000)
        evidence.write_json(trial / "result.json", {
            "agent_info": {"name": "codex", "version": runner.CODEX,
                           "model_info": {"name": "gpt-6.3-astra", "provider": "openai"}},
            "reward_valid": True, "task_name": "export-with-feedback", "step_results": steps})

    def simulate(self, command, **kwargs):
        job = Path(command[command.index("--jobs-dir") + 1]) / command[command.index("--job-name") + 1]
        self.jobs.append(job)
        self.fixture(job)

    def invoke(self, *args):
        def baseline(folder, ref, skill):
            shutil.copytree(runner.ROOT / "skills" / skill, folder / "baseline/skills" / skill)
            return "b" * 40

        self.output = StringIO()
        with patch.dict(os.environ, {"SKILL_EVAL_HOME": str(self.home), "OPENAI_API_KEY": "private-test-key"}), \
                patch.object(sys, "argv", ["eval", *args]), patch.object(runner.os, "umask"), \
                patch.object(runner, "output", return_value="a" * 40), patch.object(runner, "build"), \
                patch.object(runner, "baseline", side_effect=baseline), \
                patch.object(runner.subprocess, "run", side_effect=self.simulate), \
                redirect_stdout(self.output), redirect_stderr(StringIO()):
            return runner.main()

    def batch(self):
        return next((self.home / "execute-task").iterdir())

    def test_compare_collects_each_step_for_both_groups_then_cleans(self):
        self.assertEqual(self.invoke("compare", "export-with-feedback", "--base", "HEAD"), 1)
        directory = self.batch()
        self.assertEqual(len(self.jobs), 2)
        self.assertFalse(any(job.exists() for job in self.jobs))
        self.assertTrue((self.old / "result.json").exists())
        self.assertFalse((directory / "_staging").exists())
        self.assertFalse(read(directory / "result.json")["harbor_jobs_retained"])
        self.assertFalse(list(directory.rglob(".git")))
        self.assertFalse(list(directory.rglob("sessions")))
        for job in self.jobs:
            for step, score in [("initial", 0), ("feedback", 1)]:
                saved = directory / "evidence" / job.name / "trial/steps" / step
                self.assertTrue((saved / "app/export.mjs").is_file())
                self.assertEqual(read(saved / "reward.json"), {"suite": score})
                self.assertTrue((saved / "test-stdout.txt").is_file())
                self.assertTrue((saved / "trajectory.json").is_file())
        for path in directory.rglob("test-stdout.txt"):
            self.assertLessEqual(path.stat().st_size, evidence.LOG_LIMIT)
            self.assertNotIn("private-test-key", path.read_text())
        for path in directory.rglob("trajectory.json"):
            self.assertNotIn("confidential", path.read_text())
            self.assertNotIn("sensitive", path.read_text())
            self.assertEqual(read(path)["subagent_trajectories"][0]["trajectory_id"], "child")
        report = (directory / "report.md").read_text()
        self.assertIn("initial/suite", report)
        self.assertNotIn("_staging", report)
        for url in re.findall(r"\]\(([^)]+)\)", report):
            self.assertTrue((directory / unquote(urlsplit(url).path)).exists(), url)

    def test_comparison_report_identifies_versions_and_missing_observations(self):
        self.invoke("compare", "export-with-feedback", "--base", "HEAD")
        directory = self.batch()
        report = (directory / "report.md").read_text()
        config = read(directory / "run_config.json")
        for item in (directory.name, config["base_commit"][:12], config["inputs"]["target"][:12],
                     "medium", "同一", "版本差异", "独立审查"):
            self.assertIn(item, report)
        changes = read(directory / "result.json")["changes"]
        self.assertEqual([row["task"] for row in changes], ["export-with-feedback", None])
        self.assertEqual(changes[0]["pass_rate_pp"], 0)
        self.assertEqual(changes[0]["input_tokens"], 0)
        self.assertIsNone(changes[0]["tool_calls"])
        self.assertIsNone(changes[0]["git_commits"])

    def test_keep_jobs_preserves_inputs_and_viewable_job(self):
        self.assertEqual(self.invoke("run", "export-with-feedback", "--harbor-keep-jobs"), 1)
        directory = self.batch()
        self.assertTrue(read(directory / "result.json")["harbor_jobs_retained"])
        self.assertTrue((directory / "inputs/tasks").is_dir())
        self.assertEqual(self.jobs[0].parent, self.home / "jobs")
        self.assertTrue((self.jobs[0] / "result.json").exists())
        self.assertIn(self.jobs[0].as_uri(), (directory / "report.md").read_text())

    def test_harbor_running_a_different_model_is_an_error_not_a_baseline(self):
        task = "export-with-feedback"
        self.assertEqual(self.invoke("run", task, "--model", "openai/different"), 2)
        self.assertIn("模型", (self.batch() / "report.md").read_text())
        with self.assertRaisesRegex(ValueError, "异常"):
            self.invoke("compare", task, "--reuse", self.batch().name)
        self.assertEqual(len(self.jobs), 1)

    def test_portable_summary_separates_target_from_evaluation_inputs(self):
        self.assertEqual(self.invoke("run", "export-with-feedback"), 1)
        config = read(self.batch() / "run_config.json")
        self.assertEqual(set(config["inputs"]["tasks"]), {"export-with-feedback"})
        self.assertEqual(set(config["inputs"]["dependencies"]), set(config["dependencies"]))
        for field in ("project", "harness", "target", "codex"):
            self.assertRegex(config["inputs"][field], "^[a-f0-9]{64}$")
        result = read(self.batch() / "result.json")
        self.assertEqual(len(result["samples"]), 1)
        self.assertEqual(result["samples"][0]["code"], 1)
        for private in ("private-test-key", "confidential", "reviewer", "session", str(self.home)):
            self.assertNotIn(private, json.dumps([result, config]))

    def test_reuse_runs_only_current_version_and_rejects_incompatible_records(self):
        task = "export-with-feedback"
        self.assertEqual(self.invoke("run", task), 1)
        original = self.batch()
        first = read(original / "run_config.json")
        original_result = read(original / "result.json")
        flags = ["compare", task, "--reuse", original.name]
        self.assertEqual(self.invoke(*flags), 1)
        self.assertEqual(len(self.jobs), 2)
        new = next(p for p in original.parent.iterdir() if p != original)
        self.assertEqual(read(new / "run_config.json")["reuse_from"], original.name)
        rows = read(new / "result.json")["machine_checks"]
        self.assertEqual([row["failed"] for row in rows], [1, 1])
        self.assertIn(original.name, (new / "report.md").read_text())
        self.assertEqual(read(original / "result.json"), original_result)
        for args, detail in [(["--effort", "high"], "effort"), (["--samples", "2"], "采样"),
                             (["--model", "openai/other"], "model")]:
            with self.subTest(args=args), self.assertRaisesRegex(ValueError, detail):
                self.invoke(*flags, *args)
        for field in ("tasks", "dependencies", "project", "harness", "codex"):
            changed = json.loads(json.dumps(first))
            item = changed["inputs"][field]
            if isinstance(item, dict):
                item[next(iter(item))] = "a" * 64
            else:
                changed["inputs"][field] = "a" * 64
            evidence.write_json(original / "run_config.json", changed)
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, field):
                self.invoke(*flags, "--dry-run")
        evidence.write_json(original / "run_config.json", first)
        for bad in ({"exit_code": 2}, {"samples": []}, {"machine_checks": []}):
            evidence.write_json(original / "result.json", {**original_result, **bad})
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.invoke(*flags)
        self.assertEqual(len(self.jobs), 2)
        self.assertEqual(len(list(original.parent.iterdir())), 2)

    def test_regrade_preserves_original(self):
        original = (self.old / "result.json").read_bytes()
        self.assertEqual(self.invoke("regrade", self.old.name), 1)
        self.assertEqual(original, (self.old / "result.json").read_bytes())
        self.assertFalse(self.jobs[0].exists())

    def test_dry_run_checks_real_file_contents_in_another_checkout(self):
        task = "export-with-feedback"
        self.invoke("run", task)
        source = self.batch()
        clone = self.home.parent / "another checkout"
        for name in ("evals", "scripts", "skills"):
            shutil.copytree(runner.ROOT / name, clone / name)
        target = clone / ".eval-results/execute-task" / source.name
        target.mkdir(parents=True)
        for name in ("result.json", "run_config.json"):
            shutil.copy(source / name, target / name)

        def plan(*args, code=0):
            env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "CODEX_", "SKILL_EVAL_"))}
            proc = subprocess.run([sys.executable, "-B", clone / "evals/runner.py", *args, "--dry-run"],
                                  cwd=clone, capture_output=True, text=True, env=env)
            self.assertEqual(proc.returncode, code, proc.stdout + proc.stderr)
            return proc.stdout + proc.stderr

        args = ["compare", task, "--reuse", source.name]
        self.assertIn("复用 1 次", plan(*args))
        (clone / "evals/tasks/fix-pagination/rubric.md").write_text("其他题目")
        with (clone / "skills/execute-task/SKILL.md").open("a") as stream:
            stream.write("\n调整授权判断\n")
        self.assertIn("复用 1 次", plan(*args))
        self.assertIn("target", plan("run", task, "--append", source.name, code=2))
        (clone / "evals/tasks" / task / "steps/feedback/instruction.md").write_text("新要求")
        self.assertIn("tasks/" + task, plan(*args, code=2))
        with (clone / "evals/projects/orders/verifier/check.mjs").open("a") as stream:
            stream.write("\n// 验收变化\n")
        self.assertIn("project", plan(*args, code=2))
        self.assertEqual(len(list(target.iterdir())), 2)

    def test_single_codex_session_supplies_id_and_actual_commands(self):
        trace = {"agent": {}, "session_id": "real-session-id", "steps": [
            {"step_id": 1, "source": "agent", "tool_calls": [
                {"function_name": "exec", "arguments": {"input": "node get-rules.mjs --catalog"}}]},
            {"step_id": 2, "source": "agent", "message": "首轮答复"}]}
        seen = {}
        first = evidence.behavior([trace], self.home, seen)
        self.assertEqual(first, {"tool_calls": 1, "subagent_spawns": 0, "subagent_followups": 0})
        behavior = (self.home / "behavior.md").read_text()
        for item in ("real-session-id", "首轮答复", "node get-rules.mjs --catalog"):
            self.assertIn(item, behavior)
        extra = {**trace, "trajectory_id": "real-session-id",
                 "steps": trace["steps"] + [{"step_id": 3, "source": "agent", "message": "答复更新"}]}
        self.assertEqual(evidence.behavior([extra], self.home, seen)["tool_calls"], 0)
        self.assertNotIn("首轮答复", (self.home / "behavior.md").read_text())

    def test_resumed_trajectory_counts_only_new_actions_and_preserves_deliveries_locally(self):
        simulate = self.simulate

        def resume(command, **kwargs):
            simulate(command, **kwargs)
            root = self.jobs[-1] / "trial/steps"
            child = {"trajectory_id": "reviewer-id", "agent": {"extra": {"agent_path": "/root/reviewer"}},
                     "steps": [{"step_id": 1, "source": "agent", "message": "首轮审查"}]}
            idle = {"trajectory_id": "idle-id", "agent": {"extra": {"agent_path": "/root/idle"}},
                    "steps": [{"step_id": 1, "source": "agent", "message": "仅首轮"}]}
            main = {"agent": {}, "trajectory_id": "main-id", "subagent_trajectories": [child, idle],
                    "steps": [{"step_id": 1, "source": "agent", "tool_calls": [
                        {"function_name": "spawn_agent", "arguments": {"task_name": "reviewer"}}]},
                              {"step_id": 2, "source": "agent", "message": "首次交付"}]}
            evidence.write_json(root / "initial/agent/trajectory.json", main)
            main["steps"].extend([
                {"step_id": 3, "source": "agent", "tool_calls": [
                    {"function_name": "followup_task", "arguments": {"target": "reviewer"}}]},
                {"step_id": 4, "source": "agent", "message": "再次交付 private-test-key",
                 "reasoning_content": "hidden-reasoning"}])
            child["steps"].extend([{"step_id": 2, "source": "agent", "tool_calls": [{"function_name": "exec"}]},
                                   {"step_id": 3, "source": "agent", "message": "复查意见"}])
            evidence.write_json(root / "feedback/agent/trajectory.json", main)

        self.simulate = resume
        self.invoke("run", "export-with-feedback")
        directory = self.batch()
        result = read(directory / "result.json")
        sample = result["samples"][0]
        self.assertEqual(sample["tool_calls"], 3)
        self.assertEqual(sample["subagent_spawns"], 1)
        self.assertEqual(sample["subagent_followups"], 1)
        feedback = next(directory.rglob("feedback/behavior.md")).read_text()
        self.assertIn("reviewer-id", feedback)
        self.assertIn("同一 ID 新增", feedback)
        self.assertIn("无新增动作", feedback)
        self.assertIn("再次交付", feedback)
        self.assertIn("复查意见", feedback)
        for value in ("private-test-key", "仅首轮", "首次交付", "hidden-reasoning"):
            self.assertNotIn(value, feedback)
        self.assertNotIn("reviewer-id", json.dumps(result))
        self.assertNotIn("再次交付", json.dumps(result, ensure_ascii=False))

    def test_commit_evidence_stays_local_and_cumulative_versions_are_counted_once(self):
        simulate = self.simulate

        def verify(command, **kwargs):
            simulate(command, **kwargs)
            steps = self.jobs[-1] / "trial/steps"
            commits = []
            for part, value in (("initial", "b"), ("feedback", "c")):
                commits.append({"hash": value * 40, "subject": "本地提交 private-test-key"})
                evidence.write_json(steps / part / "verifier/changes.json",
                                    {"base": "a" * 40, "head": value * 40, "commits": commits,
                                     "paths": ["private.mjs"], "worktree": []})

        self.simulate = verify
        self.invoke("run", "export-with-feedback")
        directory = self.batch()
        result = read(directory / "result.json")
        self.assertEqual(result["samples"][0]["git_commits"], 2)
        self.assertEqual(result["samples"][0]["changed_files"], 1)
        self.assertNotIn("private.mjs", json.dumps(result))
        local = next(directory.rglob("feedback/changes.json")).read_text()
        self.assertIn("private.mjs", local)
        self.assertNotIn("private-test-key", local)
        report = (directory / "report.md").read_text()
        self.assertIn("c" * 12, report)
        self.assertIn("changes.json", report)

    def test_cost_preview_counts_new_trials_and_cached_input_only_once(self):
        task = "export-with-feedback"
        self.invoke("run", task, "--dry-run")
        self.assertIn("未知", self.output.getvalue())
        self.invoke("run", task)
        first = self.batch()
        self.invoke("compare", task, "--base", "HEAD", "--samples", "2", "--dry-run")
        self.assertIn("输入 800（含缓存 560），输出 40", self.output.getvalue())
        self.assertIn("32.0 秒", self.output.getvalue())
        self.invoke("compare", task, "--reuse", first.name, "--dry-run")
        self.assertIn("输入 200（含缓存 140），输出 10", self.output.getvalue())
        self.invoke("run", task, "--effort", "low", "--dry-run")
        self.assertIn("未知", self.output.getvalue())
        self.invoke("run", task, "--agent", "oracle", "--dry-run")
        self.assertIn("不调用模型", self.output.getvalue())
        self.assertEqual(len(self.jobs), 1)

    def test_damaged_history_is_excluded_from_estimates_and_cannot_be_reused(self):
        task = "export-with-feedback"
        self.invoke("run", task)
        first = self.batch()
        config = read(first / "run_config.json")
        config["inputs"]["tasks"] = None
        evidence.write_json(first / "run_config.json", config)
        self.assertEqual(self.invoke("run", task, "--dry-run"), 0)
        self.assertIn("未知", self.output.getvalue())
        with self.assertRaisesRegex(ValueError, "指纹"):
            self.invoke("compare", task, "--reuse", first.name)
        self.assertEqual(len(self.jobs), 1)

    def test_explicit_control_removes_only_target_and_its_invocation(self):
        simulate = self.simulate
        inputs = []

        def capture(command, **kwargs):
            task = Path(command[command.index("-p") + 1]) / "export-with-feedback/steps"
            skills = [Path(command[i + 1]).name for i, option in enumerate(command) if option == "--skill"]
            prompts = [(task / step / "instruction.md").read_text() for step in ("initial", "feedback")]
            inputs.append((skills, prompts))
            simulate(command, **kwargs)

        self.simulate = capture
        self.invoke("compare", "export-with-feedback", "--without-skill")
        (absent, control), (present, requested) = inputs
        self.assertEqual(present, ["execute-task", *absent])
        self.assertIn("task-review", absent)
        self.assertEqual(requested[0], "$execute-task\n\n" + control[0])
        self.assertNotIn("$execute-task", control[0])
        self.assertEqual(control[1], requested[1])
        prompts = (self.batch() / "evidence").rglob("initial/instruction.md")
        self.assertCountEqual([p.read_text() for p in prompts], [control[0], requested[0]])

    def test_append_creates_new_batch_with_only_additional_runs(self):
        task = "export-with-feedback"
        self.invoke("run", task)
        first = self.batch()
        previous = first
        for count in (2, 3):
            self.assertEqual(self.invoke("run", task, "--append", previous.name), 1)
            current = sorted(first.parent.iterdir())[-1]
            self.assertEqual(len(self.jobs), count)
            self.assertEqual(read(current / "run_config.json")["samples_per_task"][task], count)
            result = read(current / "result.json")
            self.assertEqual(result["machine_checks"][0]["received"], count)
            self.assertEqual(result["samples"][0]["origin"], first.name)
            self.assertEqual(len(result["samples"]), count)
            self.assertEqual(len(read(previous / "result.json")["samples"]), count - 1)
            previous = current
        config = read(first / "run_config.json")
        config["inputs"]["target"] = "c" * 64
        evidence.write_json(first / "run_config.json", config)
        with self.assertRaisesRegex(ValueError, "target"):
            self.invoke("run", task, "--append", first.name)
        self.assertEqual(len(self.jobs), 3)

    def test_offline_diff_needs_only_the_pair_and_old_reports_remain_readable(self):
        task = "export-with-feedback"
        self.invoke("run", task)
        first = self.batch()
        second = first.parent / "later"
        for name in ("run_config.json", "result.json"):
            value = read(first / name)
            value["run_id"] = second.name
            if name == "run_config.json":
                value["inputs"]["target"] = "c" * 64
            else:
                value["samples"][0]["code"] = 0
                value["machine_checks"][0].update(passed=1, failed=0)
                value["exit_code"] = 0
            evidence.write_json(second / name, value)
        flags = ["diff", "execute-task", first.name, second.name]
        self.assertEqual(self.invoke(*flags), 0)
        self.assertIn("+100.0", self.output.getvalue())
        self.assertIn("cccccccccccc", self.output.getvalue())
        self.assertEqual(len(self.jobs), 1)
        config = read(first / "run_config.json")
        del config["inputs"]
        evidence.write_json(first / "run_config.json", config)
        self.assertEqual(self.invoke("history", "execute-task"), 0)
        self.assertIn(first.name, self.output.getvalue())
        with self.assertRaisesRegex(ValueError, "history"):
            self.invoke(*flags)

    def test_cli_error_with_results_collects_then_cleans(self):
        simulate = self.simulate

        def fail(*args, **kwargs):
            simulate(*args, **kwargs)
            raise subprocess.CalledProcessError(3, "harbor")

        self.simulate = fail
        self.assertEqual(self.invoke("run", "export-with-feedback"), 2)
        self.assertFalse(self.jobs[0].exists())
        self.assertIn("退出码 3", (self.batch() / "report.md").read_text())

    def test_write_failure_keeps_originals(self):
        with patch("results.collect_step", side_effect=OSError("disk full")), self.assertRaises(OSError):
            self.invoke("run", "export-with-feedback")
        self.assertTrue((self.jobs[0] / "result.json").exists())
        self.assertTrue((self.batch() / "_staging/inputs/tasks").exists())
        self.assertFalse((self.batch() / "result.json").exists())

    def test_interruption_preserves_started_job(self):
        simulate = self.simulate

        def interrupt(*args, **kwargs):
            simulate(*args, **kwargs)
            raise KeyboardInterrupt

        self.simulate = interrupt
        with self.assertRaises(KeyboardInterrupt):
            self.invoke("run", "export-with-feedback")
        self.assertTrue((self.jobs[0] / "result.json").is_file())
        self.assertFalse((self.batch() / "result.json").exists())

    def test_linked_files_are_not_collected(self):
        app = self.home / "app"
        app.mkdir()
        (app / "export.mjs").symlink_to(self.old / "result.json")
        with self.assertRaises(ValueError):
            evidence.project(app, self.home / "evidence", ["*.mjs"])
        self.assertFalse((self.home / "evidence/export.mjs").exists())

    def test_failed_cleanup_is_reported_as_error(self):
        with patch("runner.shutil.rmtree", side_effect=OSError("busy")), self.assertRaises(OSError):
            self.invoke("run", "export-with-feedback")
        summary = read(self.batch() / "result.json")
        self.assertTrue(summary["cleanup_failed"])
        self.assertEqual(summary["exit_code"], 2)
        self.assertTrue((self.old / "result.json").exists())
