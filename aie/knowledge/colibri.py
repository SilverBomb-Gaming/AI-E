"""OpenAI-compatible client for a localhost Colibri server.

This module is imported only by the gpu_guard child. The parent knowledge
process does not open a socket. ``coli serve`` is an external process.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Mapping, Sequence
from urllib.parse import urlparse

from aie.memory.summarize import SummarizerError

from .config import DEFAULT_COLIBRI_URL, normalize_colibri_base_url, validate_localhost_url
from .models import KnowledgeConfigError


class ColibriError(SummarizerError):
    """The local Colibri server could not produce text."""


class ColibriClient:
    """POST ``/v1/chat/completions`` on a localhost Colibri server."""

    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        timeout: float = 120.0,
        api_key: str = "",
        opener: object | None = None,
    ) -> None:
        self.base_url = validate_colibri_base_url(base_url)
        self.model = model.strip()
        if not self.model:
            raise ValueError("Colibri model is empty")
        self.timeout = timeout
        self.api_key = api_key.strip()
        self._opener = opener if opener is not None else urllib.request.urlopen

    def complete(self, messages: Sequence[Mapping[str, str]]) -> str:
        payload = {
            "model": self.model,
            "stream": False,
            "messages": list(messages),
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            chat_completions_url(self.base_url),
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with self._opener(request, timeout=self.timeout) as response:  # type: ignore[operator]
                raw = response.read()
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise ColibriError("local Colibri server is unreachable") from exc
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError) as exc:
            raise ColibriError("local Colibri server returned unreadable text") from exc
        text = parse_chat_completion(body)
        if not text:
            raise ColibriError("local Colibri server returned an empty answer")
        return text[:4000]


def validate_colibri_base_url(base_url: str) -> str:
    trimmed = normalize_colibri_base_url(base_url or DEFAULT_COLIBRI_URL)
    try:
        validate_localhost_url(trimmed, label="Colibri base URL")
    except KnowledgeConfigError as exc:
        raise ValueError(str(exc)) from exc
    return trimmed


def chat_completions_url(base_url: str) -> str:
    trimmed = validate_colibri_base_url(base_url)
    return f"{trimmed}/chat/completions"


def parse_chat_completion(payload: object) -> str:
    """Read assistant text from an OpenAI-compatible chat completion body."""

    if not isinstance(payload, dict):
        return ""
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        return _fallback_text(payload)
    first = choices[0]
    if not isinstance(first, dict):
        return ""
    message = first.get("message")
    if isinstance(message, dict):
        text = _content_text(message.get("content"))
        if text:
            return text
    delta = first.get("delta")
    if isinstance(delta, dict):
        text = _content_text(delta.get("content"))
        if text:
            return text
    text = first.get("text")
    if isinstance(text, str) and text.strip():
        return text.strip()
    return ""


def parse_chat_completion_stream(raw: str) -> str:
    """Join ``delta.content`` fragments from an SSE chat completion stream."""

    parts: list[str] = []
    for line in raw.splitlines():
        stripped = line.strip()
        if not stripped.startswith("data:"):
            continue
        data = stripped[5:].strip()
        if not data or data == "[DONE]":
            continue
        try:
            payload = json.loads(data)
        except json.JSONDecodeError:
            continue
        text = parse_chat_completion(payload)
        if text:
            parts.append(text)
    return "".join(parts).strip()


def api_key_from_env(env: Mapping[str, str] | None = None) -> str:
    """Return a Colibri API key from the environment. Empty means omit the header."""

    environ = os.environ if env is None else env
    for key in ("AIE_COLIBRI_API_KEY", "COLI_API_KEY"):
        value = str(environ.get(key) or "").strip()
        if value:
            return value
    return ""


def _content_text(content: object) -> str:
    if isinstance(content, str) and content.strip():
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str) and item.strip():
                parts.append(item.strip())
            elif isinstance(item, dict):
                text = item.get("text")
                if isinstance(text, str) and text.strip():
                    parts.append(text.strip())
        return "\n".join(parts).strip()
    return ""


def _fallback_text(payload: Mapping[str, object]) -> str:
    message = payload.get("message")
    if isinstance(message, dict):
        text = _content_text(message.get("content"))
        if text:
            return text
    response = payload.get("response")
    if isinstance(response, str) and response.strip():
        return response.strip()
    return ""


def host_is_loopback(base_url: str) -> bool:
    host = (urlparse(base_url).hostname or "").lower()
    return host in {"127.0.0.1", "localhost", "::1"}
