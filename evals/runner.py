"""从独立输入快照运行 Harbor 评测。"""
import argparse
from collections import Counter
import os
from datetime import datetime
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import urlsplit

from checks import check, duplicates, installed
from evidence import write_json
from records import preview, reuse
from results import diff, history, read, report
from reviews import record
from workspace import copy_inputs, materialize
from suites import ROOT, EVALS, digest, discover, fingerprints, identifier, resolve, task_steps


HARBOR_VERSION = "0.31.0"
HARBOR = ["uvx", "--python", "3.12", "--from", f"harbor=={HARBOR_VERSION}", "harbor"]
CODEX = "0.179.0"


def positive(value):
    n = int(value)
    if n < 1:
        raise argparse.ArgumentTypeError("请输入正整数")
    return n


def arguments():
    parser = argparse.ArgumentParser(prog="./scripts/eval", description="用 Harbor 评测 Skill 行为")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="检查并列出评测套件、项目和题目")
    checks = commands.add_parser("check", help="检查套件、调用策略和本地资源")
    checks.add_argument("skill", nargs="?", type=identifier)
    similar = commands.add_parser("duplicates", help="列出同一或不同 Skill 的文字相似候选，供人工审查")
    similar.add_argument("skill", nargs="?", type=identifier)
    similar.add_argument("--limit", default=10, type=positive, help="同一及不同 Skill 各显示几对")
    setup = commands.add_parser("setup", help="检查环境并构建镜像，无需模型凭据")
    setup.add_argument("skill", nargs="?", help="默认准备所有套件")
    commands.add_parser("view", help="在本机启动 Harbor Viewer")
    log = commands.add_parser("history", help="只读取本地或随 Git 获取的评测摘要")
    log.add_argument("skill", nargs="?", type=identifier)
    record = commands.add_parser("record", help="按 Harbor 样本登记逐题审查结论和依据")
    record.add_argument("skill", type=identifier)
    record.add_argument("batch", type=identifier)
    record.add_argument("number", type=positive, help="报告中的样本编号")
    record.add_argument("--verdict", action="append", required=True, help="题目=pass|fail|cannot_verify，每题一次")
    record.add_argument("--evidence", required=True, help="公开答复、可核对的动作与审查理由，传 - 从标准输入读取")
    delta = commands.add_parser("diff", help="离线比较两份摘要中各自的工作区组")
    delta.add_argument("skill", type=identifier)
    delta.add_argument("before", type=identifier)
    delta.add_argument("after", type=identifier)
    delta.add_argument("--task", type=identifier, action="append", help="只比较共同题目，可重复指定")
    refresh = commands.add_parser("regrade", help="用当前验证器重评已有的 Job")
    refresh.add_argument("job", help="当前结果目录下的 Job 名称")
    evaluations = [refresh]
    for name, description in [("run", "运行单题或套件"), ("compare", "与 Git 版本、历史结果或无目标 Skill 组对比")]:
        p = commands.add_parser(name, help=description)
        evaluations.append(p)
        p.add_argument("target", help="套件或题目名称")
        p.add_argument("--task", type=identifier, action="append", help="指定套件内的题目，可重复使用")
        p.add_argument("--changed-since", metavar="REF", help="只运行 Git 引用以来输入有变化的题目")
        p.add_argument("--dry-run", action="store_true", help="预览计划，无需 Docker 或模型凭据")
        p.add_argument("--samples", "-k", type=positive, default=1, help="每题运行次数")
        p.add_argument("--concurrency", "-n", type=positive, default=1, help="最大并行数")
        p.add_argument("--model", help="Harbor Codex 模型")
        p.add_argument("--effort", choices=["low", "medium", "high", "xhigh"], help="Harbor Codex 推理强度")
        if name == "compare":
            mode = p.add_mutually_exclusive_group(required=True)
            mode.add_argument("--base", help="重新运行指定 Git 版本的目标 Skill")
            mode.add_argument("--reuse", type=identifier, help="复用兼容批次的工作区组，只跑新版")
            mode.add_argument("--without-skill", action="store_true", help="增加未注入目标 Skill 的 Codex 对照组")
            p.set_defaults(agent=None)
        else:
            p.add_argument("--agent", choices=["codex", "oracle", "nop"], help="Harbor Agent，默认 codex")
            p.add_argument("--append", type=identifier, help="在相同版本上追加 --samples 次采样，生成新批次")
    for p in evaluations:
        p.add_argument("--harbor-keep-jobs", action="store_true", help="保留本批原始 Job 和输入快照，供 Viewer 和重评使用")
    args = parser.parse_args()
    if args.command in ("run", "compare"):
        args.agent = args.agent or "codex"
        args.model = args.model or "openai/gpt-6.3-astra"
        args.effort = args.effort or "medium"
    return args


