"""只核对可定位的本地资源，内容取舍留给独立审查。"""
from collections import Counter, defaultdict
from pathlib import Path
import posixpath
import re
import subprocess
import unicodedata
from urllib.parse import unquote, urlsplit

from suites import ROOT


LINK = re.compile(r"\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)")
RESOURCE = re.compile(
    r"(?<![\w./-])((?:skills/[\w-]+/|(?:\.\.?/)*)"
    r"(?:scripts|references|assets)/[\w./-]+\.[a-zA-Z0-9]+)(?![\w/-])")


def documents(directory):
    yield directory / "SKILL.md"
    yield from sorted((directory / "references").rglob("*.md"))


def lines(text):
    fence = None
    for number, line in enumerate(text.splitlines(), 1):
        marker = re.match(r"^\s*([~]{3,}|[\x60]{3,})", line)
        if marker:
            if fence is None:
                fence = marker[1][0]
            elif marker[1][0] == fence:
                fence = None
            continue
        yield number, line, fence


def links(text):
    for number, line, fence in lines(text):
        if not fence:
            for match in LINK.finditer(line):
                url = urlsplit(match[1] or match[2])
                if not (url.scheme or url.netloc) and url.path:
                    yield number, unquote(url.path)
        for code in ([line] if fence else re.findall(r"\x60([^\x60]+)\x60", line)):
            for path in RESOURCE.findall(code):
                yield number, path


def resources(directories, selected=None):
    """以安装到容器的 Skill 目录为边界解析链接，同时检查依赖的引用。"""
    errors = []
    for name in selected or directories:
        root = directories[name]
        for file in documents(root):
            relative = file.relative_to(root)
            if not file.is_file() or file.is_symlink():
                errors.append(f"{name}/{relative} 入口或引用文件缺失")
                continue
            for number, path in links(file.read_text(encoding="utf-8")):
                virtual = path if path.startswith("skills/") else f"skills/{name}/{relative.parent}/{path}"
                parts = Path(posixpath.normpath(virtual)).parts
                location = f"{name}/{relative}:{number}"
                if path.startswith("/") or len(parts) < 2 or parts[0] != "skills" or parts[1] not in directories:
                    errors.append(f"{location} 目标超出已提供的 Skill 或依赖未声明 {path}")
                    continue
                dependency = directories[parts[1]]
                target = dependency.joinpath(*parts[2:])
                if not target.exists() or target.resolve() != target:
                    errors.append(f"{location} 找不到本地资源 {path}")
    if errors:
        raise ValueError("\n".join(dict.fromkeys(errors)))


def installed(suite, skills, target=None):
    directories = {name: skills / name for name in suite.dependencies}
    directories[suite.name] = target or skills / suite.name
    resources(directories)


def check(suites, skill):
    directories = {path.name: path for path in sorted((ROOT / "skills").iterdir()) if path.is_dir()}
    if skill and skill not in directories:
        raise ValueError(f"找不到 Skill {skill}")
    selected = [skill] if skill else directories
    for suite in suites.values():
        if not skill or skill in (suite.name, *suite.dependencies):
            installed(suite, ROOT / "skills")
    resources(directories, selected)
    subprocess.run([ROOT / "scripts/validate-all.sh", "--skills-only", *selected], check=True)
    for name in selected:
        directory = directories[name]
        files = list(documents(directory))
        size = sum(len(file.read_text(encoding="utf-8")) for file in files)
        print(f"{name}  正文及参考资料 {len(files)} 份，共 {size:,} 字符")
    print("套件、元数据、调用策略与本地资源检查完成。触发场景、职责范围和内容必要性由审查者判断。")


def passages():
    root = ROOT / "skills"
    for directory in sorted(root.iterdir()):
        if not directory.is_dir():
            continue
        for file in documents(directory):
            metadata = file.name == "SKILL.md"
            for number, line, fence in lines(file.read_text(encoding="utf-8")):
                if metadata and number > 1 and line.strip() == "---":
                    metadata = False
                if fence or line.startswith("#") or (metadata and not line.startswith("description: ")):
                    continue
                text = line.strip().removeprefix("description: ")
                normalized = re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", text).casefold())
                if len(normalized) >= 18:
                    grams = {normalized[i:i + 3] for i in range(len(normalized) - 2)}
                    yield directory.name, f"{file.relative_to(root)}:{number}", text, grams


def duplicates(skill, limit):
    """用字符三元组召回可能复用的段落，完全不参与评测分数。"""
    if skill and not (ROOT / "skills" / skill / "SKILL.md").is_file():
        raise ValueError(f"找不到 Skill {skill}")
    index = defaultdict(list)
    seen = []
    candidates = {True: [], False: []}
    for name, location, text, grams in passages():
        hits = Counter(i for gram in grams for i in index[gram])
        for i, count in hits.items():
            other, path, excerpt, size = seen[i]
            if skill and skill not in (name, other):
                continue
            score = 2 * count / (size + len(grams))
            if score >= 0.45:
                candidates[name == other].append((score, path, excerpt, location, text))
        for gram in grams:
            index[gram].append(len(seen))
        seen.append((name, location, text, len(grams)))

    print("仅列出文字相似候选。请人工核对触发条件、责任归属和预期动作，决定是否重复或需要保留。")
    for same, group in candidates.items():
        print(f"\n{'同一' if same else '不同'} Skill  候选 {len(group)}  最多显示 {limit} 对")
        for score, left, a, right, b in sorted(group, reverse=True)[:limit]:
            print(f"{score:.0%}  {left}  {a[:110]}\n     {right}  {b[:110]}")
