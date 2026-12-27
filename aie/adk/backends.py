"""Local model backends for the ADK loop.

The default backend is deterministic ``mock``. Ollama and Colibri are
optional localhost clients. No paid API is required.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence
from urllib.parse import urlparse

from .errors import AdkError

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


@dataclass
class ModelTurn:
    text: str = ""
    tool_calls: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {"text": self.text, "tool_calls": list(self.tool_calls)}


class ModelBackend:
    name = "base"

    def complete(self, messages: Sequence[Mapping[str, Any]], tools: Sequence[Mapping[str, Any]]) -> ModelTurn:
        raise NotImplementedError


class MockBackend(ModelBackend):
    """Offline backend. Scripted turns win; otherwise a bounded heuristic."""

    name = "mock"

    def __init__(self, script: Sequence[ModelTurn] | None = None) -> None:
        self.script = list(script or [])

    def complete(self, messages: Sequence[Mapping[str, Any]], tools: Sequence[Mapping[str, Any]]) -> ModelTurn:
        if self.script:
            return self.script.pop(0)
        last_user = ""
        last_tool = ""
        for message in messages:
            role = str(message.get("role") or "")
            if role == "user":
                last_user = str(message.get("content") or "")
            if role == "tool":
                last_tool = str(message.get("content") or "")
        tool_names = {str(item.get("name") or item.get("function", {}).get("name") or "") for item in tools}
        lowered = last_user.lower()
        if last_tool:
            return ModelTurn(text=f"Tool finished. {last_tool[:500]}")
        if "delegate" in lowered or "review this" in lowered or "code review" in lowered:
            if "delegate_subagent" in tool_names:
                return ModelTurn(
                    tool_calls=[{"name": "delegate_subagent", "arguments": {"name": "code-reviewer", "task": last_user}}]
                )
        if lowered.startswith("read ") and "read_file" in tool_names:
            path = last_user.split(" ", 1)[1].strip()
            return ModelTurn(tool_calls=[{"name": "read_file", "arguments": {"path": path}}])
        if "run tests" in lowered and "delegate_subagent" in tool_names:
            return ModelTurn(
                tool_calls=[{"name": "delegate_subagent", "arguments": {"name": "test-runner", "task": last_user}}]
            )
        constitution = "constitution loaded" if any("CONSTITUTION" in str(item.get("content") or "") for item in messages) else "no constitution"
        return ModelTurn(text=f"Mock ADK reply ({constitution}). Request: {last_user[:400]}")


class ScriptedBackend(MockBackend):
    name = "scripted"


class HttpChatBackend(ModelBackend):
    def __init__(self, *, name: str, base_url: str, model: str, timeout: float = 30.0) -> None:
        self.name = name
        self.base_url = _localhost(base_url)
        self.model = model
        self.timeout = timeout

    def complete(self, messages: Sequence[Mapping[str, Any]], tools: Sequence[Mapping[str, Any]]) -> ModelTurn:
        payload = {
            "model": self.model,
            "messages": [{"role": item.get("role"), "content": item.get("content")} for item in messages],
            "stream": False,
        }
        url = self.base_url.rstrip("/") + "/chat/completions"
        if not url.endswith("/v1/chat/completions") and "/v1" not in self.base_url:
            url = self.base_url.rstrip("/") + "/v1/chat/completions"
        request = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                body = json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise AdkError(f"{self.name} backend failed: {exc}") from exc
        choices = body.get("choices") if isinstance(body, dict) else None
        if not isinstance(choices, list) or not choices:
            return ModelTurn(text="")
        message = choices[0].get("message") if isinstance(choices[0], dict) else {}
        return ModelTurn(text=str((message or {}).get("content") or ""))


def load_backend(profile: str | None = None, env: Mapping[str, str] | None = None) -> ModelBackend:
    environ = os.environ if env is None else env
    name = (profile or environ.get("AIE_ADK_BACKEND") or "mock").strip().lower()
    if name in {"", "mock", "scripted"}:
        return MockBackend()
    if name == "ollama":
        base = str(environ.get("OLLAMA_BASE_URL") or environ.get("AIE_OLLAMA_BASE_URL") or "http://127.0.0.1:11434")
        model = str(environ.get("AIE_ADK_MODEL") or environ.get("AIE_OLLAMA_MODEL") or "qwen2.5:7b-instruct")
        return HttpChatBackend(name="ollama", base_url=base, model=model)
    if name == "colibri":
        base = str(environ.get("AIE_COLIBRI_BASE_URL") or "http://127.0.0.1:8000/v1")
        model = str(environ.get("AIE_COLIBRI_MODEL") or "glm-5.2-colibri")
        return HttpChatBackend(name="colibri", base_url=base, model=model)
    raise AdkError(f"unknown ADK backend: {name}")


def _localhost(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host not in _LOCAL_HOSTS:
        raise AdkError("ADK model backends must use a loopback URL")
    return url
