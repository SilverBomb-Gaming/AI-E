from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def _run(tmp_path: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "aie.adk", "--home", str(tmp_path / "home"), "--project", str(tmp_path / "project"), *args],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
    )


def test_cli_status_constitution_skills_hooks_agents(tmp_path: Path) -> None:
    (tmp_path / "project").mkdir()
    (tmp_path / "home").mkdir()
    (tmp_path / "home" / "AIE.md").write_text("# Home\n\n## Naming conventions\nUse snake_case.\n", encoding="utf-8")
    status = _run(tmp_path, "status")
    assert status.returncode == 0, status.stderr
    payload = json.loads(status.stdout)
    assert payload["ok"] is True
    assert payload["constitution_loaded"] is True
    constitution = json.loads(_run(tmp_path, "constitution", "show").stdout)
    assert "snake_case" in constitution["merged_text"]
    skills = json.loads(_run(tmp_path, "skills", "list").stdout)
    assert any(item["name"] == "local-recipe-lookup" for item in skills["skills"])
    matched = json.loads(_run(tmp_path, "skills", "match", "--query", "review local source for defects").stdout)
    assert matched["matches"]
    hooks = json.loads(_run(tmp_path, "hooks", "list").stdout)
    assert any(item["id"] == "builtin-block-destructive" for item in hooks["hooks"])
    agents = json.loads(_run(tmp_path, "agents", "list").stdout)
    names = {item["name"] for item in agents["agents"]}
    assert {"code-reviewer", "test-runner", "explorer"} <= names


def test_cli_run_and_team(tmp_path: Path) -> None:
    (tmp_path / "project").mkdir()
    run = _run(tmp_path, "run", "--prompt", "hello from cli")
    assert run.returncode == 0, run.stderr
    payload = json.loads(run.stdout)
    assert "Mock ADK reply" in payload["reply"]
    team = _run(tmp_path, "team", "run", "--goal", "map and review", "--member", "explorer", "--member", "code-reviewer")
    assert team.returncode == 0, team.stderr
    body = json.loads(team.stdout)
    assert body["ok"] is True
    assert len(body["workers"]) == 2
    assert body["messages"]
