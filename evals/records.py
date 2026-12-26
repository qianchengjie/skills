"""离线比较只使用可随 Git 分享的配置和样本，不读取本地证据。"""
import json
import math
import re
from statistics import mean, median

from suites import identifier


VERDICTS = ("pass", "fail", "cannot_verify")
USAGE = ("input_tokens", "cache_tokens", "output_tokens")
CALLS = ("tool_calls", "subagent_spawns", "subagent_followups")
TOTALS = (*USAGE, *CALLS)
GIT = ("git_commits", "changed_files")


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sample(group, task, code, metrics):
    seconds, *usage = metrics or (None, None, None, None)
    return {"group": group, "task": task, "code": code, "agent_seconds": seconds,
            **dict(zip(USAGE, usage, strict=True))}


def summarize(group, task, samples, planned):
    valid = [s for s in samples if s["code"] != 2]
    times = [s["agent_seconds"] for s in valid]
    totals = {}
    for key in TOTALS:
        items = [s[key] for s in valid]
        totals[key] = sum(items) if items and None not in items else None
    return {
        "group": group, "task": task, "planned": planned, "received": len(samples),
        "passed": sum(s["code"] == 0 for s in samples),
        "failed": sum(s["code"] == 1 for s in samples),
        "errors": len(samples) - len(valid),
        "median_agent_seconds": round(median(times), 3) if times and None not in times else None,
        **totals,
    }


def pair(directory):
    config = read(directory / "run_config.json")
    result = read(directory / "result.json")
    if not all(isinstance(data, dict) and data.get("run_id") == directory.name for data in (config, result)):
        raise ValueError(f"评测摘要与目录不匹配 {directory}")
    return config, result


def load(directory, run_id):
    path = directory / identifier(run_id)
    if path.resolve().parent != directory or not all(
            (path / name).is_file() for name in ("run_config.json", "result.json")):
        raise ValueError(f"找不到 {directory.name} 的两份摘要 {run_id}")
    config, result = pair(path)
    if config.get("agent") == "skill_eval":
        raise ValueError(f"{run_id} 缺少 Harbor 轨迹和运行配置，只能用 history 查看")
    if config.get("command") not in ("run", "compare") or result.get("exit_code") not in (0, 1):
        raise ValueError(f"{run_id} 是重评或异常批次，不能用作基线")
    if not config.get("inputs") or not result.get("samples"):
        raise ValueError(f"{run_id} 缺少输入指纹或逐次样本，只能用 history 查看")
    if config.get("skill") != directory.name:
        raise ValueError(f"{run_id} 与 Skill 不匹配")
    agent = config.get("agent")
    inputs = config["inputs"]
    expected = config.get("samples_per_task")
    if (not isinstance(expected, dict) or not expected
            or not all(type(n) is int and n > 0 for n in expected.values())
            or not isinstance(inputs, dict) or not isinstance(inputs.get("tasks"), dict)
            or set(inputs["tasks"]) != set(expected)):
        raise ValueError(f"{run_id} 缺少完整的题目指纹或采样计划")
    hashes = [inputs.get("project"), inputs.get("harness"), *inputs["tasks"].values()]
    plan = config.get("plan")
    if plan is not None:
        if not isinstance(plan, dict) or plan.keys() != expected.keys():
            raise ValueError(f"{run_id} 缺少完整的任务计划")
        rubrics = inputs.get("rubrics")
        if not isinstance(rubrics, dict):
            raise ValueError(f"{run_id} 缺少审查依据指纹")
        hashes.extend([inputs.get("workspace"), *rubrics.values()])
        for task, item in plan.items():
            if (not isinstance(item, dict) or not isinstance(item.get("cases"), list) or not item["cases"]
                    or not set(item["cases"]) <= rubrics.keys() or len(item["cases"]) != len(set(item["cases"]))):
                raise ValueError(f"{run_id} 的 {task} 缺少完整的审查计划")
            source, variant = identifier(item.get("source")), identifier(item.get("variant"))
            if task != (source if variant == "default" else f"{source}-{variant}"):
                raise ValueError(f"{run_id} 的任务与输入版本不一致")
    if agent == "codex":
        dependencies = inputs.get("dependencies")
        if not isinstance(dependencies, dict) or set(dependencies) != set(config.get("dependencies") or []):
            raise ValueError(f"{run_id} 依赖指纹不完整")
        hashes.extend([inputs.get("target"), inputs.get("codex"), *dependencies.values()])
    if any(not isinstance(value, str) or not re.fullmatch("[a-f0-9]{64}", value) for value in hashes):
        raise ValueError(f"{run_id} 输入指纹不完整")
    if not all(isinstance(result.get(key), list) and all(isinstance(s, dict) for s in result[key])
               for key in ("samples", "machine_checks")):
        raise ValueError(f"{run_id} 缺少机器检查或采样记录")
    group = "工作区" if agent == "codex" else agent
    selected = [s for s in result["samples"] if s["group"] == group]
    if set(expected) != {s["task"] for s in selected}:
        raise ValueError(f"{run_id} 题目不完整")
    for row in selected:
        if type(row.get("code")) is not int or row["code"] not in (0, 1):
            raise ValueError(f"{run_id} 有异常样本")
        if "reviews" in row:
            reviews = row["reviews"]
            if (not plan or not isinstance(reviews, dict) or set(reviews) != set(plan[row["task"]]["cases"])
                    or any(v not in VERDICTS for v in reviews.values())):
                raise ValueError(f"{run_id} 存在不完整的审查结论")
        for key in ("agent_seconds", *TOTALS, *GIT):
            value = row[key]
            if value is not None and (type(value) not in (int, float) or not math.isfinite(value) or value < 0):
                raise ValueError(f"{run_id} 样本指标无效 {key}")
    for task, count in expected.items():
        records = [s for s in selected if s["task"] == task]
        rows = [r for r in result["machine_checks"] if r["task"] == task and r["group"] == group]
        if len(records) != count or rows != [summarize(group, task, records, count)]:
            raise ValueError(f"{run_id} 的 {task} 汇总与样本不一致")
    return config, selected


