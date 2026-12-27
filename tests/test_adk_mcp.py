from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread

from aie.adk.hooks import HookEngine, HookRule
from aie.adk.mcp import McpBridge, McpClient, mock_stdio_config, namespaced_tool, validate_loopback_url
from aie.adk.mcp_mock import handle
import pytest
from aie.adk.errors import McpError


def test_mock_stdio_discover_and_call() -> None:
    client = McpClient(mock_stdio_config())
    try:
        tools = client.list_tools()
        names = {item["name"] for item in tools}
        assert names == {"echo", "ping"}
        result = client.call_tool("echo", {"text": "hello-mcp"})
        text = result["content"][0]["text"]
        assert "hello-mcp" in text
    finally:
        client.close()


def test_bridge_namespaces_and_hooks(tmp_path: Path) -> None:
    rules = [
        HookRule(
            id="block-mcp",
            event="PreToolUse",
            matcher={"tool": "mcp__mock__echo", "command_pattern": "rm -rf"},
            action={"type": "builtin", "name": "block_destructive"},
        )
    ]
    engine = HookEngine(rules, project=tmp_path, home=tmp_path / "home")
    bridge = McpBridge((mock_stdio_config(),), hooks=engine, session_id="ses")
    try:
        tools = bridge.discover()
        assert any(item.namespaced == namespaced_tool("mock", "echo") for item in tools)
        ok = bridge.call("mcp__mock__echo", {"text": "safe"})
        assert ok["ok"] is True
        blocked = bridge.call("mcp__mock__echo", {"text": "x", "command": "rm -rf tmp"})
        assert blocked["blocked"] is True
    finally:
        bridge.close()


def test_http_mcp_loopback_and_remote_rejected() -> None:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            response = handle(payload) or {"jsonrpc": "2.0", "id": payload.get("id"), "result": {}}
            body = json.dumps(response).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A003
            return

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/mcp"
        from aie.adk.mcp import McpServerConfig

        client = McpClient(McpServerConfig(name="http-mock", transport="http", url=url, timeout=5))
        tools = client.list_tools()
        assert {item["name"] for item in tools} == {"echo", "ping"}
        with pytest.raises(McpError, match="loopback"):
            validate_loopback_url("http://example.com/mcp")
    finally:
        server.shutdown()
        server.server_close()