def output(*command):
    return subprocess.check_output(command, cwd=ROOT, text=True).strip()


def selection(args, suite):
    tasks = suite.tasks if args.target == suite.name else (args.target,)
    if args.task:
        missing = set(args.task) - set(tasks)
        if missing:
            raise ValueError(f"{args.target} 中不存在题目 {sorted(missing)}")
        tasks = [name for name in tasks if name in args.task]
    if not args.changed_since:
        return tasks
    commit = output("git", "rev-parse", "--verify", "--end-of-options", args.changed_since + "^{commit}")
    changed = set()
    for command in (["diff", "--name-only", "--no-renames", "-z", commit, "--"],
                    ["ls-files", "--others", "--exclude-standard", "-z"]):
        paths = subprocess.check_output(["git", *command], cwd=ROOT)
        changed.update(os.fsdecode(p) for p in paths.split(b"\0") if p)
    shared = {"scripts/eval", f"evals/suites/{suite.name}.toml"}
    prefixes = ["evals/projects/workspace/"]
    if args.agent == "codex":
        shared.add("evals/codex.toml")
        prefixes.extend(f"skills/{name}/" for name in (suite.name, *suite.dependencies))
    if any(path in shared or path.startswith(tuple(prefixes)) or Path(path).match("evals/*.py")
           for path in changed):
        return tasks
    return [task for task in tasks if suite.affected(task, changed)]


def results_home():
    local = ROOT / ".eval-results"
    home = Path(os.environ.get("SKILL_EVAL_HOME", local)).expanduser().resolve()
    if home.is_relative_to(ROOT) and not home.is_relative_to(local):
        raise ValueError("请使用仓库的 .eval-results/ 或仓库外的目录保存评测结果")
    return home


def configuration(args, stamp, expected, source, suite, plan=None):
    # 仅记录实际参与本次评测的版本与选项，避免复制 Harbor 的完整配置。
    plan = plan or suite.plan(expected)
    project = suite.project_for(plan)
    names = {name for item in plan.values() for name in (item["source"], *item["cases"])}
    paths = ["scripts/eval", "evals/*.py", "evals/projects/workspace", f"evals/projects/{project}",
             f"evals/suites/{suite.name}.toml", *(f"evals/tasks/{name}" for name in sorted(names))]
    config = {
        "skill": suite.name, "project": project, "plan": plan, "run_id": stamp, "command": args.command,
        "evidence_files": list(suite.evidence_files) if project != "workspace" else [],
        "harbor_version": HARBOR_VERSION, "samples_per_task": dict(expected),
        "harbor_keep_jobs": args.harbor_keep_jobs,
        "inputs": fingerprints(suite, plan, not source and args.agent == "codex"),
    }
    if source:
        config["source_job_id"] = read(source / "result.json")["id"]
    else:
        config.update(agent=args.agent, concurrency=args.concurrency)
        if args.agent == "codex":
            paths += ["evals/codex.toml", *(f"skills/{name}" for name in (suite.name, *suite.dependencies))]
            config.update(codex_version=CODEX, model=args.model, effort=args.effort,
                          dependencies=list(suite.dependencies))
    if getattr(args, "dry_run", False):
        return config
    config["git_commit"] = output("git", "rev-parse", "HEAD")
    config["modified_inputs"] = bool(output("git", "status", "--porcelain", "--untracked-files=normal",
                                            "--", *paths))
    return config


