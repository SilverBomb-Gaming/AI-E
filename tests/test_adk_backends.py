from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest

from aie.adk.backends import HttpChatBackend, OllamaBackend, load_backend, ollama_loopback_url, openai_loopback_url
from aie.adk.errors import AdkError


class _LoopbackServer:
    def __init__(self, handler_cls: type[BaseHTTPRequestHandler]) -> None:
        self.httpd = HTTPServer(("127.0.0.1", 0), handler_cls)
        self.thread = Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self) -> "_LoopbackServer":
        self.thread.start()
        return self

    def __exit__(self, *args: object) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.httpd.server_address[1]}"


def test_mock_stays_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AIE_ADK_BACKEND", raising=False)
    backend = load_backend()
    assert backend.name == "mock"
    turn = backend.complete([{"role": "user", "content": "hello"}], [{"name": "read_file"}])
    assert "Mock ADK reply" in turn.text


def test_ollama_host_and_loopback_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AIE_OLLAMA_BASE_URL", raising=False)
    monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)
    monkeypatch.setenv("OLLAMA_HOST", "127.0.0.1:11434")
    assert ollama_loopback_url() == "http://127.0.0.1:11434"
    monkeypatch.setenv("OLLAMA_HOST", "example.invalid:11434")
    with pytest.raises(AdkError, match="loopback"):
        ollama_loopback_url()


def test_openai_compat_rejects_remote_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIE_COLIBRI_BASE_URL", "http://example.invalid:8000/v1")
    with pytest.raises(AdkError, match="loopback"):
        openai_loopback_url(backend="colibri")
    with pytest.raises(AdkError, match="loopback"):
        load_backend("colibri", {"AIE_COLIBRI_BASE_URL": "http://192.168.0.10:8000/v1"})


def test_ollama_adapter_against_loopback_server() -> None:
    captured: dict[str, object] = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            captured["path"] = self.path
            captured["payload"] = payload
            body = {
                "message": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [{"function": {"name": "read_file", "arguments": {"path": "note.txt"}}}],
                }
            }
            raw = json.dumps(body).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A003
            return

    with _LoopbackServer(Handler) as server:
        backend = OllamaBackend(base_url=server.url, model="local-test")
        turn = backend.complete(
            [{"role": "user", "content": "read note.txt"}],
            [{"name": "read_file", "description": "Read a file", "parameters": {"type": "object"}}],
        )
    assert captured["path"] == "/api/chat"
    assert turn.tool_calls == [{"name": "read_file", "arguments": {"path": "note.txt"}}]
    payload = captured["payload"]
    assert isinstance(payload, dict)
    assert payload["tools"][0]["function"]["name"] == "read_file"


def test_openai_compat_adapter_against_loopback_server() -> None:
    captured: dict[str, object] = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            captured["path"] = self.path
            captured["payload"] = payload
            body = {
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": "colibri-ok",
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "recipe_search", "arguments": "{\"project\":\"video\"}"},
                                }
                            ],
                        }
                    }
                ]
            }
            raw = json.dumps(body).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A003
            return

    with _LoopbackServer(Handler) as server:
        backend = HttpChatBackend(name="colibri", base_url=server.url + "/v1", model="glm-local")
        turn = backend.complete([{"role": "user", "content": "find recipe"}], [{"name": "recipe_search"}])
    assert captured["path"] == "/v1/chat/completions"
    assert turn.text == "colibri-ok"
    assert turn.tool_calls[0]["name"] == "recipe_search"
    assert turn.tool_calls[0]["arguments"]["project"] == "video"
