"""将审查者的显式判断附在 Harbor 样本上。机器检查与行为结论独立。"""
import fcntl
import sys

from evidence import redact, write_json
from records import VERDICTS, pair


HEADING = "## 行为结论"


def lines(config, samples, *, links=False):
    if config.get("agent") != "codex" or not config.get("plan"):
        return []
    rows = [HEADING, ""]
    for number, sample in enumerate(samples, 1):
        label = f"样本 {number}  {sample['group']}  {sample['task']}"
        if "origin" in sample:
            label += f"  复用 {sample['origin']}"
        elif links and sample.get("reviews"):
            label += f"  [审查依据与证据](evidence/review-{number}.md)"
        rows.append(f"- {label}")
        for case in config["plan"][sample["task"]]["cases"]:
            value = sample.get("reviews", {}).get(case, "待审查")
            rows.append(f"  - {case}  {value}")
    return rows


def record(batch, number, verdicts, evidence):
    if batch.resolve() != batch:
        raise ValueError("批次路径含符号链接")
    text = sys.stdin.read() if evidence == "-" else evidence
    if not text.strip():
        raise ValueError("请记录可见证据和审查理由，无法判断时说明缺口")
    with (batch / "run_config.json").open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        config, result = pair(batch)
        samples = result.get("samples", [])
        if (config.get("agent") != "codex" or config.get("skill") != batch.parent.name
                or not config.get("plan") or not 1 <= number <= len(samples)):
            raise ValueError("请核对 Harbor Codex 批次与报告中的样本编号")
        sample = samples[number - 1]
        if "origin" in sample or "reviews" in sample:
            raise ValueError("复用或已有审查结论的样本不能重复登记")
        values = {}
        for value in verdicts:
            name, sep, verdict = value.partition("=")
            if not sep or name in values or verdict not in VERDICTS:
                raise ValueError("请为每个题目只提供一个 题目=pass|fail|cannot_verify")
            values[name] = verdict
        if set(values) != set(config["plan"][sample["task"]]["cases"]):
            raise ValueError("请完整登记该样本的所有题目")
        if sample["code"] == 2 and any(v != "cannot_verify" for v in values.values()):
            raise ValueError("执行异常的样本只可登记 cannot_verify")
        note = batch / "evidence" / f"review-{number}.md"
        report = batch / "report.md"
        if not note.parent.is_dir() or note.resolve() != note or report.resolve() != report:
            raise ValueError("请在保留本地报告和证据的机器上登记")
        body = report.read_text(encoding="utf-8").partition("\n" + HEADING + "\n")[0]
        sample["reviews"] = values
        note.write_text(redact(text).strip() + "\n", encoding="utf-8")
        rows = lines(config, samples, links=True)
        report.write_text(body.rstrip() + "\n\n" + "\n".join(rows) + "\n", encoding="utf-8")
        write_json(batch / "result.json", result)
        print(f"已登记样本 {number} 的 {len(values)} 条行为结论。")
