"""Local mock MCP stdio server used by tests and offline QA.

Tools: ``echo`` and ``ping``. No network and no paid API.
"""

from __future__ import annotations

import json
import sys
from typing import Any, BinaryIO

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "aie-adk-mock", "version": "1.0.0"}
TOOLS = [
    {
        "name": "echo",
        "description": "Return the provided text.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["text"],
            "properties": {"text": {"type": "string"}},
        },
    },
    {
        "name": "ping",
        "description": "Return pong.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {}},
    },
]


def handle(message: dict[str, Any]) -> dict[str, Any] | None:
    if "id" not in message:
        return None
    method = message.get("method")
    message_id = message.get("id")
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
        return _result(message_id, {"tools": TOOLS})
    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        if name == "echo":
            payload = {"ok": True, "text": str(arguments.get("text") or "")}
        elif name == "ping":
            payload = {"ok": True, "text": "pong"}
        else:
            return _result(
                message_id,
                {"content": [{"type": "text", "text": json.dumps({"ok": False, "error": "unknown tool"})}], "isError": True},
            )
        return _result(
            message_id,
            {"content": [{"type": "text", "text": json.dumps(payload, sort_keys=True)}], "isError": False},
        )
    return {"jsonrpc": "2.0", "id": message_id, "error": {"code": -32601, "message": "Method not found"}}


def serve_stdio(stdin: BinaryIO, stdout: BinaryIO) -> None:
    while True:
        line = stdin.readline()
        if not line:
            return
        if not line.strip():
            continue
        message = json.loads(line.decode("utf-8"))
        response = handle(message if isinstance(message, dict) else {})
        if response is None:
            continue
        stdout.write(json.dumps(response, ensure_ascii=True, separators=(",", ":")).encode("utf-8") + b"\n")
        stdout.flush()


def main() -> int:
    serve_stdio(sys.stdin.buffer, sys.stdout.buffer)
    return 0


def _result(message_id: object, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": message_id, "result": result}


if __name__ == "__main__":
    raise SystemExit(main())
