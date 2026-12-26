"""汇总 Harbor 的原始步骤结果。只统计确定性断言，不根据对话内容评分。"""
from collections import Counter
from datetime import datetime
from urllib.parse import quote

import reviews
from evidence import behavior, changes as git_changes, collect_step, document, logs, project, trace_id, write_json
from records import CALLS, TOTALS, change_table, comparison, compatible, load, pair, read, sample, summarize
from suites import task_steps


def metrics(trial):
    # 续跑后的 ATIF 包含前一轮。Harbor step_results 已按轮扣除历史用量。
    seconds = 0
    tokens = [0, 0, 0]
    for step in trial.get("step_results") or [trial]:
        times = step.get("agent_execution")
        if not times or not times.get("finished_at"):
            return None
        seconds += (datetime.fromisoformat(times["finished_at"]) -
                    datetime.fromisoformat(times["started_at"])).total_seconds()
        usage = step.get("agent_result") or {}
        for index, name in enumerate(("n_input_tokens", "n_cache_tokens", "n_output_tokens")):
            value = usage.get(name)
            tokens[index] = None if value is None or tokens[index] is None else tokens[index] + value
    return seconds, *tokens


def inspect_trial(trial, expected_steps, config=None):
    problems = []
    steps = trial.get("step_results") or []
    if trial.get("exception_info"):
        return 2, trial["exception_info"]["exception_type"]
    if config and config.get("agent"):
        actual = trial.get("agent_info") or {}
        if actual.get("name") != config["agent"]:
            return 2, "Agent 与计划不符"
        if config["agent"] == "codex":
            model = actual.get("model_info") or {}
            qualified = f"{model.get('provider')}/{model.get('name')}"
            if (actual.get("version") != config["codex_version"]
                    or config["model"] not in (qualified, model.get("name"))):
                return 2, "Codex 版本或模型与计划不符"
    if [step.get("step_name") for step in steps] != expected_steps:
        return 2, "步骤记录不完整"
    for step in steps or [trial]:
        prefix = step.get("step_name", "trial")
        error = step.get("exception_info")
        if error:
            return 2, error["exception_type"]
        rewards = (step.get("verifier_result") or {}).get("rewards")
        if not isinstance(rewards, dict) or not rewards or trial.get("reward_valid") is not True:
            return 2, "缺少有效评分"
        if any(value not in (0, 1) for value in rewards.values()):
            return 2, f"{prefix} 评分需要 0 或 1"
        problems.extend(f"{prefix}/{key}" for key, value in rewards.items() if value != 1)
    return (1, "、".join(problems)) if problems else (0, "通过")


