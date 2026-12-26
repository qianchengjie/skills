"""评测入口与报告的离线回归测试，无需 Docker 和模型凭据。"""
from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "evals"))
import results
import runner


def step(name, value=1):
    return {"step_name": name, "verifier_result": {"rewards": {"suite": value}}}


class ResultsTest(unittest.TestCase):
    def test_first_failure_is_visible_even_when_final_reward_passes(self):
        trial = {"reward_valid": True, "verifier_result": {"rewards": {"suite": 1}},
                 "step_results": [step("initial", 0), step("feedback")]}
        self.assertEqual(results.inspect_trial(trial, ["initial", "feedback"]), (1, "initial/suite"))

    def test_missing_or_invalid_evidence_is_an_error(self):
        for trial in [
            {"step_results": [step("feedback")], "reward_valid": True},
            {"step_results": [step("feedback"), step("initial")], "reward_valid": True},
            {"step_results": [step("initial"), step("feedback")], "reward_valid": False},
            {"step_results": [step("initial", None), step("feedback")], "reward_valid": True},
            {"step_results": [step("initial", "1"), step("feedback")], "reward_valid": True},
            {"step_results": [step("initial"), {"step_name": "feedback"}], "reward_valid": True},
            {"exception_info": {"exception_type": "AgentTimeoutError"}},
        ]:
            with self.subTest(trial=trial):
                self.assertEqual(results.inspect_trial(trial, ["initial", "feedback"])[0], 2)

    def test_step_usage_counted_once(self):
        execution = {"started_at": "2026-01-01T00:00:00Z", "finished_at": "2026-01-01T00:00:03Z"}
        part = {"agent_execution": execution, "agent_result": {
            "n_input_tokens": 45, "n_cache_tokens": 30, "n_output_tokens": 2}}
        trial = {"step_results": [part, part], "agent_result": {"n_input_tokens": 90}}
        self.assertEqual(results.metrics(trial), (6, 90, 60, 4))

    def test_report_checks_job_and_requested_samples(self):
        task = "missing-authorization"
        trial = {"task_name": task, "reward_valid": True, "agent_info": {"name": "nop", "version": "1"},
                 "verifier_result": {"rewards": {"clean": 1, "no_commit": 1}}}
        with tempfile.TemporaryDirectory() as temp, redirect_stdout(StringIO()):
            job = Path(temp).resolve() / "job with spaces"
            (job / "trial").mkdir(parents=True)
            (job / "trial/result.json").write_text(json.dumps(trial))
            for errors, expected, status in [(0, {task: 1}, 0), (1, {task: 1}, 2),
                                             (0, {task: 2}, 2), (0, {"fix-pagination": 1}, 2)]:
                with self.subTest(errors=errors, expected=expected):
                    info = {"finished_at": "2026-01-01T00:00:00Z", "n_total_trials": 1,
                            "stats": {"n_errored_trials": errors, "n_cancelled_trials": 0}}
                    (job / "result.json").write_text(json.dumps(info))
                    directory = Path(temp) / "run"
                    config = {"run_id": directory.name, "harbor_keep_jobs": True}
                    code = results.report({"nop": job}, runner.EVALS, directory, expected, config)
                    self.assertEqual(code, status)
                    self.assertIn(job.as_uri(), (directory / "report.md").read_text())
                    result = results.read(directory / "result.json")
                    self.assertEqual(result["exit_code"], status)
                    self.assertEqual(result["machine_checks"][0]["planned"], sum(expected.values()))

    def test_only_selected_summaries_travel_with_git(self):
        task = "export-with-feedback"
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp).resolve() / "test repo"
            repo.mkdir()
            shutil.copy(runner.ROOT / ".gitignore", repo)
            home = repo / ".eval-results"
            directory = home / "execute-task" / "batch"
            job = home / "jobs" / "job"
            (job / "trial").mkdir(parents=True)
            info = {"finished_at": "2026-01-01T00:00:00Z", "n_total_trials": 1,
                    "stats": {"n_errored_trials": 0, "n_cancelled_trials": 0}}
            trial = {"task_name": task, "reward_valid": True,
                     "step_results": [step("initial", 0), step("feedback")],
                     "agent_info": {"name": "codex", "extra": "private metadata"}}
            (job / "result.json").write_text(json.dumps(info))
            (job / "trial/result.json").write_text(json.dumps(trial))
            config = {"run_id": "batch", "command": "compare", "model": "example",
                      "git_commit": "a" * 40, "modified_inputs": False}
            with redirect_stdout(StringIO()):
                code = results.report({"base": job, "工作区": job}, runner.EVALS, directory,
                                      {task: 1}, config)
            self.assertEqual(code, 1)

            def git(*args):
                env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
                return subprocess.check_output(["git", *args], cwd=repo, text=True, env=env)

            git("init", "-q")
            git("add", ".")
            self.assertEqual(git("ls-files").splitlines(), [".gitignore"])
            pair = [directory / name for name in ("result.json", "run_config.json")]
            git("add", "-f", "--", *pair)
            self.assertEqual(git("ls-files", ".eval-results").splitlines(),
                             [str(path.relative_to(repo)) for path in pair])
            checkout = Path(temp) / "on another machine"
            git("checkout-index", "--all", f"--prefix={checkout}/")
            for path in pair:
                saved = (checkout / path.relative_to(repo)).read_text()
                self.assertNotIn(str(repo), saved)
                self.assertNotIn("private metadata", saved)
                self.assertNotIn("file://", saved)
            out = StringIO()
            with redirect_stdout(out):
                results.history(checkout / ".eval-results" / "execute-task")
            self.assertIn("batch", out.getvalue())
            self.assertEqual(out.getvalue().count("0/1"), 2)