def build(project, targets):
    subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"], check=True)
    subprocess.run(["docker", "compose", "version"], check=True)
    subprocess.run([*HARBOR, "--version"], check=True)
    for target in targets:
        print(f"构建项目 {project.name} 的 {target} 镜像", flush=True)
        subprocess.run(["docker", "build", "--quiet", "--target", target,
                        "--build-arg", f"CODEX_VERSION={CODEX}",
                        "-t", f"skill-evals-{project.name}:{target}", project], check=True)


def baseline(folder, ref, skill):
    commit = output("git", "rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
    # 仅导出目标 Skill，保留开发者的分支、暂存区和未提交改动。
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git", "archive", commit, f"skills/{skill}"], cwd=ROOT,
                       stdout=archive, check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as files:
            files.extractall(folder / "baseline", filter="data")
    return commit


def codex_options(args, folder, target, suite):
    flags = ["-m", args.model, "--ak", f"version={CODEX}", "--ak", f"config={folder / 'codex.toml'}",
             "--ak", f"reasoning_effort={args.effort}", "--resume-trajectory", "--atif-version", "1"]
    if target:
        flags.extend(["--skill", target])
    for name in suite.dependencies:
        flags.extend(["--skill", folder / "skills" / name])
    proxy = os.environ.get("SKILL_EVAL_PROXY")
    if proxy:
        url = urlsplit(proxy)
        if (url.scheme not in ("http", "https") or not url.hostname or url.username is not None
                or url.path not in ("", "/") or url.query or url.fragment):
            raise ValueError("SKILL_EVAL_PROXY 应为容器可访问且不含凭据的 HTTP(S) 代理地址")
        for key in ("HTTP_PROXY", "HTTPS_PROXY"):
            flags.extend(["--ae", f"{key}={proxy}"])
    return flags


def control_prompts(tasks, selected, skill, destination=None):
    """只允许删除独立的调用行，保持两组的业务请求完全相同。"""
    if destination:
        shutil.copytree(tasks, destination)
    for name in selected:
        removed = False
        task = tasks / name
        for step in task_steps(task) or [None]:
            prompt = (task / "steps" / step if step else task) / "instruction.md"
            text = prompt.read_text(encoding="utf-8")
            body = text.removeprefix(f"${skill}\n\n")
            if f"${skill}" in body:
                raise ValueError(f"{name} 的显式调用应独占首行，后接空行")
            if body != text:
                removed = True
                if destination:
                    (destination / prompt.relative_to(tasks)).write_text(body, encoding="utf-8")
        if not removed:
            raise ValueError(f"{name} 缺少独立的 ${skill} 调用行，无法进行有无 Skill 对照")


def main():
    args = arguments()
    os.umask(0o077)
    home = results_home()
    jobs = home / "jobs"
    if args.command == "record":
        record(home / args.skill / args.batch, args.number, args.verdict, args.evidence)
        return 0
    if args.command == "diff":
        diff(home / args.skill, args.before, args.after, args.task)
        return 0
    if args.command == "list":
        for suite in discover().values():
            print(f"{suite.name}  Harbor  {len(suite.tasks)} 道题  {', '.join(suite.tasks)}")
        return 0
    if args.command == "check":
        check(discover(), args.skill)
        return 0
    if args.command == "duplicates":
        duplicates(args.skill, args.limit)
        return 0
    if args.command == "history":
        directories = [home / args.skill] if args.skill else sorted(
            p for p in home.glob("*") if p.name != "jobs" and any(p.glob("*/run_config.json")))
        if not directories:
            print(f"尚无评测摘要 {home}")
        for directory in directories:
            print(directory.name)
            history(directory)
        return 0
    if args.command == "setup":
        print(output("git", "--version"), flush=True)
        suites = discover()
        selected = [resolve(suites, args.skill)] if args.skill else suites.values()
        projects = {s.project_for(s.plan([args.skill] if args.skill in s.tasks else s.tasks)) for s in selected}
        for project in ["workspace", *sorted(projects - {"workspace"})]:
            build(EVALS / "projects" / project, ["agent", "verifier"])
        print(f"准备完成，结果目录为 {home}")
        return 0
    if args.command == "view":
        if not any(jobs.glob("*/result.json")):
            raise ValueError("当前没有可查看的原始 Job。运行时加 --harbor-keep-jobs 可保留原始 Job")
        return subprocess.call([*HARBOR, "view", jobs, "--host", "127.0.0.1"], cwd=home)

    suites = discover()
    regrade = args.command == "regrade"
    source = None
    if regrade:
        source = jobs / args.job
        if (Path(args.job).name != args.job or source.resolve().parent != jobs
                or not (source / "result.json").is_file()):
            raise ValueError(f"找不到 {jobs} 下的原始 Job。重评需要之前用 --harbor-keep-jobs 保留的 Job")
        expected = Counter(read(p)["task_name"] for p in source.glob("*/result.json"))
        if not expected:
            raise ValueError("该 Job 没有可用于重评的任务记录")
        suite = next((s for s in suites.values() if expected.keys() <= s.plan(s.tasks).keys()), None)
        if not suite:
            raise ValueError("该 Job 没有可用于当前套件的完整任务记录")
        plan = {name: item for name, item in suite.plan(suite.tasks).items() if name in expected}
        original = home / suite.name / args.job.rsplit("-", 1)[0] / "run_config.json"
        if original.is_file():
            previous_plan = read(original).get("plan", {})
            for name, item in plan.items():
                if name in previous_plan:
                    cases = previous_plan[name]["cases"]
                    if not cases or not set(cases) <= set(item["cases"]):
                        raise ValueError(f"重评题目已变化 {name}")
                    item["cases"] = cases
    else:
        suite = resolve(suites, args.target)
        selected = selection(args, suite)
        if not selected:
            print("变更没有命中所选题目，本次不运行。")
            return 0
        plan = suite.plan(selected)
        if args.agent == "oracle" and any(name in suite.inputs for name in selected):
            raise ValueError("oracle 只适用于有参考解的任务，请用 --task 选择提供 solution/solve.sh 的题目")
        expected = dict.fromkeys(plan, args.samples)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    directory = home / suite.name / stamp
    config = configuration(args, stamp, expected, source, suite, plan)
    previous = []
    if not regrade:
        if args.agent == "codex":
            installed(suite, ROOT / "skills")
        if args.command == "compare" and args.reuse:
            previous = reuse(directory.parent, args.reuse, config)
        elif args.command == "run" and args.append:
            previous = reuse(directory.parent, args.append, config, append=True)
        if args.command == "compare" and args.without_skill:
            if any(name in suite.inputs for name in selected):
                raise ValueError("无 Skill 对照需要可独立删除的显式调用行，请选择符合条件的任务")
            control_prompts(EVALS / "tasks", expected, suite.name)
            config["without_skill"] = True
        arms = 2 if args.command == "compare" and not args.reuse else 1
        preview(directory.parent, config, expected, arms, len(previous))
        if args.dry_run:
            with tempfile.TemporaryDirectory() as temp:
                folder = Path(temp).resolve()
                copy_inputs(folder, plan, args.agent == "codex", suite)
                materialize(folder, plan, suite)
                if args.command == "compare" and args.base:
                    commit = baseline(folder, args.base, suite.name)
                    installed(suite, ROOT / "skills", folder / "baseline/skills" / suite.name)
                    print(f"基线 {commit} 的目标 Skill 与现有依赖引用检查通过")
            return 0
        if args.agent == "codex" and not any(os.environ.get(key) for key in (
                "CODEX_AUTH_JSON_PATH", "CODEX_FORCE_AUTH_JSON", "OPENAI_API_KEY", "CODEX_API_KEY")):
            raise ValueError("请设置 CODEX_FORCE_AUTH_JSON=1 使用本地登录，或设置 OPENAI_API_KEY")
    directory.mkdir(parents=True)
    # 默认只使用本批新建的临时子目录，避免清理共享 jobs/ 或重评来源。
    scratch = directory / "_staging"
    if args.harbor_keep_jobs:
        folder = directory / "inputs"
    else:
        scratch.mkdir()
        folder = scratch / "inputs"
        jobs = scratch / "jobs"
    try:
        code = run_batch(args, expected, config, source, directory, folder, jobs, suite, previous)
    except (Exception, KeyboardInterrupt):
        if not args.harbor_keep_jobs:
            if jobs.exists() and any(jobs.iterdir()):
                print(f"未能完成证据提取，原始现场留在 {scratch}", file=sys.stderr)
            else:
                shutil.rmtree(scratch)
        raise
    if not args.harbor_keep_jobs:
        try:
            shutil.rmtree(scratch)
        except OSError as exc:
            summary = directory / "result.json"
            result = read(summary)
            result.update(exit_code=2, harbor_jobs_retained=None, cleanup_failed=True)
            write_json(summary, result)
            raise OSError(f"证据已保存，临时目录清理未完成 {scratch}") from exc
        print("本批原始 Job 和输入快照已清理。")
    return code


def run_batch(args, expected, config, source, directory, folder, jobs, suite, previous):
    regrade = source is not None
    plan = config["plan"]
    copy_inputs(folder, plan, not regrade and args.agent == "codex", suite)
    if fingerprints(suite, plan, not regrade and args.agent == "codex", folder) != config["inputs"]:
        raise ValueError("工作区输入在准备期间发生变化，请重新运行")
    materialize(folder, plan, suite)
    tasks = folder / "tasks"
    runs = {}
    if regrade:
        runs["重评"] = ("regrade", ["job", "regrade", source, "-p", tasks])
    else:
        variants = []
        if args.command == "compare" and args.base:
            commit = baseline(folder, args.base, suite.name)
            target = folder / "baseline/skills" / suite.name
            installed(suite, folder / "skills", target)
            config["base_commit"] = commit
            config["base_target"] = digest(target)
            variants.append((commit, "base", target, tasks))
        if config.get("without_skill"):
            control = folder / "control/tasks"
            control_prompts(tasks, expected, suite.name, control)
            variants.append(("无目标 Skill", "control", None, control))
        label = "工作区" if args.agent == "codex" else args.agent
        variants.append((label, args.agent, folder / "skills" / suite.name, tasks))
        for label, suffix, target, selected in variants:
            command = ["run", "-p", selected, "-a", args.agent, "-k", str(args.samples),
                       "-n", str(args.concurrency), "-q"]
            if args.agent == "codex":
                command += codex_options(args, folder, target, suite)
            runs[label] = (suffix, command)

    build(folder / "projects/workspace", ["agent", "verifier"])
    if config["project"] != "workspace":
        build(folder / "projects" / config["project"], ["verifier"] if regrade else ["agent", "verifier"])
    jobs.mkdir(parents=True, exist_ok=True)
    paths = {}
    failed = {}
    for label, (suffix, command) in runs.items():
        name = f"{directory.name}-{suffix}"
        print(f"{label} → {jobs / name}", flush=True)
        paths[label] = jobs / name
        try:
            subprocess.run([*HARBOR, *command, "--jobs-dir", jobs, "--job-name", name],
                           cwd=folder, check=True)
        except subprocess.CalledProcessError as exc:
            failed[label] = exc.returncode
            break
    return report(paths, folder, directory, expected, config, source=source, failed=failed, previous=previous)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, tarfile.TarError) as exc:
        print(f"评测未完成。{exc}", file=sys.stderr)
        sys.exit(2)
