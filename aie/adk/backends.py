"""Local model backends for the ADK loop.

The default backend is deterministic ``mock``. Ollama and OpenAI-compatible
local servers (including Colibri) are optional loopback clients. No paid
API is required. URLs default to ``127.0.0.1`` and reject non-loopback hosts.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence
from urllib.parse import urlparse

from aie.knowledge.config import (
    DEFAULT_COLIBRI_MODEL,
    DEFAULT_COLIBRI_URL,
    DEFAULT_OLLAMA_URL,
    normalize_colibri_base_url,
    validate_localhost_url,
)
from aie.knowledge.models import KnowledgeConfigError

from .errors import AdkError

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_OPENAI_NAMES = frozenset({"openai", "openai-compatible", "openai_compatible", "colibri"})
_DEFAULT_OLLAMA_MODEL = "qwen2.5:7b-instruct"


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
    """OpenAI-compatible ``/v1/chat/completions`` client for loopback servers."""

    def __init__(
        self,
        *,
        name: str,
        base_url: str,
        model: str,
        timeout: float = 30.0,
        api_key: str = "",
        opener: object | None = None,
    ) -> None:
        self.name = name
        self.base_url = _localhost(_openai_base(base_url))
        self.model = model
        self.timeout = timeout
        self.api_key = api_key.strip()
        self._opener = opener if opener is not None else urllib.request.urlopen

    def complete(self, messages: Sequence[Mapping[str, Any]], tools: Sequence[Mapping[str, Any]]) -> ModelTurn:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [_openai_message(item) for item in messages],
            "stream": False,
        }
        converted = _openai_tools(tools)
        if converted:
            payload["tools"] = converted
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        body = _post_json(
            self._opener,
            _chat_completions_url(self.base_url),
            payload,
            headers=headers,
            timeout=self.timeout,
            label=self.name,
        )
        return _turn_from_openai(body)


class OllamaBackend(ModelBackend):
    """Native Ollama ``/api/chat`` client. Loopback only."""

    name = "ollama"

    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        timeout: float = 30.0,
        opener: object | None = None,
    ) -> None:
        self.base_url = _localhost(_strip_v1(base_url))
        self.model = model
        self.timeout = timeout
        self._opener = opener if opener is not None else urllib.request.urlopen

    def complete(self, messages: Sequence[Mapping[str, Any]], tools: Sequence[Mapping[str, Any]]) -> ModelTurn:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [_openai_message(item) for item in messages],
            "stream": False,
        }
        converted = _openai_tools(tools)
        if converted:
            payload["tools"] = converted
        body = _post_json(
            self._opener,
            self.base_url.rstrip("/") + "/api/chat",
            payload,
            headers={"Content-Type": "application/json"},
            timeout=self.timeout,
            label=self.name,
        )
        message = body.get("message") if isinstance(body, dict) else None
        if isinstance(message, dict):
            return ModelTurn(text=_content_text(message.get("content")), tool_calls=_parse_tool_calls(message))
        return _turn_from_openai(body)


def load_backend(profile: str | None = None, env: Mapping[str, str] | None = None) -> ModelBackend:
    environ = os.environ if env is None else env
    name = (profile or environ.get("AIE_ADK_BACKEND") or "mock").strip().lower()
    if name in {"", "mock", "scripted"}:
        return MockBackend()
    if name == "ollama":
        return OllamaBackend(base_url=ollama_loopback_url(environ), model=_ollama_model(environ), timeout=_timeout(environ))
    if name in _OPENAI_NAMES:
        base = openai_loopback_url(environ, backend=name)
        model = _openai_model(environ, backend=name)
        key = _api_key(environ)
        label = "colibri" if name == "colibri" else "openai-compatible"
        return HttpChatBackend(name=label, base_url=base, model=model, timeout=_timeout(environ), api_key=key)
    raise AdkError(f"unknown ADK backend: {name}")


def ollama_loopback_url(env: Mapping[str, str] | None = None) -> str:
    """Resolve a loopback Ollama URL from ADK and existing knowledge env vars."""

    environ = os.environ if env is None else env
    for key in ("AIE_OLLAMA_BASE_URL", "OLLAMA_BASE_URL"):
        value = str(environ.get(key) or "").strip()
        if value:
            return _localhost(_normalize_http_url(value))
    host = str(environ.get("OLLAMA_HOST") or "").strip()
    if host:
        return _localhost(_normalize_http_url(host))
    return DEFAULT_OLLAMA_URL


def openai_loopback_url(env: Mapping[str, str] | None = None, *, backend: str = "openai-compatible") -> str:
    """Resolve a loopback OpenAI-compatible URL. Colibri defaults to port 8000."""

    environ = os.environ if env is None else env
    keys = ("AIE_ADK_OPENAI_BASE_URL", "AIE_OPENAI_COMPAT_BASE_URL", "AIE_COLIBRI_BASE_URL")
    if backend == "colibri":
        keys = ("AIE_COLIBRI_BASE_URL", "AIE_ADK_OPENAI_BASE_URL", "AIE_OPENAI_COMPAT_BASE_URL")
    for key in keys:
        value = str(environ.get(key) or "").strip()
        if value:
            return _localhost(_openai_base(value))
    return DEFAULT_COLIBRI_URL


def describe_backend(profile: str | None = None, env: Mapping[str, str] | None = None) -> dict[str, Any]:
    backend = load_backend(profile, env)
    payload: dict[str, Any] = {"name": backend.name, "default": backend.name == "mock"}
    if isinstance(backend, (HttpChatBackend, OllamaBackend)):
        payload["base_url"] = backend.base_url
        payload["model"] = backend.model
        payload["loopback"] = True
    return payload


def _ollama_model(env: Mapping[str, str]) -> str:
    return str(env.get("AIE_ADK_MODEL") or env.get("AIE_OLLAMA_MODEL") or _DEFAULT_OLLAMA_MODEL).strip() or _DEFAULT_OLLAMA_MODEL


def _openai_model(env: Mapping[str, str], *, backend: str) -> str:
    if backend == "colibri":
        return str(env.get("AIE_ADK_MODEL") or env.get("AIE_COLIBRI_MODEL") or DEFAULT_COLIBRI_MODEL).strip() or DEFAULT_COLIBRI_MODEL
    return str(
        env.get("AIE_ADK_MODEL")
        or env.get("AIE_OPENAI_COMPAT_MODEL")
        or env.get("AIE_COLIBRI_MODEL")
        or DEFAULT_COLIBRI_MODEL
    ).strip() or DEFAULT_COLIBRI_MODEL


def _api_key(env: Mapping[str, str]) -> str:
    for key in ("AIE_ADK_OPENAI_API_KEY", "AIE_COLIBRI_API_KEY", "COLI_API_KEY"):
        value = str(env.get(key) or "").strip()
        if value:
            return value
    return ""


def _timeout(env: Mapping[str, str]) -> float:
    raw = str(env.get("AIE_ADK_TIMEOUT") or "").strip()
    if not raw:
        return 30.0
    try:
        value = float(raw)
    except ValueError:
        return 30.0
    return value if value > 0 else 30.0


def _localhost(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.username or parsed.password:
        raise AdkError("ADK model backends must not include credentials")
    if host not in _LOCAL_HOSTS:
        raise AdkError("ADK model backends must use a loopback URL")
    try:
        validate_localhost_url(url if "://" in url else f"http://{url}", label="ADK backend URL")
    except KnowledgeConfigError as exc:
        raise AdkError(str(exc)) from exc
    return url


def _normalize_http_url(value: str) -> str:
    text = value.strip()
    if not text:
        return DEFAULT_OLLAMA_URL
    if "://" not in text:
        text = "http://" + text
    return text.rstrip("/")


def _strip_v1(url: str) -> str:
    trimmed = _normalize_http_url(url)
    if trimmed.endswith("/v1"):
        return trimmed[: -len("/v1")]
    return trimmed


def _openai_base(url: str) -> str:
    return normalize_colibri_base_url(_normalize_http_url(url) if "://" in url or url else url)


def _chat_completions_url(base_url: str) -> str:
    trimmed = base_url.rstrip("/")
    if trimmed.endswith("/chat/completions"):
        return trimmed
    return trimmed + "/chat/completions"


def _openai_message(item: Mapping[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {"role": item.get("role"), "content": item.get("content")}
    if item.get("tool_calls"):
        payload["tool_calls"] = item.get("tool_calls")
    if item.get("name"):
        payload["name"] = item.get("name")
    return payload


def _openai_tools(tools: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    converted: list[dict[str, Any]] = []
    for item in tools:
        if not isinstance(item, Mapping):
            continue
        if item.get("type") == "function" and isinstance(item.get("function"), Mapping):
            converted.append(dict(item))
            continue
        name = str(item.get("name") or "")
        if not name:
            continue
        function: dict[str, Any] = {"name": name}
        if item.get("description"):
            function["description"] = item.get("description")
        parameters = item.get("parameters") or item.get("input_schema") or item.get("inputSchema")
        if isinstance(parameters, Mapping):
            function["parameters"] = dict(parameters)
        converted.append({"type": "function", "function": function})
    return converted


def _turn_from_openai(body: object) -> ModelTurn:
    if not isinstance(body, dict):
        return ModelTurn(text="")
    choices = body.get("choices")
    if not isinstance(choices, list) or not choices:
        message = body.get("message")
        if isinstance(message, dict):
            return ModelTurn(text=_content_text(message.get("content")), tool_calls=_parse_tool_calls(message))
        return ModelTurn(text="")
    first = choices[0] if isinstance(choices[0], dict) else {}
    message = first.get("message") if isinstance(first.get("message"), dict) else {}
    text = _content_text((message or {}).get("content")) or _content_text(first.get("text"))
    return ModelTurn(text=text, tool_calls=_parse_tool_calls(message or first))


def _parse_tool_calls(message: Mapping[str, Any]) -> list[dict[str, Any]]:
    raw = message.get("tool_calls")
    if not isinstance(raw, list):
        function_call = message.get("function_call")
        raw = [function_call] if isinstance(function_call, dict) else []
    calls: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        function = item.get("function") if isinstance(item.get("function"), dict) else item
        name = str(function.get("name") or item.get("name") or "").strip()
        arguments = function.get("arguments") if "arguments" in function else item.get("arguments")
        if isinstance(arguments, str):
            try:
                parsed = json.loads(arguments) if arguments.strip() else {}
            except json.JSONDecodeError:
                parsed = {"raw": arguments}
            arguments = parsed
        if not isinstance(arguments, dict):
            arguments = {}
        if name:
            calls.append({"name": name, "arguments": arguments})
    return calls


def _content_text(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str) and item:
                parts.append(item)
            elif isinstance(item, dict):
                text = item.get("text")
                if isinstance(text, str) and text:
                    parts.append(text)
        return "\n".join(parts)
    return ""


def _post_json(
    opener: object,
    url: str,
    payload: Mapping[str, Any],
    *,
    headers: Mapping[str, str],
    timeout: float,
    label: str,
) -> dict[str, Any]:
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=dict(headers),
        method="POST",
    )
    try:
        with opener(request, timeout=timeout) as response:  # type: ignore[operator]
            raw = response.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise AdkError(f"{label} backend failed: {exc}") from exc
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise AdkError(f"{label} backend returned unreadable JSON") from exc
    return body if isinstance(body, dict) else {}