class RunnerTest(unittest.TestCase):
    def test_default_home_and_override(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(runner.results_home(), runner.ROOT / ".eval-results")
            os.environ["SKILL_EVAL_HOME"] = str(runner.EVALS / "tasks")
            with self.assertRaises(ValueError):
                runner.results_home()

    def test_codex_config_excludes_local_environment_and_command_arguments(self):
        with patch.object(sys, "argv", ["eval", "compare", "fix-pagination", "--base", "HEAD"]), \
                patch.dict(os.environ, {"SKILL_EVAL_PROXY": "http://localhost:1111",
                                        "OPENAI_API_KEY": "private key"}):
            config = runner.configuration(runner.arguments(), "run", {"fix-pagination": 1}, None,
                                          runner.discover()["execute-task"])
        self.assertEqual(config["model"], "openai/gpt-6.3-astra")
        self.assertEqual(config["effort"], "medium")
        for value in ("private key", "localhost", "HEAD", str(runner.ROOT)):
            self.assertNotIn(value, json.dumps(config))

    def test_baseline_extracts_only_the_target(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            commit = runner.baseline(folder, "HEAD", "execute-task")
            self.assertEqual(commit, runner.output("git", "rev-parse", "HEAD"))
            skills = folder / "baseline/skills"
            self.assertEqual(list(skills.iterdir()), [skills / "execute-task"])
            self.assertEqual((skills / "execute-task/SKILL.md").read_text().strip(),
                             runner.output("git", "show", "HEAD:skills/execute-task/SKILL.md"))

    def test_regrade_runs_only_verifier_on_original_tasks(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {"SKILL_EVAL_HOME": temp}):
            job = Path(temp).resolve() / "jobs" / "original"
            (job / "trial").mkdir(parents=True)
            (job / "result.json").write_text(json.dumps({"id": "source-job-id"}))
            (job / "trial/result.json").write_text(json.dumps({"task_name": "fix-pagination"}))
            with patch.object(sys, "argv", ["eval", "regrade", "original"]), \
                    patch.object(runner, "build") as build, patch.object(runner.os, "umask"), \
                    patch.object(runner, "output", return_value=""), \
                    patch.object(runner.subprocess, "run") as run, patch.object(runner, "report") as report, \
                    redirect_stdout(StringIO()):
                runner.main()
            self.assertEqual(build.call_args.args[1], ["verifier"])
            self.assertEqual(run.call_count, 1)
            args = run.call_args.args[0][len(runner.HARBOR):]
            self.assertEqual(args[:3], ["job", "regrade", job])
            self.assertEqual(report.call_args.kwargs["source"], job)
            self.assertEqual(report.call_args.args[3], {"fix-pagination": 1})
            config = report.call_args.args[4]
            self.assertEqual(config["source_job_id"], "source-job-id")
            self.assertNotIn("model", config)


if __name__ == "__main__":
    unittest.main()
