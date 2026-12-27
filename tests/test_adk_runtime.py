from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from aie.adk.backends import MockBackend, ModelTurn
from aie.adk.plugins import PluginRegistry
from aie.adk.runtime import AdkRuntime

REPO = Path(__file__).resolve().parents[1]
EXAMPLE = REPO / "aie" / "adk" / "builtin" / "plugins" / "example-kit"


def test_session_loads_constitution_and_matches_skills(tmp_path: Path) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    home.mkdir()
    project.mkdir()
    (home / "AIE.md").write_text("# Global\n\n## Architecture rules\nStay local.\n", encoding="utf-8")
    (project / "AIE.md").write_text("# Project\n\n## Repo map\n- src\n", encoding="utf-8")
    runtime = AdkRuntime(project=project, env={"AIE_HOME": str(home)}, home=home, include_mcp=False)
    try:
        started = runtime.start()
        assert started["constitution"]["loaded"] is True
        assert "Stay local." in runtime.messages[0]["content"]
        result = runtime.handle("please review local source in isolation")
        assert result.session_id
        assert any(item["name"] == "isolated-code-review" for item in result.skills)
        assert "CONSTITUTION" in runtime.messages[0]["content"]
    finally:
        runtime.close()


def test_scripted_tool_loop_and_destructive_block(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    (project / "note.txt").write_text("hello", encoding="utf-8")
    backend = MockBackend(
        [
            ModelTurn(tool_calls=[{"name": "read_file", "arguments": {"path": "note.txt"}}]),
            ModelTurn(text="read complete"),
        ]
    )
    runtime = AdkRuntime(
        project=project,
        env={"AIE_HOME": str(tmp_path / "home")},
        home=tmp_path / "home",
        backend=backend,
        include_mcp=False,
    )
    try:
        result = runtime.handle("read the note")
        assert result.reply == "read complete"
        assert result.tool_calls[0]["result"]["content"] == "hello"
    finally:
        runtime.close()

    backend = MockBackend(
        [
            ModelTurn(tool_calls=[{"name": "run_command", "arguments": {"command": "rm -rf wipe-me"}}]),
            ModelTurn(text="should not matter"),
        ]
    )
    runtime = AdkRuntime(
        project=project,
        env={"AIE_HOME": str(tmp_path / "home")},
        home=tmp_path / "home",
        backend=backend,
        include_mcp=False,
    )
    try:
        result = runtime.handle("delete everything")
        assert result.blocked
        assert result.tool_calls[0]["result"]["blocked"] is True
    finally:
        runtime.close()


def test_plugin_command_and_cli(tmp_path: Path) -> None:
    home = tmp_path / "home"
    registry = PluginRegistry({"AIE_HOME": str(home)}, home=home)
    registry.install(EXAMPLE)
    env = os.environ.copy()
    env["AIE_HOME"] = str(home)
    listed = subprocess.run(
        [sys.executable, "-m", "aie.adk", "--home", str(home), "--project", str(tmp_path), "plugins", "list"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert listed.returncode == 0, listed.stderr
    payload = json.loads(listed.stdout)
    assert payload["plugins"][0]["name"] == "example-kit"
    command = subprocess.run(
        [sys.executable, "-m", "aie.adk", "--home", str(home), "--project", str(tmp_path), "command", "hello"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert command.returncode == 0, command.stderr
    body = json.loads(command.stdout)
    assert body["ok"] is True
    assert body["command"]["name"] == "hello"


def test_recipe_search_uses_existing_store(tmp_path: Path) -> None:
    from aie.knowledge.recipes import RecipeStore
    from aie.adk.hooks import default_engine
    from aie.adk.permissions import get_profile
    from aie.adk.tools import ToolRuntime

    knowledge = tmp_path / "knowledge"
    store = RecipeStore(knowledge)
    store.save(project="video", title="Preview", trigger="thumbnail preview", steps=["Export a still."])
    store.close()
    env_home = tmp_path / "home"
    project = tmp_path / "project"
    project.mkdir()
    previous = {key: os.environ.get(key) for key in ("AIE_KNOWLEDGE_DIR", "AIE_HOME")}
    os.environ["AIE_KNOWLEDGE_DIR"] = str(knowledge)
    os.environ["AIE_HOME"] = str(env_home)
    try:
        runtime = ToolRuntime(
            project=project,
            profile=get_profile("standard"),
            hooks=default_engine(project, {"AIE_HOME": str(env_home)}, home=env_home),
            session_id="ses",
        )
        result = runtime.execute("recipe_search", {"project": "video", "query": "thumbnail"})
        assert result["ok"] is True
        assert result["count"] >= 1
        assert result["recipes"][0]["title"] == "Preview"
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
