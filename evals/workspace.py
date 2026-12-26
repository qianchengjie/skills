"""把套件的固定材料编译为 Harbor 的 steps/review/workdir 输入。"""
import os
from pathlib import Path
import re
import shutil
import subprocess

from suites import EVALS, IGNORE, ROOT


def copy_inputs(folder, plan, with_skills, suite):
    ignore = shutil.ignore_patterns(*IGNORE)
    names = {name for item in plan.values() for name in (item["source"], *item["cases"])}
    for name in names:
        shutil.copytree(EVALS / "tasks" / name, folder / "cases" / name, ignore=ignore)
    for project in {"workspace", suite.project_for(plan)}:
        shutil.copytree(EVALS / "projects" / project, folder / "projects" / project, ignore=ignore)
    if with_skills:
        shutil.copy(EVALS / "codex.toml", folder)
        for name in (suite.name, *suite.dependencies):
            shutil.copytree(ROOT / "skills" / name, folder / "skills" / name, ignore=ignore)


def restore(folder, bundle, spec):
    """本地导入固定对象，不留指向题目目录的 remote 或 FETCH_HEAD。"""
    folder.mkdir()
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}

    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)

    def git(*args):
        return subprocess.check_output(["git", *args], cwd=folder, env=env, text=True).strip()

    git("init", "-q", "--template=")
    git("fetch", "-q", "--no-write-fetch-head", str(bundle), "refs/heads/*:refs/remotes/input/*")
    git("checkout", "--quiet", "--detach", spec["target"])
    if git("rev-parse", "HEAD") != spec["target"]:
        raise ValueError("Git 输入与指定提交不符")
    if "base" in spec:
        git("merge-base", "--is-ancestor", spec["base"], "HEAD")


def materialize(folder, plan, suite):
    template = folder / "projects/workspace"
    for trial, item in plan.items():
        source = folder / "cases" / item["source"]
        task = folder / "tasks" / trial
        recipe = suite.inputs.get(item["source"])
        if recipe is None:
            shutil.copytree(source, task)
            continue
        step = task / "steps/review"
        workdir = step / "workdir"
        workdir.mkdir(parents=True)
        shutil.copy2(template / "task.toml", task)
        shutil.copytree(template / "tests", task / "tests")
        paths = []
        for name in recipe.variants[item["variant"]]:
            target = workdir / "inputs" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / "inputs" / name, target)
            paths.append(f"/app/inputs/{name}")
        if recipe.git:
            restore(workdir / "project", source / "project.bundle", recipe.git)
            shutil.copy2(workdir / "project/.git/HEAD", task / "tests/HEAD")
        # Harbor 仅向 Agent 上传 workdir，测试和预期输入位于独立验证器。
        shutil.copytree(workdir, task / "tests/expected", ignore=shutil.ignore_patterns(".git"))
        if recipe.git:
            shutil.copy2(template / "setup.sh", workdir / "setup.sh")
        prompt = (source / "instruction.md").read_text(encoding="utf-8")
        for local in re.findall(r"<skills-root>/([\w./-]+)", prompt):
            if (Path(local).is_absolute() or ".." in Path(local).parts
                    or ((folder / "skills").is_dir() and not (folder / "skills" / local).is_file())):
                raise ValueError(f"{source.name} 缺少依赖文件 {local}")
        bindings = {"skill-path": f"/runtime/skills/{suite.name}/SKILL.md", "skills-root": "/runtime/skills",
                    "input-dir": "/app/inputs", "inputs": "、".join(paths), "project": "/app/project"}
        text = re.sub(r"<(skill-path|skills-root|input-dir|inputs|project)>", lambda m: bindings[m[1]], prompt)
        (step / "instruction.md").write_text(text, encoding="utf-8")
