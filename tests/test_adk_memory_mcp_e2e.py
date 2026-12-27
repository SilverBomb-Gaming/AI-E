from __future__ import annotations

import json
from pathlib import Path

from aie.adk.hooks import HookEngine, HookRule, default_engine
from aie.adk.mcp import McpBridge, memory_stdio_config
from aie.memory.store import MemoryStore


def test_memory_mcp_stdio_allow_and_audit(tmp_path: Path, monkeypatch) -> None:
    memory_dir = tmp_path / "memory"
    knowledge_dir = tmp_path / "knowledge"
    home = tmp_path / "home"
    project = tmp_path / "project"
    project.mkdir()
    home.mkdir()
    monkeypatch.setenv("AIE_MEMORY_DIR", str(memory_dir))
    monkeypatch.setenv("AIE_KNOWLEDGE_DIR", str(knowledge_dir))
    monkeypatch.setenv("AIE_HOME", str(home))
    monkeypatch.setenv("AIE_KNOWLEDGE_MCP", "1")
    config = memory_stdio_config(
        {
            "AIE_MEMORY_DIR": str(memory_dir),
            "AIE_KNOWLEDGE_DIR": str(knowledge_dir),
            "AIE_HOME": str(home),
            "AIE_KNOWLEDGE_MCP": "1",
        }
    )
    engine = default_engine(project, {"AIE_HOME": str(home)}, home=home)
    bridge = McpBridge((config,), hooks=engine, session_id="ses_memory")
    try:
        tools = {item.namespaced for item in bridge.discover()}
        assert "mcp__memory__memory_write" in tools
        assert "mcp__memory__memory_search" in tools
        written = bridge.call(
            "mcp__memory__memory_write",
            {"project": "video", "text": "Preview width is 640.", "agent": "editor"},
        )
        assert written["ok"] is True
        assert written["blocked"] is False
        assert written["hooks"]["decision"] in {"allow", "annotate"}
        searched = bridge.call("mcp__memory__memory_search", {"project": "video", "query": "preview"})
        assert searched["ok"] is True
        text = json.dumps(searched["result"])
        assert "640" in text
        audit = (home / "hooks" / "audit.log").read_text(encoding="utf-8")
        assert "mcp__memory__memory_write" in audit
        store = MemoryStore(memory_dir)
        found = store.search(project="video", query="preview")
        store.close()
        assert found
    finally:
        bridge.close()


def test_memory_mcp_pretooluse_deny_prevents_execution(tmp_path: Path, monkeypatch) -> None:
    memory_dir = tmp_path / "memory"
    home = tmp_path / "home"
    project = tmp_path / "project"
    project.mkdir()
    home.mkdir()
    monkeypatch.setenv("AIE_MEMORY_DIR", str(memory_dir))
    monkeypatch.setenv("AIE_HOME", str(home))
    store = MemoryStore(memory_dir)
    record = store.write(project="video", agent="editor", text="Keep this note.")
    store.close()
    rules = [
        HookRule(
            id="deny-forget",
            event="PreToolUse",
            matcher={"tool": "mcp__memory__memory_forget"},
            action={"type": "builtin", "name": "block_destructive"},
        )
    ]
    # block_destructive only matches command text; use a command hook that always denies.
    deny_script = tmp_path / "deny.py"
    deny_script.write_text(
        "import json,sys\nprint(json.dumps({'decision':'block','message':'deny forget'}))\n",
        encoding="utf-8",
    )
    rules = [
        HookRule(
            id="deny-forget",
            event="PreToolUse",
            matcher={"tool": "mcp__memory__memory_forget"},
            action={"type": "command", "command": [__import__("sys").executable, str(deny_script)]},
        )
    ]
    engine = HookEngine(rules, project=project, home=home)
    config = memory_stdio_config({"AIE_MEMORY_DIR": str(memory_dir), "AIE_HOME": str(home)}, include_knowledge=False)
    bridge = McpBridge((config,), hooks=engine, session_id="ses_deny")
    try:
        blocked = bridge.call(
            "mcp__memory__memory_forget",
            {"project": "video", "record_id": record.id},
        )
        assert blocked["blocked"] is True
        assert blocked["ok"] is False
        store = MemoryStore(memory_dir)
        found = store.search(project="video", query="Keep")
        store.close()
        assert [item.id for item in found] == [record.id]
    finally:
        bridge.close()
