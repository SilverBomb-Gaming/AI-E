from __future__ import annotations

import json
from pathlib import Path

import pytest

from aie.knowledge.generate import GuardedGenerator, GuardedSummarizer
from aie.knowledge.guard import GuardResult, GuardSettings
from aie.knowledge.mcp_tools import execute_knowledge_tool
from aie.knowledge.models import Citation, KnowledgeConfigError
from aie.memory.mcp_server import MemoryMcpServer
from aie.memory.store import MemoryStore
from aie.memory.summarize import load_summarizer, summarizer_from_env


def _settings(*, command: str = "gpu-guard-test", cpu_fallback: bool = False) -> GuardSettings:
    return GuardSettings(
        command=command,
        job_type="gpu_analysis",
        vram_mb=0,
        est_min=1,
        no_wait=True,
        cpu_fallback=cpu_fallback,
        ollama_base_url="http://127.0.0.1:11434",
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


def test_guard_modules_do_not_call_urlopen() -> None:
    root = Path(__file__).resolve().parents[1] / "aie" / "knowledge"
    for name in ("generate.py", "guard.py"):
        text = (root / name).read_text(encoding="utf-8")
        assert "urlopen" not in text
        assert "from .colibri import" not in text
        assert "import colibri" not in text


def test_summarizer_success_and_exit_75_never_call_ollama(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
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
        assert "aie.knowledge.ollama_child" in child
        assert "--num-gpu" not in child
        request = Path(child[child.index("--request") + 1])
        body = json.loads(request.read_text(encoding="utf-8"))
        assert "First fact." in body["texts"][0]
        return GuardResult(0, json.dumps({"mode": "gpu", "answer": "Combined facts."}), "")

    summarizer = GuardedSummarizer(
        base_url="http://127.0.0.1:11434",
        model="local-test",
        settings=_settings(),
        runner=success,
    )
    result = store.compact(project="video", summarizer=summarizer, keep_recent=0, min_batch=1)
    assert result.summary_mode == "ollama"
    assert result.summary is not None
    assert result.summary.text == "Combined facts."

    calls: list[list[str]] = []

    def deferred(argv: list[str]) -> GuardResult:
        calls.append(list(argv))
        return GuardResult(75, "", "deferred")

    store.write(project="video", agent="other", text="Only this note.")
    fallback = store.compact(
        project="video",
        agent="other",
        summarizer=GuardedSummarizer(
            base_url="http://127.0.0.1:11434",
            model="local-test",
            settings=_settings(),
            runner=deferred,
        ),
        keep_recent=0,
        min_batch=1,
    )
    assert len(calls) == 1
    assert fallback.summary_mode == "extractive"
    assert fallback.summary is not None
    assert fallback.summary.text.startswith("Extractive summary")
    store.close()


def test_cpu_fallback_stays_inside_gpu_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)

    def runner(argv: list[str]) -> GuardResult:
        fallback = argv[argv.index("--cpu-fallback") + 1]
        assert "--num-gpu" in fallback
        assert "0" in fallback.split()
        child = argv[argv.index("--") + 1 :]
        assert "--num-gpu" not in child
        return GuardResult(0, json.dumps({"mode": "cpu", "answer": "CPU summary."}), "")

    text = GuardedSummarizer(
        base_url="http://127.0.0.1:11434",
        model="local-test",
        settings=_settings(cpu_fallback=True),
        runner=runner,
    ).summarize(["A note."])
    assert text == "CPU summary."


def test_generator_returns_citations_on_deferral_and_when_unguarded(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    citation = _citation()

    def deferred(_argv: list[str]) -> GuardResult:
        return GuardResult(75, "", "")

    deferred_result = GuardedGenerator(
        model="local-test",
        base_url="http://127.0.0.1:11434",
        settings=_settings(),
        runner=deferred,
    ).answer("What is the preview width?", [citation])
    assert deferred_result.answer_mode == "extractive"
    assert deferred_result.deferred is True
    assert "exit 75" in deferred_result.reason
    assert deferred_result.citations == (citation,)
    assert "Preview width is 640." in deferred_result.answer
    assert "video-1" in deferred_result.answer

    def forbidden(_argv: list[str]) -> GuardResult:
        raise AssertionError("guard should not run")

    missing = GuardedGenerator(
        model="local-test",
        base_url="http://127.0.0.1:11434",
        settings=_settings(command=""),
        runner=forbidden,
    ).answer("What is the preview width?", [citation])
    assert missing.deferred is True
    assert missing.answer_mode == "extractive"
    assert "not configured" in missing.reason
    assert missing.citations == (citation,)


def test_generator_success_keeps_citations(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)

    def runner(argv: list[str]) -> GuardResult:
        assert argv[0] == "gpu-guard-test"
        assert "--cpu-fallback" not in argv
        return GuardResult(0, json.dumps({"mode": "gpu", "answer": "The preview is 640."}), "")

    result = GuardedGenerator(
        model="local-test",
        base_url="http://127.0.0.1:11434",
        settings=_settings(),
        runner=runner,
    ).answer("What is the preview width?", [_citation()])
    assert result.answer_mode == "guarded"
    assert result.deferred is False
    assert result.answer == "The preview is 640."
    assert result.citations[0].chunk_id == "video-1"


def test_load_summarizer_is_guarded_and_ignores_excluded_embed_model(tmp_path: Path) -> None:
    config = tmp_path / "knowledge.toml"
    config.write_text('embed_model = "jinaai/jina-embeddings-v3"\n', encoding="utf-8")
    summarizer = summarizer_from_env(
        {
            "AIE_MEMORY_SUMMARY_MODEL": "local-test",
            "AIE_KNOWLEDGE_CONFIG": str(config),
        }
    )
    assert isinstance(summarizer, GuardedSummarizer)
    with pytest.raises(KnowledgeConfigError):
        from aie.knowledge.config import load_knowledge_config

        load_knowledge_config({"AIE_KNOWLEDGE_CONFIG": str(config)})
    assert load_summarizer({"AIE_OLLAMA_BASE_URL": "not-a-url", "AIE_MEMORY_SUMMARY_MODEL": "local-test"}) is None
    assert summarizer_from_env({}) is None


def test_knowledge_mcp_stub_rejects_endpoints_and_stays_opt_in(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    store = MemoryStore(tmp_path)
    listed = MemoryMcpServer(store).handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert listed is not None
    assert [item["name"] for item in listed["result"]["tools"]] == [
        "memory_write",
        "memory_search",
        "memory_forget",
        "memory_compact",
    ]
    enabled = MemoryMcpServer(store, include_knowledge=True)
    names = [item["name"] for item in enabled.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]]  # type: ignore[index]
    assert names[:4] == ["memory_write", "memory_search", "memory_forget", "memory_compact"]
    assert names[4:] == [
        "knowledge_search",
        "knowledge_answer",
        "knowledge_ingest",
        "recipe_save",
        "recipe_search",
    ]
    rejected = enabled.handle(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "knowledge_answer", "arguments": {"project": "video", "query": "width", "base_url": "http://example.invalid"}},
        }
    )
    assert rejected is not None
    body = json.loads(rejected["result"]["content"][0]["text"])
    assert body["ok"] is False
    assert body["error"] == "unexpected argument: base_url"
    stub = execute_knowledge_tool("knowledge_search", {"project": "video", "query": "width"})
    assert stub["count"] == 0
    assert "No model was called" in stub["warning"]
    direct = execute_knowledge_tool("knowledge_answer", {"project": "video", "query": "width", "model": "local-test"})
    assert direct["ok"] is False
    store.close()
