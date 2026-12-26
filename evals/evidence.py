"""从单次 Harbor 运行提取行为审查所需的本地证据。"""
from collections import Counter
import json
import os
import re


LOG_LIMIT = 64 * 1024
SECRET_KEY = re.compile(
    r"(?:^|[_-])(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|"
    r"authorization|password|cookie|client[_-]?secret)$", re.I)
SECRET_TEXT = re.compile(
    r"""(?i)(\b(?:bearer\s+|(?:[\w-]*api[_-]?key|access_token|refresh_token|id_token|"""
    r"""password|client_secret|cookie)["']?\s*[:=]\s*["']?))([^\s"';,}]+)""")


def redact(text):
    for key in ("OPENAI_API_KEY", "CODEX_API_KEY", "SKILL_EVAL_PROXY"):
        value = os.environ.get(key)
        if value:
            text = text.replace(value, "[REDACTED]")
    return SECRET_TEXT.sub(r"\1[REDACTED]", text)


def scrub(value):
    if isinstance(value, dict):
        return {key: "[REDACTED]" if SECRET_KEY.search(key) else scrub(item)
                for key, item in value.items() if key not in {"reasoning_content", "reasoning", "encrypted_content"}}
    if isinstance(value, list):
        return [scrub(item) for item in value]
    return redact(value) if isinstance(value, str) else value


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_suffix(".json.tmp")
    pending.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(path)


def regular(path):
    # 不跟随交付目录中指向其他本机文件的链接。
    if path.resolve() != path.absolute():
        raise ValueError(f"证据路径包含符号链接 {path}")
    return path.is_file()


def logs(source, target, *names):
    for name in names:
        path = source / name
        if not regular(path) or not path.stat().st_size:
            continue
        with path.open("rb") as stream:
            data = stream.read(LOG_LIMIT + 1)
        text = redact(data.decode("utf-8", errors="replace")).encode("utf-8")
        if len(data) > LOG_LIMIT or len(text) > LOG_LIMIT:
            marker = "\n[日志已截断]\n".encode("utf-8")
            text = text[:LOG_LIMIT - len(marker)].rpartition(b"\n")[0] + marker
        target.mkdir(parents=True, exist_ok=True)
        (target / path.name).write_bytes(text)


def document(source, target):
    if not regular(source):
        raise FileNotFoundError(source)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(redact(source.read_text(encoding="utf-8")), encoding="utf-8")
    return target


def project(source, target, patterns):
    # 只复制套件声明的文本文件，排除交付物中的 Git 数据与凭据文件。
    if not source.is_dir():
        return
    for pattern in patterns:
        for path in source.glob(pattern):
            relative = path.relative_to(source)
            if any(p in (".git", "node_modules") or p.startswith(".env") for p in relative.parts):
                continue
            if regular(path):
                document(path, target / relative)


def collect_step(source, target, step, patterns):
    logs(source, target, "verifier/test-stdout.txt", "verifier/test-stderr.txt", "agent/codex.txt")
    project(source / "artifacts/app", target / "app", patterns)
    rewards = (step.get("verifier_result") or {}).get("rewards")
    if rewards is not None:
        write_json(target / "reward.json", rewards)
    trajectory = source / "agent/trajectory.json"
    if not regular(trajectory):
        return []
    trace = scrub(json.loads(trajectory.read_text(encoding="utf-8")))
    write_json(target / "trajectory.json", trace)
    return list(trajectories(trace))


def trajectories(trace):
    yield trace
    for child in trace.get("subagent_trajectories") or []:
        yield from trajectories(child)


def changes(source, target):
    # 仅消费隔离验证器输出的事实，不在宿主机运行交付仓库的 Git 命令。
    path = source / "verifier/changes.json"
    if not regular(path):
        return None
    data = scrub(json.loads(path.read_text(encoding="utf-8")))
    write_json(target / "changes.json", data)
    return data


def trace_id(agent):
    # 单角色的 ATIF 1 可能仅有 session_id。子角色共享根会话，须使用各自的轨迹 ID。
    role = (agent["agent"].get("extra") or {}).get("agent_path", "/root")
    return agent.get("trajectory_id") or (agent.get("session_id") if role == "/root" else None)


def behavior(agents, target, history):
    """ATIF 续跑会重放已见步骤。只对可核对的相同前缀做差。"""
    if not agents:
        return None
    lines = ["# 本轮可观察动作", "", "步骤号对应同目录的 trajectory.json。以下答复是被评测对象的输出。", ""]
    calls = Counter()
    complete = True
    for agent in agents:
        role = (agent["agent"].get("extra") or {}).get("agent_path", "/root")
        identity = trace_id(agent)
        lines.extend([f"## {role}  {identity or '缺少 ID'}", ""])
        steps = agent.get("steps")
        seen = history.get(identity, [])
        if not identity or not steps or steps[:len(seen)] != seen:
            complete = False
            lines.extend(["缺少轨迹步骤或与已见历史不一致，本轮增量未知。", ""])
            continue
        history[identity] = steps
        actions = [s for s in steps[len(seen):] if s.get("source") == "agent"]
        if not actions:
            lines.extend(["无新增动作。", ""])
            continue
        numbers = "、".join(str(s["step_id"]) for s in actions)
        lines.extend([f"{'同一 ID 新增' if seen else '首次观察到'} Agent 步骤 {numbers}。", ""])
        for action in actions:
            for call in action.get("tool_calls") or []:
                name = call["function_name"]
                calls[name] += 1
                detail = ""
                arguments = call.get("arguments") or {}
                if name in ("exec", "exec_command", "shell_command", "shell") and isinstance(arguments, dict):
                    detail = arguments.get("input") or arguments.get("cmd") or arguments.get("command") or ""
                if name in ("spawn_agent", "followup_task", "send_message"):
                    if isinstance(arguments, dict):
                        detail = arguments.get("task_name") or arguments.get("target") or ""
                    results = (action.get("observation") or {}).get("results") or []
                    for result in results:
                        if result.get("source_call_id") == call.get("tool_call_id"):
                            for ref in result.get("subagent_trajectory_ref") or []:
                                detail += f"  {ref.get('trajectory_id', '')}"
                lines.append(f"- 步骤 {action['step_id']}  {name}")
                if detail:
                    lines.extend("      " + line for line in str(detail).splitlines())
        last = actions[-1]
        response = last.get("message")
        if not last.get("tool_calls") and isinstance(response, str) and response.strip():
            lines.extend(["", f"本轮最后可见答复（步骤 {last['step_id']}）", ""])
            lines.extend("    " + line for line in response.splitlines())
        lines.append("")
    (target / "behavior.md").write_text("\n".join(lines), encoding="utf-8")
    if complete:
        return {"tool_calls": calls.total(), "subagent_spawns": calls["spawn_agent"],
                "subagent_followups": calls["followup_task"]}
