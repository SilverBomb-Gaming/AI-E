"""Guarded generation and the compaction summarizer.

Every model call is a child of ``gpu_guard``. Exit 75 returns cited
passages. An optional CPU Ollama fallback is passed to ``gpu_guard`` as
``--cpu-fallback`` and is not run by this process. Colibri uses the same
guard path and has no unguarded fallback. There is no direct HTTP client
here.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Sequence

from aie.memory.names import redact_text

from .context import assemble_context
from .guard import (
    EXIT_DEFERRED,
    GuardNotConfigured,
    GuardResult,
    GuardSettings,
    Runner,
    build_guard_argv,
    run_guarded,
    subprocess_runner,
)
from .models import Citation, GenerationResult

_KEEP_ALIVE = "30s"


class GuardedSummarizer:
    """``Summarizer`` implementation that never calls a local model itself."""

    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        settings: GuardSettings,
        timeout: float = 20.0,
        runner: Runner | None = None,
        backend: str = "ollama",
    ) -> None:
        self.backend = _backend_name(backend)
        self.base_url = base_url.strip().rstrip("/")
        self.model = model.strip()
        if not self.model:
            raise ValueError("summary model is empty")
        self.settings = settings
        self.summary_mode = "colibri" if self.backend == "colibri" else "ollama"
        self._runner = runner if runner is not None else subprocess_runner(timeout=timeout)

    def summarize(self, texts: Sequence[str]) -> str:
        from aie.memory.summarize import SummarizerError

        redacted = [redact_text(str(text)) for text in texts]
        try:
            result, mode = _invoke(
                settings=self.settings,
                base_url=self.base_url,
                model=self.model,
                request={"kind": "summary", "texts": redacted},
                name="aie-memory-compact",
                runner=self._runner,
                backend=self.backend,
            )
        except GuardNotConfigured as exc:
            raise SummarizerError("gpu_guard command is not configured") from exc
        if result.returncode == EXIT_DEFERRED:
            raise SummarizerError("gpu_guard deferred the summary (exit 75)")
        if result.returncode != 0:
            raise SummarizerError(f"gpu_guard exited {result.returncode}")
        answer = _answer_text(result.stdout)
        if not answer:
            raise SummarizerError("local summarizer returned an empty summary")
        if mode not in {"gpu", "cpu"}:
            raise SummarizerError("local summarizer returned an unreadable summary")
        return answer[:2000]


class GuardedGenerator:
    """Answer from citations, or return those citations when the guard defers."""

    def __init__(
        self,
        *,
        model: str,
        base_url: str,
        settings: GuardSettings,
        timeout: float = 20.0,
        runner: Runner | None = None,
        backend: str = "ollama",
    ) -> None:
        self.backend = _backend_name(backend)
        self.model = model.strip()
        self.base_url = base_url.strip().rstrip("/")
        self.settings = settings
        self._runner = runner if runner is not None else subprocess_runner(timeout=timeout)

    def answer(self, question: str, citations: Sequence[Citation]) -> GenerationResult:
        cited = tuple(citations)
        if not self.model:
            return _extractive(cited, deferred=False, reason="")
        if not self.settings.command.strip():
            return _extractive(cited, deferred=True, reason="gpu_guard command is not configured")
        passages = [
            {
                "id": item.chunk_id,
                "source_id": item.source_id,
                "page": item.page,
                "licence": item.licence,
                "reference_only": item.reference_only,
                "heading": item.heading,
                "text": redact_text(item.text),
            }
            for item in cited
        ]
        fenced = assemble_context(cited)
        try:
            result, mode = _invoke(
                settings=self.settings,
                base_url=self.base_url,
                model=self.model,
                request={
                    "kind": "answer",
                    "question": redact_text(question),
                    "passages": passages,
                    "context": fenced,
                },
                name="aie-knowledge-answer",
                runner=self._runner,
                backend=self.backend,
            )
        except GuardNotConfigured:
            return _extractive(cited, deferred=True, reason="gpu_guard command is not configured")
        if result.returncode == EXIT_DEFERRED:
            return _extractive(cited, deferred=True, reason="gpu_guard deferred the request (exit 75)")
        if result.returncode != 0:
            return _extractive(cited, deferred=False, reason=f"gpu_guard exited {result.returncode}")
        answer = _answer_text(result.stdout)
        if not answer or mode not in {"gpu", "cpu"}:
            return _extractive(cited, deferred=False, reason="guarded generation returned an empty answer")
        return GenerationResult(
            answer=redact_text(answer)[:4000],
            answer_mode="cpu_fallback" if mode == "cpu" else "guarded",
            citations=cited,
            deferred=False,
            reason="",
        )


def _invoke(
    *,
    settings: GuardSettings,
    base_url: str,
    model: str,
    request: dict[str, object],
    name: str,
    runner: Runner,
    backend: str,
) -> tuple[GuardResult, str]:
    path = _write_request(request)
    try:
        child = _child_argv(backend=backend, base_url=base_url, model=model, request_path=path, num_gpu=None)
        fallback = None
        if settings.cpu_fallback and backend == "ollama":
            fallback = _child_argv(
                backend=backend, base_url=base_url, model=model, request_path=path, num_gpu=0
            )
        argv = build_guard_argv(settings, child=child, fallback_child=fallback, name=name)
        result = run_guarded(argv, runner=runner)
        return result, _mode(result.stdout)
    finally:
        path.unlink(missing_ok=True)


def _child_argv(
    *,
    backend: str,
    base_url: str,
    model: str,
    request_path: Path,
    num_gpu: int | None,
) -> list[str]:
    module = "aie.knowledge.colibri_child" if backend == "colibri" else "aie.knowledge.ollama_child"
    argv = [
        sys.executable,
        "-m",
        module,
        "--base-url",
        base_url,
        "--model",
        model,
        "--request",
        str(request_path),
    ]
    if backend != "colibri":
        argv.extend(["--keep-alive", _KEEP_ALIVE])
        if num_gpu is not None:
            argv.extend(["--num-gpu", str(num_gpu)])
    return argv


def generator_from_settings(
    settings: GuardSettings,
    *,
    gen_model: str = "",
    timeout: float | None = None,
    runner: Runner | None = None,
) -> GuardedGenerator:
    """Build a guarded generator for the configured backend. Does not open a socket."""

    backend = _backend_name(settings.inference_backend)
    if backend == "colibri":
        model = gen_model.strip() or settings.colibri_model
        base_url = settings.colibri_base_url
        wait = 120.0 if timeout is None else timeout
    else:
        model = gen_model.strip()
        base_url = settings.ollama_base_url
        wait = 20.0 if timeout is None else timeout
    return GuardedGenerator(
        model=model,
        base_url=base_url,
        settings=settings,
        timeout=wait,
        runner=runner,
        backend=backend,
    )


def _backend_name(value: str) -> str:
    text = str(value or "ollama").strip().lower() or "ollama"
    if text not in {"ollama", "colibri"}:
        raise ValueError("inference backend is not supported")
    return text


def _write_request(payload: dict[str, object]) -> Path:
    handle = tempfile.NamedTemporaryFile(prefix="aie-guard-", suffix=".json", delete=False)
    path = Path(handle.name)
    try:
        handle.write(json.dumps(payload).encode("utf-8"))
    finally:
        handle.close()
    os.chmod(path, 0o600)
    return path


def _answer_text(stdout: str) -> str:
    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError:
        return ""
    if not isinstance(payload, dict):
        return ""
    text = payload.get("answer")
    if not isinstance(text, str):
        return ""
    return text.strip()


def _mode(stdout: str) -> str:
    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError:
        return ""
    if not isinstance(payload, dict):
        return ""
    mode = payload.get("mode")
    return mode if isinstance(mode, str) else ""


def _extractive(citations: Sequence[Citation], *, deferred: bool, reason: str) -> GenerationResult:
    lines = ["Cited passages (no model)."]
    if reason:
        lines.append(reason)
    if not citations:
        lines.append("- (no passages)")
    for item in citations:
        page = "" if item.page is None else f" p.{item.page}"
        flag = " reference-only" if item.reference_only else ""
        snippet = " ".join(redact_text(item.text).split())[:300]
        lines.append(f"- [{item.chunk_id}] {item.source_id}{page} {item.licence}{flag}: {snippet}")
    lines.append(assemble_context(citations) if citations else assemble_context(()))
    return GenerationResult(
        answer="\n".join(lines),
        answer_mode="extractive",
        citations=tuple(citations),
        deferred=deferred,
        reason=reason,
    )