def table(rows):
    lines = ["| 组别 | 任务 | 机器检查 | 异常 | 中位秒 | 输入 | 其中缓存 | 输出 | 工具 | 派发 | 续派 |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for row in rows:
        seconds = row["median_agent_seconds"]
        elapsed = "—" if seconds is None else f"{seconds:.1f}"
        tokens = ["—" if row.get(key) is None else f"{row[key]:,}" for key in TOTALS]
        lines.append(f"| {row['group'][:12]} | {row['task']} | {row['passed']}/{row['received']} | "
                     f"{row['errors']} | {elapsed} | " + " | ".join(tokens) + " |")
    return lines


def history(directory):
    # 只依赖可随 Git 分享的两个文件，允许在没有本地 Job 的机器上查阅。
    count = 0
    for path in sorted(directory.glob("*/result.json")):
        config, result = pair(path.parent)
        revision = config["git_commit"][:12] + ("*" if config["modified_inputs"] else "")
        if digest := config.get("inputs", {}).get("target"):
            revision += f"  Skill {digest[:12]}"
        elif "inputs" not in config:
            revision += "  旧格式，仅供查看"
        if config.get("agent") == "skill_eval":
            print(f"\n{result['run_id']}  {config['command']}  {revision}")
            print("历史批次，仅供查看")
            for i, item in enumerate(config["trials"], 1):
                for case in item["tasks"]:
                    verdict = result["reviews"].get(str(i), {}).get(case, "未审查")
                    print(f"  {item['group']}  {case}  {item['variant']}  {verdict}")
            count += 1
            continue
        retention = ""
        if result.get("cleanup_failed"):
            retention = "  清理未完成"
        elif "harbor_jobs_retained" in result:
            retention = "  执行机保留原始 Job" if result["harbor_jobs_retained"] else "  未保留原始 Job"
        print(f"\n{result['run_id']}  {config['command']}  {revision}  "
              f"{config.get('model', config.get('agent', '重评'))}  退出码 {result['exit_code']}{retention}")
        print("\n".join([*table(result["machine_checks"]), *reviews.lines(config, result.get("samples", []))]))
        count += 1
    if not count:
        print(f"尚无评测摘要 {directory}")


def version(config):
    commit = config.get("git_commit", "")[:12] + ("*" if config.get("modified_inputs") else "")
    target = config.get("inputs", {}).get("target")
    detail = f"批次 {config['run_id']}  Git {commit}"
    if target:
        return f"{detail}  Skill {target[:12]}  {config['model']}  {config['effort']}"
    return f"{detail}  {config.get('agent', '重评')}"


def comparison_note(before, after):
    if before and before == after:
        return "两组使用同一份 Skill 内容，差值仅反映本次试验差异。"
    return "差值描述本次样本，不能单独证明某个版本更好。"


def diff(directory, left, right, selected):
    old, before = load(directory, left)
    current, after = load(directory, right)
    tasks = set(current["samples_per_task"])
    if selected:
        plan = current.get("plan", {name: {"cases": [name]} for name in tasks})
        unknown = set(selected) - {case for item in plan.values() for case in item["cases"]}
        if unknown:
            raise ValueError(f"新批次没有这些题目 {sorted(unknown)}")
        tasks = {key for key, item in plan.items() if set(selected).intersection(item["cases"])}
    if not selected and set(old["samples_per_task"]) != tasks:
        raise ValueError("两份摘要的题目不同，请用 --task 指定共同题目")
    compatible(old, current, tasks)
    rows = []
    for label, config, samples in [("基线", old, before), ("新组", current, after)]:
        print(f"{label} {version(config)}")
        for row in samples:
            if row["task"] in tasks:
                for case, verdict in row.get("reviews", {}).items():
                    if not selected or case in selected:
                        print(f"  {row['task']}  {case}  {verdict}")
        for task in sorted(tasks):
            rows.append(summarize(label, task, [s for s in samples if s["task"] == task],
                                  config["samples_per_task"][task]))
    print("\n".join([*table(rows), "", *change_table(comparison(before, after, tasks))]))
    print(comparison_note(old["inputs"].get("target"), current["inputs"].get("target")))


def trial_evidence(path, trial, label, folder, saved, run_config, link):
    """按声明的步骤顺序提取单次试验的本地材料，返回可分享的数值记录。"""
    details = []
    name = trial["task_name"]
    evidence = saved.parent
    patterns = run_config.get("evidence_files", [])
    root = "control/tasks" if label == "无目标 Skill" else "tasks"
    task = folder / root / name
    materials = evidence / root / name
    rubrics = []
    for case in run_config.get("plan", {}).get(name, {"cases": [name]})["cases"]:
        original = folder / "cases" / case if run_config.get("plan") else task
        rubric = document(original / "rubric.md", evidence / "tasks" / case / "rubric.md")
        rubrics.append(f"[{case} 审查依据]({link(rubric)})")
    project(task / "steps/review/workdir", materials / "workdir", ["**/*"])
    steps = task_steps(task)
    code, message = inspect_trial(trial, steps, run_config)
    usage = None if run_config.get("command") == "regrade" or code == 2 else metrics(trial)
    record = sample(label, name, code, usage)
    agent = trial.get("agent_info") or {}
    model = (agent.get("model_info") or {}).get("name", "")
    trial_dir = saved / path.parent.name
    trial_dir.mkdir(exist_ok=True)
    logs(path.parent, trial_dir, "trial.log", "exception.txt")
    details.append(f"- [{path.parent.name}]({link(trial_dir)}/)　机器检查 {message}"
                   f"　{agent.get('name', '')} {agent.get('version', '')} {model}"
                   "　" + "　".join(rubrics))
    step_data = {s.get("step_name"): s for s in trial.get("step_results") or [trial]}
    seen = {}
    calls = []
    for step in steps or [None]:
        part = f"steps/{step}" if step else "."
        prompt = document(task / part / "instruction.md", materials / part / "instruction.md")
        target = trial_dir / part
        agents = collect_step(path.parent / part, target, step_data.get(step, {}), patterns)
        calls.append(behavior(agents, target, seen))
        info = f"  - [{step or name}]({link(prompt)})"
        if (materials / "workdir").is_dir():
            info += f"　[本题材料]({link(materials / 'workdir')}/)"
        git = git_changes(path.parent / part, target)
        if git:
            info += (f"　[Git {git['base'][:12]} → {git['head'][:12]}]({link(target / 'changes.json')})"
                     f"　{len(git['commits'])} 个提交，{len(git['paths'])} 个差异文件，"
                     f"工作区 {len(git['worktree'])} 项")
        for file, title in [("reward.json", "评分"), ("app", "交付代码"),
                            ("test-stdout.txt", "验证日志"), ("behavior.md", "本轮动作和答复"),
                            ("trajectory.json", "轨迹")]:
            if (target / file).exists():
                info += f"　[{title}]({link(target / file)})"
        if agents:
            ids = [f"{(a['agent'].get('extra') or {}).get('agent_path', '/root')} "
                   f"`{trace_id(a) or '缺少 ID'}`" for a in agents]
            info += "　" + "、".join(ids)
        else:
            info += "　无轨迹"
        details.append(info)
    for key in CALLS:
        record[key] = sum(c[key] for c in calls) if all(calls) else None
    record["git_commits"] = len(git["commits"]) if git else None
    record["changed_files"] = len(git["paths"]) if git else None
    return record, details


def report(paths, folder, directory, expected, run_config, source=None, failed=None, previous=()):
    def link(path):
        return quote(path.relative_to(directory).as_posix())

    keep = run_config.get("harbor_keep_jobs", False)
    rows = []
    samples = list(previous)
    evidence = directory / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    patterns = run_config.get("evidence_files", [])
    if patterns:
        project(folder / "projects" / run_config["project"] / "project", evidence / "project", patterns)
    details = ["[本地证据](evidence/)"]
    if (evidence / "project").is_dir():
        details.append("[初始项目](evidence/project/)")
    if keep:
        details.append(f"[输入快照]({folder.as_uri()})")
    details.append("")
    if source:
        details.extend([f"重评 [原始 Job {source.name}]({source.as_uri()})，未再次运行 Agent。", ""])
    exit_code = max((s["code"] for s in previous), default=0)
    groups = list(paths)
    if previous:
        if "reuse_from" in run_config:
            groups.insert(0, "历史基线")
        origins = "、".join(sorted({s["origin"] for s in previous}))
        details.extend([f"复用 {len(previous)} 次既有样本。历史行为证据请在来源批次 {origins} 查看。", ""])
    for label, job in paths.items():
        saved = evidence / job.name
        saved.mkdir(exist_ok=True)
        logs(job, saved, "job.log")
        details.extend([f"## {label}", "", f"[诊断记录]({link(saved)}/)", ""])
        if keep and job.is_dir():
            details.extend([f"[Harbor Job]({job.as_uri()})", ""])
        if failed and label in failed:
            exit_code = 2
            details.extend([f"Harbor 命令异常退出，退出码 {failed[label]}。", ""])
            if not (job / "result.json").exists():
                if any(job.glob("*/")):
                    raise ValueError(f"缺少 Job 结果，无法完整提取 Trial 证据 {job}")
                continue
        result = read(job / "result.json")
        trials = {p: read(p) for p in sorted(job.glob("*/result.json"))}
        actual = Counter(trial["task_name"] for trial in trials.values())
        stats = result["stats"]
        if (not result.get("finished_at") or actual != expected or len(trials) != result["n_total_trials"]
                or stats["n_errored_trials"] or stats["n_cancelled_trials"]):
            message = (f"Job 未正常完成，异常 {stats['n_errored_trials']} 次，取消 {stats['n_cancelled_trials']} 次。"
                       f"计划 {dict(expected)}，收到 {dict(actual)}。")
            print(message)
            details.extend([message, ""])
            exit_code = 2
        for path, trial in trials.items():
            name = trial["task_name"]
            if name not in expected:
                continue
            record, notes = trial_evidence(path, trial, label, folder, saved, run_config, link)
            samples.append(record)
            notes[0] = f"- 样本 {len(samples)}　" + notes[0].removeprefix("- ")
            details.extend(notes)
            exit_code = max(exit_code, record["code"])
        details.append("")
    for label in groups:
        for task, planned in sorted(run_config.get("samples_per_task", expected).items()):
            subset = [s for s in samples if s["task"] == task and s["group"] == label]
            rows.append(summarize(label, task, subset, planned))
    summary = [version(run_config)]
    if run_config.get("base_target"):
        ref = run_config.get("base_commit", run_config.get("reuse_from"))
        summary.append(f"基线 {ref}  Skill {run_config['base_target'][:12]}")
    if run_config.get("without_skill"):
        summary.append("对照组省略目标 Skill 与显式调用行，保留相同任务正文和依赖。")
    if run_config.get("append_from"):
        summary.append(f"在批次 {run_config['append_from']} 上追加采样，表中包含历史样本。")
    summary.extend(["", *table(rows)])
    # 仅输出白名单字段。原始 Job 中的命令、路径、日志和对话留在本机。
    result = {"run_id": directory.name, "exit_code": exit_code, "machine_checks": rows, "samples": samples,
              "harbor_jobs_retained": keep and any(job.is_dir() for job in paths.values())}
    if run_config.get("command") == "compare":
        before = [s for s in samples if s["group"] != "工作区"]
        after = [s for s in samples if s["group"] == "工作区"]
        result["changes"] = comparison(before, after, expected) if exit_code != 2 else []
        summary.extend(["", *change_table(result["changes"]), "",
                        comparison_note(run_config.get("base_target"), run_config.get("inputs", {}).get("target"))])
    lines = [f"# {run_config.get('skill', 'Skill')} 评测", "", *summary, "",
             "机器检查逐轮核对断言。中位秒为 Agent 用时。Token 和调用次数按组求和，输入含缓存。"
             "派发与续派分别统计 spawn_agent 和 followup_task 调用。缺测显示为 —。", "",
             "只读材料的机器检查只验证文件终态及指定的 Git HEAD。行为结论由审查者单独登记。", "",
             "## 独立审查", "",
             "逐题对照用户请求、审查依据和交付版本。先分别检查每组，再比较差异。"
             "按本轮新增动作和最终答复判断职责、授权及交付，引用提交号或会话 ID 与步骤号。"
             "证据不足时注明无法判断，未触发的分支注明未覆盖。", "", *details, *reviews.lines(run_config, samples, links=True), ""]
    (directory / "report.md").write_text("\n".join(lines), encoding="utf-8")
    write_json(directory / "run_config.json", run_config)
    write_json(directory / "result.json", result)
    print("\n".join(summary))
    print(f"机器检查结果与待审查证据见 {directory / 'report.md'}")
    print(f"可选提交的摘要为 {directory / 'result.json'} 和同目录下的 run_config.json")
    return exit_code
