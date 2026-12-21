from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from aie.knowledge.colibri import (
    ColibriClient,
    ColibriError,
    chat_completions_url,
    parse_chat_completion,
    parse_chat_completion_stream,
)
from aie.knowledge.colibri_child import main as colibri_child_main
from aie.knowledge.config import (
    DEFAULT_COLIBRI_MODEL,
    colibri_serve_argv,
    load_knowledge_config,
)
from aie.knowledge.generate import GuardedGenerator, GuardedSummarizer, generator_from_settings
from aie.knowledge.guard import GuardResult, GuardSettings, load_guard_settings
from aie.knowledge.models import Citation, KnowledgeConfigError
from aie.memory.store import MemoryStore
from aie.memory.summarize import load_summarizer, summarizer_from_env

REPO_ROOT = Path(__file__).resolve().parents[1]


def _settings(
    *,
    command: str = "gpu-guard-test",
    cpu_fallback: bool = False,
    backend: str = "colibri",
) -> GuardSettings:
    return GuardSettings(
        command=command,
        job_type="gpu_analysis",
        vram_mb=0,
        est_min=1,
        no_wait=True,
        cpu_fallback=cpu_fallback,
        ollama_base_url="http://127.0.0.1:11434",
        inference_backend=backend,
        colibri_base_url="http://127.0.0.1:8000/v1",
        colibri_model=DEFAULT_COLIBRI_MODEL,
    )


def _citation() -> Citation:
    return Citation(
        chunk_id="video-1",
        source_id="manual",
        project="video",
        page=4,
        licence="reference-only",
        text="Preview width is 640.",
        score=0.5,
        reference_only=True,
        heading="Preview",
    )


def test_default_backend_stays_ollama_and_colibri_paths_are_portable(tmp_path: Path) -> None:
    config = load_knowledge_config({}, home=tmp_path / "home")
    assert config.inference_backend == "ollama"
    assert config.colibri_bin == "coli"
    assert config.colibri_model_dir is None
    assert config.colibri_cache_dir == (tmp_path / "home" / ".aie" / "knowledge" / "colibri-cache").resolve()
    selected = load_knowledge_config(
        {
            "AIE_INFERENCE_BACKEND": "colibri",
            "AIE_COLIBRI_BASE_URL": "http://localhost:8000",
            "AIE_COLIBRI_MODEL": "glm-5.2-colibri",
            "AIE_COLIBRI_BIN": str(tmp_path / "bin" / "coli"),
            "AIE_COLIBRI_MODEL_DIR": str(tmp_path / "models" / "glm52"),
            "AIE_COLIBRI_CACHE_DIR": str(tmp_path / "cache" / "colibri"),
        },
        home=tmp_path / "home",
    )
    assert selected.inference_backend == "colibri"
    assert selected.colibri_base_url == "http://localhost:8000/v1"
    assert selected.colibri_model_dir == (tmp_path / "models" / "glm52").resolve()
    assert selected.colibri_cache_dir == (tmp_path / "cache" / "colibri").resolve()
    assert not selected.colibri_model_dir.exists()
    assert not selected.colibri_cache_dir.exists()
    argv = colibri_serve_argv(
        binary=selected.colibri_bin,
        base_url=selected.colibri_base_url,
        model=selected.colibri_model,
        model_dir=selected.colibri_model_dir,
    )
    assert argv[0] == str(tmp_path / "bin" / "coli")
    assert argv[1] == "serve"
    assert "--host" in argv and "localhost" in argv
    assert "--port" in argv and "8000" in argv
    assert str(selected.colibri_model_dir) in argv


