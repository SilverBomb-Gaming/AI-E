from __future__ import annotations

import os
from pathlib import Path

from aie.adk.hooks import HookEvent, default_engine
from aie.adk.plugins import PluginRegistry, validate_plugin
from aie.adk.skills import discover_skills
from aie.adk.subagents import discover_subagents
from aie.adk.tools import ToolRuntime
from aie.adk.permissions import get_profile
from aie.knowledge.recipes import RecipeStore

REPO = Path(__file__).resolve().parents[1]
KIT = REPO / "aie" / "adk" / "builtin" / "plugins" / "workflow-kit"


def test_validate_workflow_kit() -> None:
    manifest = validate_plugin(KIT)
    assert manifest.name == "workflow-kit"
    assert manifest.version == "1.0.0"


def test_workflow_kit_assets_and_recipe_tools(tmp_path: Path) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    knowledge = tmp_path / "knowledge"
    project.mkdir()
    registry = PluginRegistry({"AIE_HOME": str(home)}, home=home)
    registry.install(KIT)
    assets = registry.load_enabled_assets()
    skills = discover_skills(project, {"AIE_HOME": str(home)}, home=home, extra_dirs=assets.skill_dirs)
    names = {item.name for item in skills}
    assert "recipe-autodiscovery" in names
    assert "preflight-qa" in names
    agents = discover_subagents(project, {"AIE_HOME": str(home)}, home=home, extra_dirs=assets.agent_dirs)
    assert {"mock-worker", "ollama-worker", "openai-worker"} <= set(agents)
    assert agents["ollama-worker"].model_profile == "ollama"
    assert agents["openai-worker"].model_profile == "openai-compatible"
    commands = {item["name"] for item in assets.commands}
    assert {"preflight-qa", "recipe-discover"} <= commands

    previous = {key: os.environ.get(key) for key in ("AIE_KNOWLEDGE_DIR", "AIE_HOME")}
    os.environ["AIE_KNOWLEDGE_DIR"] = str(knowledge)
    os.environ["AIE_HOME"] = str(home)
    try:
        runtime = ToolRuntime(
            project=project,
            profile=get_profile("standard"),
            hooks=default_engine(project, {"AIE_HOME": str(home)}, home=home, extra_files=assets.hook_files),
            session_id="ses",
        )
        saved = runtime.execute(
            "recipe_save",
            {
                "project": "video",
                "title": "Preview",
                "trigger": "thumbnail preview",
                "steps": ["Export a still."],
            },
        )
        assert saved["ok"] is True
        found = runtime.execute("recipe_search", {"project": "video", "query": "thumbnail"})
        assert found["count"] >= 1
        store = RecipeStore(knowledge)
        assert store.search("thumbnail", project="video")
        store.close()
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def test_protected_paths_and_blocked_roots(tmp_path: Path, monkeypatch) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    protected = tmp_path / "protected"
    blocked = tmp_path / "blocked-root"
    project.mkdir()
    home.mkdir()
    protected.mkdir()
    blocked.mkdir()
    monkeypatch.setenv("AIE_PROTECTED_PATHS", str(protected))
    monkeypatch.setenv("AIE_BLOCKED_ROOTS", str(blocked))
    engine = default_engine(project, {"AIE_HOME": str(home)}, home=home)
    write_block = engine.fire(HookEvent(name="PreToolUse", tool="write_file", path=str(protected / "secret.txt")))
    assert write_block.blocked
    delete_block = engine.fire(HookEvent(name="PreToolUse", tool="delete_file", path=str(protected / "secret.txt")))
    assert delete_block.blocked
    root_block = engine.fire(HookEvent(name="PreToolUse", tool="write_file", path=str(blocked / "out.txt")))
    assert root_block.blocked
    allowed = engine.fire(HookEvent(name="PreToolUse", tool="write_file", path=str(project / "ok.txt")))
    assert allowed.blocked is False
    preflight = engine.fire(HookEvent(name="SessionStart", session_id="ses"))
    assert preflight.blocked is False
    assert any("pre-flight QA passed" in item.message for item in preflight.outcomes)