def compatible(old, current, tasks, *, same_target=False, same_count=True):
    """目标 Skill 允许变化。只有追加采样才要求它也完全相同。"""
    settings = ["skill", "harbor_version"]
    fields = ["harness"]
    if current.get("plan"):
        fields.append("workspace")
    if not current.get("plan") or any(current["plan"][t]["project"] != "workspace" for t in tasks):
        settings.append("project")
        fields.append("project")
    if old.get("agent") != current.get("agent"):
        raise ValueError(f"与 {old['run_id']} 的 agent 不兼容")
    if current.get("agent") == "codex":
        settings += ["codex_version", "model", "effort", "dependencies"]
        fields += ["codex", "dependencies"]
        if same_target:
            fields.append("target")
    differences = [key for key in settings if key not in old or old[key] != current.get(key)]
    for key in fields:
        if key not in old["inputs"] or old["inputs"][key] != current["inputs"].get(key):
            differences.append(key)
    for task in tasks:
        if current.get("plan"):
            item = current["plan"][task]
            existing = old.get("plan", {}).get(task, {})
            if any(existing.get(key) != item[key] for key in ("source", "variant", "project")):
                differences.append(f"tasks/{task}")
            for case in item["cases"]:
                if (case not in existing.get("cases", [])
                        or old["inputs"].get("rubrics", {}).get(case) != current["inputs"]["rubrics"][case]):
                    differences.append(f"rubric/{case}")
        if (not old["inputs"]["tasks"].get(task)
                or old["inputs"]["tasks"][task] != current["inputs"]["tasks"].get(task)):
            differences.append(f"tasks/{task}")
        elif same_count and old["samples_per_task"].get(task) != current["samples_per_task"].get(task):
            differences.append(f"{task} 采样数")
    if differences:
        raise ValueError(f"与 {old['run_id']} 不兼容，差异项为 " + "、".join(differences))


def reuse(directory, run_id, config, *, append=False):
    old, samples = load(directory, run_id)
    tasks = config["samples_per_task"]
    compatible(old, config, tasks, same_target=append, same_count=not append)
    if append:
        config.update(append_from=run_id, new_samples_per_task=tasks,
                      samples_per_task={name: n + old["samples_per_task"][name] for name, n in tasks.items()})
    else:
        config.update(reuse_from=run_id, base_target=old["inputs"]["target"])
    # 仅复制公开指标。对比批次一律取工作区组，避免把上次基线再算一次。
    return [{"group": s["group"] if append else "历史基线", "origin": identifier(s.get("origin", run_id)),
             **({"reviews": {name: s["reviews"][name] for name in config["plan"][s["task"]]["cases"]}}
                if "reviews" in s else {}),
             **{key: s[key] for key in ("task", "code", "agent_seconds", *TOTALS, *GIT)}}
            for s in samples if s["task"] in tasks]


