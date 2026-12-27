"""Side Rail A: local-first MCP client registry and tool bridge.

Servers are configured on disk. Transports are stdio and HTTP/SSE.
Discovered tools are registered as ``mcp__<server>__<tool>`` and every
call goes through Layer 3 hooks. HTTP URLs must be loopback.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlparse

from .errors import McpError
from .hooks import HookEngine, HookEvent
from .paths import mcp_config_paths, resolve_project_dir

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
PROTOCOL_VERSION = "2024-11-05"


@dataclass(frozen=True)
class McpServerConfig:
    name: str
    transport: str
    command: tuple[str, ...] = ()
    args: tuple[str, ...] = ()
    url: str = ""
    enabled: bool = True
    timeout: float = 8.0
    env: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "transport": self.transport,
            "command": list(self.command),
            "args": list(self.args),
            "url": self.url,
            "enabled": self.enabled,
            "timeout": self.timeout,
        }


@dataclass(frozen=True)
class McpTool:
    server: str
    name: str
    namespaced: str
    description: str
    input_schema: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "server": self.server,
            "name": self.name,
            "namespaced": self.namespaced,
            "description": self.description,
            "input_schema": dict(self.input_schema),
        }


def namespaced_tool(server: str, tool: str) -> str:
    return f"mcp__{server}__{tool}"


def parse_namespaced(name: str) -> tuple[str, str]:
    if not name.startswith("mcp__"):
        raise McpError(f"not an MCP tool name: {name}")
    parts = name.split("__", 2)
    if len(parts) != 3 or not parts[1] or not parts[2]:
        raise McpError(f"invalid MCP tool name: {name}")
    return parts[1], parts[2]


def load_mcp_configs(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra_files: tuple[Path, ...] = (),
) -> tuple[McpServerConfig, ...]:
    configs: dict[str, McpServerConfig] = {}
    for path in (*mcp_config_paths(project, env, home=home), *extra_files):
        for item in _read_config(path):
            configs[item.name] = item
    if _memory_mcp_enabled(env) and "memory" not in configs:
        configs["memory"] = memory_stdio_config(env)
    return tuple(configs[name] for name in sorted(configs))


class McpClient:
    def __init__(self, config: McpServerConfig) -> None:
        self.config = config
        self._proc: subprocess.Popen[bytes] | None = None
        self._next_id = 1
        self._initialized = False

    def close(self) -> None:
        if self._proc is None:
            return
        try:
            if self._proc.stdin:
                self._proc.stdin.close()
            self._proc.terminate()
            self._proc.wait(timeout=2)
        except Exception:
            self._proc.kill()
        self._proc = None
        self._initialized = False

    def initialize(self) -> dict[str, Any]:
        result = self.request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "aie-adk", "version": "1.0.0"},
            },
        )
        self.notify("notifications/initialized", {})
        self._initialized = True
        return result

    def list_tools(self) -> list[dict[str, Any]]:
        if not self._initialized:
            self.initialize()
        result = self.request("tools/list", {})
        tools = result.get("tools") if isinstance(result, dict) else None
        if not isinstance(tools, list):
            return []
        return [item for item in tools if isinstance(item, dict)]

    def call_tool(self, name: str, arguments: Mapping[str, Any] | None = None) -> dict[str, Any]:
        if not self._initialized:
            self.initialize()
        result = self.request("tools/call", {"name": name, "arguments": dict(arguments or {})})
        return result if isinstance(result, dict) else {"result": result}

    def request(self, method: str, params: Mapping[str, Any]) -> dict[str, Any]:
        message_id = self._next_id
        self._next_id += 1
        payload = {"jsonrpc": "2.0", "id": message_id, "method": method, "params": dict(params)}
        response = self._send(payload, expect_response=True)
        if not isinstance(response, dict):
            raise McpError("MCP server returned a non-object response")
        if "error" in response:
            error = response.get("error") or {}
            raise McpError(str(error.get("message") or error))
        result = response.get("result")
        return result if isinstance(result, dict) else {"value": result}

    def notify(self, method: str, params: Mapping[str, Any]) -> None:
        payload = {"jsonrpc": "2.0", "method": method, "params": dict(params)}
        self._send(payload, expect_response=False)

    def _send(self, payload: dict[str, Any], *, expect_response: bool) -> dict[str, Any] | None:
        transport = self.config.transport
        if transport == "stdio":
            return self._send_stdio(payload, expect_response=expect_response)
        if transport in {"http", "sse"}:
            if not expect_response:
                return None
            return self._send_http(payload)
        raise McpError(f"unsupported MCP transport: {transport}")

    def _ensure_stdio(self) -> subprocess.Popen[bytes]:
        if self._proc is not None and self._proc.poll() is None:
            return self._proc
        if not self.config.command:
            raise McpError(f"stdio server {self.config.name} has no command")
        env = os.environ.copy()
        env.update(self.config.env)
        argv = [*self.config.command, *self.config.args]
        self._proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
        )
        return self._proc

    def _send_stdio(self, payload: dict[str, Any], *, expect_response: bool) -> dict[str, Any] | None:
        proc = self._ensure_stdio()
        if proc.stdin is None or proc.stdout is None:
            raise McpError("stdio MCP pipes are closed")
        encoded = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("utf-8") + b"\n"
        proc.stdin.write(encoded)
        proc.stdin.flush()
        if not expect_response:
            return None
        line = proc.stdout.readline()
        if not line:
            stderr = b""
            if proc.stderr is not None:
                stderr = proc.stderr.read() or b""
            raise McpError(f"stdio MCP server closed: {stderr.decode('utf-8', 'replace')}")
        parsed = json.loads(line.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise McpError("stdio MCP response was not an object")
        return parsed

    def _send_http(self, payload: dict[str, Any]) -> dict[str, Any]:
        url = validate_loopback_url(self.config.url)
        body = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=self.config.timeout) as response:
                raw = response.read()
                content_type = str(response.headers.get("Content-Type") or "")
        except urllib.error.URLError as exc:
            raise McpError(f"HTTP MCP request failed: {exc}") from exc
        text = raw.decode("utf-8")
        if "text/event-stream" in content_type or self.config.transport == "sse":
            parsed = _parse_sse(text)
        else:
            parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise McpError("HTTP MCP response was not an object")
        return parsed


class McpBridge:
    def __init__(
        self,
        configs: tuple[McpServerConfig, ...],
        *,
        hooks: HookEngine | None = None,
        session_id: str = "",
    ) -> None:
        self.configs = {item.name: item for item in configs if item.enabled}
        self.hooks = hooks
        self.session_id = session_id
        self._clients: dict[str, McpClient] = {}

    def close(self) -> None:
        for client in self._clients.values():
            client.close()
        self._clients.clear()

    def discover(self) -> tuple[McpTool, ...]:
        found: list[McpTool] = []
        for name, config in self.configs.items():
            client = self._client(config)
            for tool in client.list_tools():
                tool_name = str(tool.get("name") or "")
                if not tool_name:
                    continue
                schema = tool.get("inputSchema") if isinstance(tool.get("inputSchema"), dict) else {}
                found.append(
                    McpTool(
                        server=name,
                        name=tool_name,
                        namespaced=namespaced_tool(name, tool_name),
                        description=str(tool.get("description") or ""),
                        input_schema=dict(schema),
                    )
                )
        return tuple(found)

    def call(self, namespaced: str, arguments: Mapping[str, Any] | None = None) -> dict[str, Any]:
        server, tool = parse_namespaced(namespaced)
        config = self.configs.get(server)
        if config is None:
            raise McpError(f"MCP server is not enabled: {server}")
        event = HookEvent(
            name="PreToolUse",
            tool=namespaced,
            arguments=dict(arguments or {}),
            session_id=self.session_id,
            command=str((arguments or {}).get("command") or ""),
            path=str((arguments or {}).get("path") or ""),
        )
        if self.hooks is not None:
            decision = self.hooks.fire(event)
            if decision.blocked:
                message = decision.outcomes[-1].message if decision.outcomes else "blocked by hook"
                return {"ok": False, "blocked": True, "error": message, "hooks": decision.to_dict()}
        result = self._client(config).call_tool(tool, arguments)
        post = HookEvent(
            name="PostToolUse",
            tool=namespaced,
            arguments=dict(arguments or {}),
            result=result,
            session_id=self.session_id,
        )
        hook_payload = None
        if self.hooks is not None:
            hook_payload = self.hooks.fire(post).to_dict()
        return {"ok": True, "blocked": False, "result": result, "hooks": hook_payload}

    def _client(self, config: McpServerConfig) -> McpClient:
        client = self._clients.get(config.name)
        if client is None:
            client = McpClient(config)
            self._clients[config.name] = client
        return client


def mock_stdio_config(name: str = "mock") -> McpServerConfig:
    return McpServerConfig(
        name=name,
        transport="stdio",
        command=(sys.executable, "-m", "aie.adk.mcp_mock"),
        timeout=8.0,
    )


def memory_stdio_config(
    env: Mapping[str, str] | None = None,
    *,
    name: str = "memory",
    include_knowledge: bool = True,
) -> McpServerConfig:
    """Stdio config for the existing ``python -m aie.memory.mcp_server`` process."""

    environ = os.environ if env is None else env
    child_env: dict[str, str] = {}
    for key in (
        "AIE_MEMORY_DIR",
        "AIE_KNOWLEDGE_DIR",
        "AIE_DATA_ROOT",
        "AIE_HOME",
        "AIE_KNOWLEDGE_CONFIG",
        "AIE_KNOWLEDGE_MCP",
    ):
        value = str(environ.get(key) or "").strip()
        if value:
            child_env[key] = value
    if include_knowledge:
        child_env["AIE_KNOWLEDGE_MCP"] = child_env.get("AIE_KNOWLEDGE_MCP") or "1"
    return McpServerConfig(
        name=name,
        transport="stdio",
        command=(sys.executable, "-m", "aie.memory.mcp_server"),
        timeout=12.0,
        env=child_env,
    )


def _memory_mcp_enabled(env: Mapping[str, str] | None) -> bool:
    environ = os.environ if env is None else env
    return str(environ.get("AIE_ADK_MEMORY_MCP") or "").strip().lower() in {"1", "true", "yes", "on"}


def validate_loopback_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise McpError("MCP HTTP URL must be http or https")
    host = (parsed.hostname or "").lower()
    if host not in _LOCAL_HOSTS:
        raise McpError("MCP HTTP URL must be loopback")
    return url


def write_example_config(path: Path, servers: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"servers": servers}, indent=2) + "\n", encoding="utf-8")


def _read_config(path: Path) -> list[McpServerConfig]:
    if not path.is_file():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    items = payload.get("servers") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise McpError(f"MCP config must contain a servers list: {path}")
    configs = []
    for item in items:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        transport = str(item.get("transport") or "stdio").strip().lower()
        if not name:
            raise McpError(f"MCP server name is required in {path}")
        if transport not in {"stdio", "http", "sse"}:
            raise McpError(f"unsupported MCP transport {transport} in {path}")
        command = item.get("command") or []
        if isinstance(command, str):
            command = [command]
        args = item.get("args") or []
        url = str(item.get("url") or "")
        if transport in {"http", "sse"}:
            validate_loopback_url(url)
        configs.append(
            McpServerConfig(
                name=name,
                transport=transport,
                command=tuple(str(part) for part in command),
                args=tuple(str(part) for part in args),
                url=url,
                enabled=bool(item.get("enabled", True)),
                timeout=float(item.get("timeout") or 8.0),
                env={str(key): str(value) for key, value in dict(item.get("env") or {}).items()},
            )
        )
    return configs


def _parse_sse(text: str) -> dict[str, Any]:
    data_lines = []
    for line in text.splitlines():
        if line.startswith("data:"):
            data_lines.append(line[5:].strip())
    if not data_lines:
        return json.loads(text)
    return json.loads("\n".join(data_lines))
