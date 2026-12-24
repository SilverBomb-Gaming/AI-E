"""Minimal stdio MCP server for the shared memory tools.

The server speaks newline-delimited JSON-RPC and also accepts LSP-style
``Content-Length`` frames. It vendors no MCP SDK. Logs stay off stdout.
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any, BinaryIO

from aie.knowledge.mcp_tools import KNOWLEDGE_MCP_TOOLS, KNOWLEDGE_TOOL_NAMES, execute_knowledge_tool
from aie.knowledge.runtime import KnowledgeRuntime, open_runtime

from .store import MemoryStore, open_store
from .summarize import Summarizer, load_summarizer
from .tools import MCP_TOOLS, execute_memory_tool

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "aie-memory", "version": "0.1.0"}


class MemoryMcpServer:
    def __init__(
        self,
        store: MemoryStore,
        summarizer: Summarizer | None = None,
        *,
        include_knowledge: bool = False,
        knowledge: KnowledgeRuntime | None = None,
    ) -> None:
        self.store = store
        self.summarizer = summarizer
        self.include_knowledge = include_knowledge
        self.knowledge = knowledge

    def handle(self, message: dict[str, Any]) -> dict[str, Any] | None:
        if not isinstance(message, dict):
            return _error(None, -32600, "Invalid request")
        method = message.get("method")
        message_id = message.get("id")
        if "id" not in message:
            return None
        params = message.get("params") if isinstance(message.get("params"), dict) else {}
        if method == "initialize":
            return _result(
                message_id,
                {
                    "protocolVersion": PROTOCOL_VERSION,
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": SERVER_INFO,
                },
            )
        if method == "ping":
            return _result(message_id, {})
        if method == "tools/list":
            tools = list(MCP_TOOLS)
            if self.include_knowledge:
                tools.extend(KNOWLEDGE_MCP_TOOLS)
            return _result(message_id, {"tools": tools})
        if method == "tools/call":
            name = params.get("name")
            arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
            if not isinstance(name, str) or not name.strip():
                return _tool_result(message_id, {"ok": False, "error": "tool name is required", "records": [], "count": 0}, is_error=True)
            if self.include_knowledge and name in KNOWLEDGE_TOOL_NAMES:
                payload = execute_knowledge_tool(name, arguments, runtime=self.knowledge)
            else:
                payload = execute_memory_tool(name, arguments, store=self.store, summarizer=self.summarizer)
            return _tool_result(message_id, payload, is_error=not payload.get("ok", False))
        return _error(message_id, -32601, "Method not found")


def serve_stdio(stdin: BinaryIO, stdout: BinaryIO, server: MemoryMcpServer) -> None:
    while True:
        try:
            message = _read_message(stdin)
        except (json.JSONDecodeError, UnicodeError, ValueError):
            _write_message(stdout, _error(None, -32700, "Parse error"))
            continue
        if message is None:
            return
        try:
            response = server.handle(message)
        except Exception:
            print("aie-memory rejected a request", file=sys.stderr)
            response = _error(message.get("id") if isinstance(message, dict) else None, -32603, "Internal error")
        if response is None:
            continue
        _write_message(stdout, response)


def main() -> int:
    store = open_store()
    knowledge = None
    try:
        enabled = _knowledge_enabled()
        if enabled:
            knowledge = open_runtime(attach_generator=True)
        server = MemoryMcpServer(
            store,
            load_summarizer(),
            include_knowledge=enabled,
            knowledge=knowledge,
        )
        serve_stdio(sys.stdin.buffer, sys.stdout.buffer, server)
    finally:
        store.close()
        if knowledge is not None:
            knowledge.close()
    return 0


def _knowledge_enabled() -> bool:
    return str(os.environ.get("AIE_KNOWLEDGE_MCP") or "").strip().lower() in {"1", "true", "yes", "on"}


def _tool_result(message_id: object, payload: dict[str, Any], *, is_error: bool) -> dict[str, Any]:
    text = json.dumps(payload, ensure_ascii=True, sort_keys=True)
    return _result(
        message_id,
        {"content": [{"type": "text", "text": text}], "isError": is_error},
    )


def _result(message_id: object, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": message_id, "result": result}


def _error(message_id: object, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": message_id, "error": {"code": code, "message": message}}


def _read_message(stdin: BinaryIO) -> dict[str, Any] | None:
    while True:
        line = stdin.readline()
        if not line:
            return None
        if not line.strip():
            continue
        if line.lower().startswith(b"content-length:"):
            length = int(line.split(b":", 1)[1].strip() or b"0")
            while True:
                header = stdin.readline()
                if not header or header in {b"\n", b"\r\n"}:
                    break
            body = stdin.read(length)
            if not body:
                return None
            parsed = json.loads(body.decode("utf-8"))
            if not isinstance(parsed, dict):
                return {"jsonrpc": "2.0", "id": None, "method": ""}
            return parsed
        parsed = json.loads(line.decode("utf-8"))
        if not isinstance(parsed, dict):
            return {"jsonrpc": "2.0", "id": None, "method": ""}
        return parsed


def _write_message(stdout: BinaryIO, payload: dict[str, Any]) -> None:
    encoded = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    stdout.write(encoded + b"\n")
    stdout.flush()


if __name__ == "__main__":
    raise SystemExit(main())
