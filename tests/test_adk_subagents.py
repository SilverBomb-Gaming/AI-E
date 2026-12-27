from __future__ import annotations

from pathlib import Path

import pytest

from aie.adk.errors import RecursionGuardError
from aie.adk.permissions import get_profile
from aie.adk.runtime import AdkRuntime
from aie.adk.subagents import PRESETS, RecursionGuard, delegate, discover_subagents, filter_tools


def test_presets_and_tool_filters() -> None:
    agents = discover_subagents(include_builtin=True)
    assert set(PRESETS) <= set(agents)
    reviewer = agents["code-reviewer"]
    allowed = filter_tools(
        ["read_file", "write_file", "run_command", "delegate_subagent", "list_dir"],
        reviewer,
        get_profile("readonly"),
    )
    assert "read_file" in allowed
    assert "write_file" not in allowed
    assert "delegate_subagent" not in allowed


def test_recursion_guard_blocks_nested_subagents() -> None:
    parent = RecursionGuard()
    child = parent.child()
    with pytest.raises(RecursionGuardError, match="cannot spawn"):
        child.child()
    with pytest.raises(RecursionGuardError):
        child.assert_can_delegate()


def test_delegate_returns_results_only(tmp_path: Path) -> None:
    runtime = AdkRuntime(project=tmp_path, env={"AIE_HOME": str(tmp_path / "home")}, home=tmp_path / "home", include_mcp=False)
    try:
        runtime.start()
        result = runtime.delegate_subagent("explorer", "map this project")
        assert result.name == "explorer"
        assert result.summary
        assert "messages" not in result.artifacts
    finally:
        runtime.close()


def test_subagent_runtime_cannot_delegate(tmp_path: Path) -> None:
    parent = RecursionGuard()
    child_guard = parent.child()
    runtime = AdkRuntime(
        project=tmp_path,
        env={"AIE_HOME": str(tmp_path / "home")},
        home=tmp_path / "home",
        guard=child_guard,
        permission_profile="standard",
        include_mcp=False,
    )
    try:
        runtime.start()
        result = runtime.delegate_subagent("explorer", "try nest")
        assert result.blocked
        assert "cannot spawn" in result.summary
        tools = runtime._tool_runtime()
        assert "delegate_subagent" not in tools.available()
        assert "spawn_team" not in tools.available()
    finally:
        runtime.close()


def test_delegate_helper_uses_guard() -> None:
    guard = RecursionGuard()

    def worker(spec, task, child_guard, profile):
        from aie.adk.subagents import SubagentResult

        assert child_guard.is_subagent
        return SubagentResult(spec.name, True, f"done:{task}")

    result = delegate(PRESETS["explorer"], "look", guard=guard, parent_profile=get_profile("standard"), worker=worker)
    assert result.ok
    assert result.summary == "done:look"