def comparison(before, after, tasks):
    """逐题及合并样本的差值。每次试验权重相同，缺测不补零。"""
    changes = []
    for task in [*sorted(tasks), None]:
        groups = [[s for s in group if s["task"] in tasks and (task is None or s["task"] == task)]
                  for group in (before, after)]
        old, new = groups
        if not old or len(old) != len(new) or any(s["code"] == 2 for s in old + new):
            return []
        delta = {"task": task, "samples_per_group": len(old),
                 "pass_rate_pp": round(100 * (mean(s["code"] for s in old) - mean(s["code"] for s in new)), 3)}
        for key in ("agent_seconds", *TOTALS, *GIT):
            values = [[s[key] for s in group] for group in groups]
            delta[key] = (None if any(None in items for items in values)
                          else round(mean(values[1]) - mean(values[0]), 3))
        changes.append(delta)
    return changes


def change_table(changes):
    if not changes:
        return ["两组样本不完整，未计算差值。"]
    lines = ["## 版本差异", "", "新组减基线。机器检查通过率用百分点，其余为每次试验均值的变化。", "",
             "| 题目 | 每组次数 | 通过率 | 秒 | 输入 | 其中缓存 | 输出 | 工具 | 派发 | 续派 |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for delta in changes:
        cells = ["—" if delta[key] is None else f"{delta[key]:+,.1f}"
                 for key in ("pass_rate_pp", "agent_seconds", *TOTALS)]
        lines.append(f"| {delta['task'] or '合计'} | {delta['samples_per_group']} | " + " | ".join(cells) + " |")
    return lines


def preview(directory, config, expected, arms, reused):
    plan = config["plan"]
    cases = list(dict.fromkeys(case for item in plan.values() for case in item["cases"]))
    print(f"{config['skill']}  Harbor {config['agent']}  {len(cases)} 道题  {', '.join(cases)}  "
          f"新运行 {sum(expected.values()) * arms} 次（{arms} 组）  复用 {reused} 次", flush=True)
    if config["agent"] != "codex":
        print("不调用模型。")
        return
    print(f"{config['model']}  {config['effort']}  并行上限 {config['concurrency']}")
    # 每题只取最近一个相容的工作区组，复用或追加不会重复累加历史批次。
    estimates = {}
    for path in sorted(directory.glob("*/result.json"), reverse=True):
        if len(estimates) == len(expected):
            break
        try:
            old, records = load(directory, path.parent.name)
        except (OSError, KeyError, TypeError, ValueError):
            continue
        for task in expected.keys() - estimates.keys():
            try:
                compatible(old, config, [task], same_count=False)
            except ValueError:
                continue
            group = [s for s in records if s["task"] == task]
            keys = (*USAGE, "agent_seconds")
            if group and all(s[key] is not None for s in group for key in keys):
                estimates[task] = (old["run_id"], [median(s[key] for s in group) for key in keys])
    totals = [0] * 4
    for task, count in expected.items():
        item = plan[task]
        if item["cases"] != [task]:
            print(f"  {', '.join(item['cases'])}  →  {task}（{item['variant']}）")
        if task not in estimates:
            print(f"  {task} × {count * arms}  估算未知，缺少兼容用量记录")
            continue
        run_id, costs = estimates[task]
        print(f"  {task} × {count * arms}  参考 {run_id}，单次输入 {costs[0]:,.0f}，输出 {costs[2]:,.0f}")
        totals = [total + cost * count * arms for total, cost in zip(totals, costs, strict=True)]
    if estimates:
        label = "合计" if len(estimates) == len(expected) else "已知部分"
        print(f"按历史中位数估算{label}，输入 {totals[0]:,.0f}（含缓存 {totals[1]:,.0f}），输出 {totals[2]:,.0f}，"
              f"累计 Agent 用时 {totals[3]:,.1f} 秒。", flush=True)