def test_config_file_selects_colibri_and_env_overrides(tmp_path: Path) -> None:
    config_path = tmp_path / "knowledge.toml"
    config_path.write_text(
        "\n".join(
            [
                "[generation]",
                'backend = "colibri"',
                "",
                "[colibri]",
                'base_url = "http://127.0.0.1:8000/v1"',
                'model = "glm-5.2-colibri"',
                f"model_dir = '{tmp_path / 'file-models'}'",
                f"cache_dir = '{tmp_path / 'file-cache'}'",
            ]
        ),
        encoding="utf-8",
    )
    from_file = load_knowledge_config({"AIE_KNOWLEDGE_CONFIG": str(config_path)}, home=tmp_path / "home")
    assert from_file.inference_backend == "colibri"
    assert from_file.colibri_model_dir == (tmp_path / "file-models").resolve()
    overridden = load_knowledge_config(
        {
            "AIE_KNOWLEDGE_CONFIG": str(config_path),
            "AIE_INFERENCE_BACKEND": "ollama",
            "AIE_COLIBRI_CACHE_DIR": str(tmp_path / "env-cache"),
        },
        home=tmp_path / "home",
    )
    assert overridden.inference_backend == "ollama"
    assert overridden.colibri_cache_dir == (tmp_path / "env-cache").resolve()


def test_colibri_url_must_be_localhost_and_safe() -> None:
    load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://127.0.0.1:8000/v1"})
    load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://localhost:9000/v1"})
    load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://[::1]:8000/v1"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://example.invalid:8000/v1"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://192.168.0.10:8000/v1"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_COLIBRI_BASE_URL": "http://user:secret@127.0.0.1:8000/v1"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_COLIBRI_BASE_URL": "file:///tmp/coli"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_INFERENCE_BACKEND": "openai"})
    with pytest.raises(ValueError):
        ColibriClient(base_url="http://example.invalid:8000/v1", model="glm-5.2-colibri")


def test_openai_chat_completions_request_and_response_parsing() -> None:
    captured: dict[str, object] = {}

    class Response:
        def read(self) -> bytes:
            return json.dumps(
                {
                    "id": "chatcmpl-test",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "Preview is 640."}}],
                }
            ).encode("utf-8")

        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *_exc: object) -> bool:
            return False

    def opener(request: object, timeout: float) -> Response:
        captured["timeout"] = timeout
        captured["url"] = request.full_url  # type: ignore[attr-defined]
        captured["body"] = json.loads(request.data.decode("utf-8"))  # type: ignore[attr-defined]
        captured["headers"] = dict(request.header_items())  # type: ignore[attr-defined]
        return Response()

    client = ColibriClient(
        base_url="http://127.0.0.1:8000/v1",
        model="glm-5.2-colibri",
        timeout=3,
        api_key="local",
        opener=opener,
    )
    assert client.complete([{"role": "user", "content": "width?"}]) == "Preview is 640."
    assert captured["url"] == "http://127.0.0.1:8000/v1/chat/completions"
    body = captured["body"]
    assert isinstance(body, dict)
    assert body["model"] == "glm-5.2-colibri"
    assert body["stream"] is False
    assert body["messages"][0]["content"] == "width?"
    headers = captured["headers"]
    assert isinstance(headers, dict)
    assert headers.get("Authorization") == "Bearer local"
    assert parse_chat_completion({"choices": [{"text": "legacy"}]}) == "legacy"
    assert parse_chat_completion({"choices": [{"message": {"content": [{"type": "text", "text": "parts"}]}}]}) == "parts"
    stream = "\n".join(
        [
            'data: {"choices":[{"delta":{"content":"Pre"}}]}',
            'data: {"choices":[{"delta":{"content":"view"}}]}',
            "data: [DONE]",
        ]
    )
    assert parse_chat_completion_stream(stream) == "Preview"
    assert chat_completions_url("http://127.0.0.1:8000") == "http://127.0.0.1:8000/v1/chat/completions"


def test_colibri_client_failure_is_an_error() -> None:
    def opener(request: object, timeout: float) -> object:
        raise OSError("down")

    client = ColibriClient(base_url="http://127.0.0.1:8000/v1", model="glm-5.2-colibri", opener=opener)
    with pytest.raises(ColibriError):
        client.complete([{"role": "user", "content": "hello"}])


