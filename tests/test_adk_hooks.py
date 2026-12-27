from __future__ import annotations

import json
from pathlib import Path

from aie.adk.hooks import HookEngine, HookEvent, HookRule, matcher_matches
from aie.adk.tools import ToolRuntime
from aie.adk.permissions import get_profile


def _engine(tmp_path: Path, rules: list[HookRule]) -> HookEngine:
    return HookEngine(rules, project=tmp_path, home=tmp_path / "home")


def test_matcher_by_tool_command_and_wildcard() -> None:
    event = HookEvent(name="PreToolUse", tool="run_command", command="rm -rf build", path="")
    assert matcher_matches({"tool": "run_command"}, event)
    assert matcher_matches({"command_pattern": r"rm\s+-rf"}, event)
    assert matcher_matches({"wildcard": True}, event)
    assert matcher_matches({"tool": "write_file"}, event) is False
    mcp_event = HookEvent(name="PreToolUse", tool="mcp__mock__echo")
    assert matcher_matches({"tool": "mcp__*"}, mcp_event)


def test_block_destructive_and_protected_path(tmp_path: Path) -> None:
    protected = tmp_path / "protected"
    protected.mkdir()
    rules = [
        HookRule(
            id="block",
            event="PreToolUse",
            matcher={"tool": "run_command"},
            action={"type": "builtin", "name": "block_destructive"},
        ),
        HookRule(
            id="protect",
            event="PreToolUse",
            matcher={"tool": "write_file"},
            action={"type": "builtin", "name": "protect_paths", "paths": [str(protected)]},
        ),
    ]
    engine = _engine(tmp_path, rules)
    blocked = engine.fire(HookEvent(name="PreToolUse", tool="run_command", command="rm -rf /tmp/demo"))
    assert blocked.blocked
    allowed = engine.fire(HookEvent(name="PreToolUse", tool="run_command", command="python -m pytest -q"))
    assert allowed.blocked is False
    write_block = engine.fire(HookEvent(name="PreToolUse", tool="write_file", path=str(protected / "secret.txt")))
    assert write_block.blocked


def test_auto_lint_and_stop_notify(tmp_path: Path) -> None:
    target = tmp_path / "mod.py"
    target.write_text("def ok():\n    return 1\n", encoding="utf-8")
    rules = [
        HookRule(
            id="lint",
            event="PostToolUse",
            matcher={"tool": "write_file"},
            action={"type": "builtin", "name": "auto_lint"},
        ),
        HookRule(
            id="stop",
            event="Stop",
            matcher={"wildcard": True},
            action={"type": "builtin", "name": "stop_notify"},
        ),
    ]
    engine = _engine(tmp_path, rules)
    lint = engine.fire(HookEvent(name="PostToolUse", tool="write_file", path=str(target)))
    assert lint.decision == "annotate"
    assert any("auto-lint passed" in item.message for item in lint.outcomes)
    stop = engine.fire(HookEvent(name="Stop", session_id="ses_test"))
    assert stop.decision == "annotate"
    log = (tmp_path / "home" / "hooks" / "stop.log").read_text(encoding="utf-8")
    assert "ses_test" in log


def test_command_hook_timeout_and_json_decision(tmp_path: Path) -> None:
    script = tmp_path / "hook.py"
    script.write_text(
        "import json,sys\nprint(json.dumps({'decision':'block','message':'nope'}))\n",
        encoding="utf-8",
    )
    rules = [
        HookRule(
            id="cmd",
            event="PreToolUse",
            matcher={"tool": "*"},
            action={"type": "command", "command": [__import__("sys").executable, str(script)]},
            timeout=5,
        )
    ]
    engine = _engine(tmp_path, rules)
    decision = engine.fire(HookEvent(name="PreToolUse", tool="read_file"))
    assert decision.blocked
    assert "nope" in decision.outcomes[0].message


def test_tool_runtime_honors_pre_tool_block(tmp_path: Path) -> None:
    rules = [
        HookRule(
            id="block",
            event="PreToolUse",
            matcher={"tool": "run_command"},
            action={"type": "builtin", "name": "block_destructive"},
        )
    ]
    engine = _engine(tmp_path, rules)
    runtime = ToolRuntime(project=tmp_path, profile=get_profile("standard"), hooks=engine, session_id="ses")
    try:
        runtime.execute("run_command", {"command": "rm -rf tmp-out"})
        raised = False
    except Exception as exc:
        raised = True
        assert "blocked destructive" in str(exc)
    assert raised
