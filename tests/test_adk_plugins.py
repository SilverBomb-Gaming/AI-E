from __future__ import annotations

from pathlib import Path

import pytest

from aie.adk.errors import PluginError
from aie.adk.plugins import PluginRegistry, validate_plugin
from aie.adk.skills import discover_skills
from aie.adk.subagents import discover_subagents

REPO = Path(__file__).resolve().parents[1]
EXAMPLE = REPO / "aie" / "adk" / "builtin" / "plugins" / "example-kit"


def test_validate_example_plugin() -> None:
    manifest = validate_plugin(EXAMPLE)
    assert manifest.name == "example-kit"
    assert manifest.version == "1.0.0"


def test_plugin_install_enable_disable_uninstall(tmp_path: Path) -> None:
    registry = PluginRegistry({"AIE_HOME": str(tmp_path / "home")}, home=tmp_path / "home")
    installed = registry.install(EXAMPLE, enable=True)
    assert installed.enabled
    listed = registry.list_plugins()
    assert listed[0].manifest.name == "example-kit"
    assets = registry.load_enabled_assets()
    assert assets.skill_dirs
    assert assets.agent_dirs
    assert assets.hook_files
    assert assets.commands[0]["name"] == "hello"
    skills = discover_skills(tmp_path / "project", {"AIE_HOME": str(tmp_path / "home")}, home=tmp_path / "home", extra_dirs=assets.skill_dirs)
    assert any(item.name == "hello-kit" for item in skills)
    agents = discover_subagents(tmp_path / "project", {"AIE_HOME": str(tmp_path / "home")}, home=tmp_path / "home", extra_dirs=assets.agent_dirs)
    assert "kit-explorer" in agents
    disabled = registry.disable("example-kit")
    assert disabled.enabled is False
    assert registry.load_enabled_assets().skill_dirs == ()
    enabled = registry.enable("example-kit")
    assert enabled.enabled is True
    registry.uninstall("example-kit")
    assert registry.list_plugins() == ()


def test_invalid_plugin_is_rejected(tmp_path: Path) -> None:
    bad = tmp_path / "bad"
    bad.mkdir()
    (bad / "plugin.json").write_text('{"name":"Bad Name","version":"1","description":""}', encoding="utf-8")
    with pytest.raises(PluginError):
        validate_plugin(bad)