def test_colibri_child_posts_only_when_invoked(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    request_path = tmp_path / "request.json"
    request_path.write_text(json.dumps({"kind": "summary", "texts": ["A note."]}), encoding="utf-8")
    captured: dict[str, object] = {}

    class FakeClient:
        def __init__(self, **kwargs: object) -> None:
            captured.update(kwargs)

        def complete(self, messages: list[dict[str, str]]) -> str:
            captured["messages"] = messages
            return "Child summary."

    monkeypatch.setattr("aie.knowledge.colibri_child.ColibriClient", FakeClient)
    import io
    import sys

    buffer = io.StringIO()
    monkeypatch.setattr(sys, "stdout", buffer)
    code = colibri_child_main(
        ["--base-url", "http://127.0.0.1:8000/v1", "--model", "glm-5.2-colibri", "--request", str(request_path)]
    )
    assert code == 0
    payload = json.loads(buffer.getvalue())
    assert payload == {"mode": "gpu", "answer": "Child summary."}
    assert captured["base_url"] == "http://127.0.0.1:8000/v1"
    assert "untrusted data" in captured["messages"][0]["content"]  # type: ignore[index]


def test_colibri_summarizer_success_and_exit_75_never_bypass_guard(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    store = MemoryStore(tmp_path)
    store.write(project="video", text="First fact.")
    store.write(project="video", text="Second fact.")

    def success(argv: list[str]) -> GuardResult:
        assert argv[0] == "gpu-guard-test"
        assert "--no-wait" in argv
        assert "gpu_analysis" in argv
        child = argv[argv.index("--") + 1 :]
        assert "aie.knowledge.colibri_child" in child
        assert "aie.knowledge.ollama_child" not in child
        assert "--cpu-fallback" not in argv
        request = Path(child[child.index("--request") + 1])
        body = json.loads(request.read_text(encoding="utf-8"))
        assert "First fact." in body["texts"][0]
        return GuardResult(0, json.dumps({"mode": "gpu", "answer": "Combined facts."}), "")

    summarizer = GuardedSummarizer(
        base_url="http://127.0.0.1:8000/v1",
        model="glm-5.2-colibri",
        settings=_settings(cpu_fallback=True),
        runner=success,
        backend="colibri",
    )
    result = store.compact(project="video", summarizer=summarizer, keep_recent=0, min_batch=1)
    assert result.summary_mode == "colibri"
    assert result.summary is not None
    assert result.summary.text == "Combined facts."

    calls: list[list[str]] = []

    def deferred(argv: list[str]) -> GuardResult:
        calls.append(list(argv))
        child = argv[argv.index("--") + 1 :]
        assert "aie.knowledge.colibri_child" in child
        return GuardResult(75, "", "deferred")

    store.write(project="video", agent="other", text="Only this note.")
    fallback = store.compact(
        project="video",
        agent="other",
        summarizer=GuardedSummarizer(
            base_url="http://127.0.0.1:8000/v1",
            model="glm-5.2-colibri",
            settings=_settings(),
            runner=deferred,
            backend="colibri",
        ),
        keep_recent=0,
        min_batch=1,
    )
    assert len(calls) == 1
    assert fallback.summary_mode == "extractive"
    assert fallback.summary is not None
    assert fallback.summary.text.startswith("Extractive summary")
    store.close()


def test_colibri_generator_deferral_missing_guard_and_error_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    citation = _citation()

    def deferred(argv: list[str]) -> GuardResult:
        child = argv[argv.index("--") + 1 :]
        assert "aie.knowledge.colibri_child" in child
        return GuardResult(75, "", "")

    deferred_result = GuardedGenerator(
        model="glm-5.2-colibri",
        base_url="http://127.0.0.1:8000/v1",
        settings=_settings(),
        runner=deferred,
        backend="colibri",
    ).answer("What is the preview width?", [citation])
    assert deferred_result.answer_mode == "extractive"
    assert deferred_result.deferred is True
    assert "exit 75" in deferred_result.reason
    assert deferred_result.citations == (citation,)

    def forbidden(_argv: list[str]) -> GuardResult:
        raise AssertionError("guard should not run")

    missing = GuardedGenerator(
        model="glm-5.2-colibri",
        base_url="http://127.0.0.1:8000/v1",
        settings=_settings(command=""),
        runner=forbidden,
        backend="colibri",
    ).answer("What is the preview width?", [citation])
    assert missing.deferred is True
    assert missing.answer_mode == "extractive"
    assert "not configured" in missing.reason

    def failed(argv: list[str]) -> GuardResult:
        child = argv[argv.index("--") + 1 :]
        assert "aie.knowledge.colibri_child" in child
        return GuardResult(1, "", "boom")

    errored = GuardedGenerator(
        model="glm-5.2-colibri",
        base_url="http://127.0.0.1:8000/v1",
        settings=_settings(),
        runner=failed,
        backend="colibri",
    ).answer("What is the preview width?", [citation])
    assert errored.answer_mode == "extractive"
    assert errored.deferred is False
    assert "gpu_guard exited 1" in errored.reason
    assert "Preview width is 640." in errored.answer


def test_colibri_generator_success_keeps_citations(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)

    def runner(argv: list[str]) -> GuardResult:
        assert argv[0] == "gpu-guard-test"
        child = argv[argv.index("--") + 1 :]
        assert "aie.knowledge.colibri_child" in child
        assert "--cpu-fallback" not in argv
        return GuardResult(0, json.dumps({"mode": "gpu", "answer": "The preview is 640."}), "")

    result = generator_from_settings(_settings(), gen_model="", runner=runner).answer(
        "What is the preview width?", [_citation()]
    )
    assert result.answer_mode == "guarded"
    assert result.answer == "The preview is 640."
    assert result.citations[0].chunk_id == "video-1"


def test_summarizer_from_env_selects_colibri_and_stays_guarded() -> None:
    summarizer = summarizer_from_env(
        {
            "AIE_MEMORY_SUMMARY_MODEL": "glm-5.2-colibri",
            "AIE_INFERENCE_BACKEND": "colibri",
            "AIE_COLIBRI_BASE_URL": "http://127.0.0.1:8000/v1",
            "AIE_GPU_GUARD_CMD": "gpu-guard-test",
        }
    )
    assert isinstance(summarizer, GuardedSummarizer)
    assert summarizer.backend == "colibri"
    assert summarizer.base_url == "http://127.0.0.1:8000/v1"
    assert summarizer.summary_mode == "colibri"
    settings = load_guard_settings({"AIE_INFERENCE_BACKEND": "colibri"})
    assert settings.inference_backend == "colibri"
    assert settings.job_type == "gpu_analysis"
    assert settings.no_wait is True
    assert load_summarizer({"AIE_INFERENCE_BACKEND": "colibri", "AIE_COLIBRI_BASE_URL": "http://example.invalid/v1", "AIE_MEMORY_SUMMARY_MODEL": "glm-5.2-colibri"}) is None
    assert summarizer_from_env({"AIE_INFERENCE_BACKEND": "colibri"}) is None


def test_python_sources_stay_portable() -> None:
    banned = re.compile(r"(?<![A-Za-z])[A-Za-z]:[\\/]|SBG_PC|GeForce|RTX\s?\d|OPTIX|nvidia-smi", re.IGNORECASE)
    roots = [REPO_ROOT / "aie" / "knowledge", REPO_ROOT / "aie" / "memory", REPO_ROOT / "aie" / "evals"]
    checked = 0
    for root in roots:
        for path in root.rglob("*.py"):
            checked += 1
            assert banned.search(path.read_text(encoding="utf-8")) is None, path.name
    assert checked > 0
