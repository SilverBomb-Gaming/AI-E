"""In-repo golden runner.

This is the local stand-in for a promptfoo suite. Cases are JSON files.
Each case gets a fresh memory database, a fixed clock, and no model call,
so the same file produces the same texts on every machine. Knowledge and
recipe cases open a local SQLite index with the hashing embedder.
"""

from __future__ import annotations

import json
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from aie.knowledge.config import load_knowledge_config
from aie.knowledge.mcp_tools import KNOWLEDGE_TOOL_NAMES, execute_knowledge_tool
from aie.knowledge.runtime import KnowledgeRuntime, open_runtime
from aie.memory.store import MemoryStore
from aie.memory.tools import execute_memory_tool


@dataclass(frozen=True)
class EvalCase:
    name: str
    steps: tuple[dict[str, Any], ...]
    expect: dict[str, Any]


@dataclass(frozen=True)
class EvalReport:
    name: str
    passed: bool
    detail: str


class _Clock:
    def __init__(self) -> None:
        self._current = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def __call__(self) -> datetime:
        value = self._current
        self._current = value + timedelta(seconds=1)
        return value


class _Ids:
    def __init__(self) -> None:
        self._count = 0

    def __call__(self) -> str:
        self._count += 1
        return f"mem_{self._count:04d}"


def load_cases(directory: str | Path) -> list[EvalCase]:
    root = Path(directory)
    cases: list[EvalCase] = []
    for path in sorted(root.glob("*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        entries = payload.get("cases") if isinstance(payload, dict) else None
        if not isinstance(entries, list):
            raise ValueError(f"{path.name} needs a cases list")
        for entry in entries:
            if not isinstance(entry, dict):
                raise ValueError(f"{path.name} has a case that is not an object")
            name = str(entry.get("name") or "").strip()
            steps = entry.get("steps")
            expect = entry.get("expect")
            if not name or not isinstance(steps, list) or not isinstance(expect, dict):
                raise ValueError(f"{path.name} has an incomplete case")
            cases.append(EvalCase(name=name, steps=tuple(steps), expect=expect))
    return cases


def run_directory(directory: str | Path, *, root: str | Path | None = None) -> list[EvalReport]:
    work = Path(root) if root is not None else Path(tempfile.mkdtemp(prefix="aie-eval-"))
    return [
        run_case(case, root=work / "runs" / f"{index:02d}-{_safe(case.name)}")
        for index, case in enumerate(load_cases(directory), start=1)
    ]


def run_case(case: EvalCase, *, root: str | Path) -> EvalReport:
    location = Path(root)
    store = MemoryStore(location, clock=_Clock(), id_factory=_Ids())
    runtime: KnowledgeRuntime | None = None
    previous: dict[str, Any] | None = None
    try:
        if _needs_knowledge(case):
            config = load_knowledge_config(
                {
                    "AIE_KNOWLEDGE_DIR": str(location / "knowledge"),
                    "AIE_EMBED_RUNTIME": "hashing",
                    "AIE_RERANK_RUNTIME": "lexical",
                }
            )
            runtime = open_runtime(config, root=location / "knowledge", clock=_Clock())
        for step in case.steps:
            tool_name = str(step.get("tool") or "")
            arguments = _resolve(step.get("arguments") or {}, previous)
            if not isinstance(arguments, dict):
                return EvalReport(case.name, False, "step arguments did not resolve to an object")
            if tool_name in KNOWLEDGE_TOOL_NAMES:
                previous = execute_knowledge_tool(tool_name, arguments, runtime=runtime)
            else:
                previous = execute_memory_tool(tool_name, arguments, store=store, summarizer=None)
        if previous is None:
            return EvalReport(case.name, False, "case has no steps")
        mismatch = _mismatch(_view(previous), case.expect)
        if mismatch:
            return EvalReport(case.name, False, mismatch)
        return EvalReport(case.name, True, "ok")
    finally:
        store.close()
        if runtime is not None:
            runtime.close()


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    directory = Path(args[0]) if args else Path(__file__).resolve().parent / "golden"
    reports = run_directory(directory)
    failed = 0
    for report in reports:
        status = "PASS" if report.passed else "FAIL"
        print(f"{status} {report.name} {report.detail}")
        if not report.passed:
            failed += 1
    if not reports:
        print(f"FAIL no cases in {directory}")
        return 1
    return 1 if failed else 0


def _needs_knowledge(case: EvalCase) -> bool:
    return any(str(step.get("tool") or "") in KNOWLEDGE_TOOL_NAMES for step in case.steps)


def _view(result: dict[str, Any]) -> dict[str, Any]:
    records = result.get("records") if isinstance(result.get("records"), list) else []
    texts: list[Any] = []
    headings: list[Any] = []
    for item in records:
        if not isinstance(item, dict):
            continue
        if item.get("text"):
            texts.append(item.get("text"))
        elif item.get("title"):
            texts.append(item.get("title"))
        if "heading" in item:
            headings.append(item.get("heading"))
    if not texts and isinstance(result.get("texts"), list):
        texts = list(result["texts"])
    return {
        "ok": result.get("ok"),
        "count": result.get("count"),
        "texts": texts,
        "headings": headings,
        "summary_mode": result.get("summary_mode"),
        "forgotten_count": result.get("forgotten_count"),
        "error": result.get("error"),
        "warning": result.get("warning"),
        "skipped": result.get("skipped"),
        "chunk_count": result.get("chunk_count"),
        "source_id": result.get("source_id"),
        "context": result.get("context") or result.get("answer"),
        "answer_mode": result.get("answer_mode"),
        "recipe_id": result.get("recipe_id"),
    }


def _mismatch(actual: dict[str, Any], expect: dict[str, Any]) -> str | None:
    for key, expected in expect.items():
        if key == "contains":
            haystack = str(actual.get("context") or "")
            missing = [item for item in expected if item not in haystack]
            if missing:
                return f"contains: missing {missing!r}"
            continue
        if key == "text_contains":
            joined = "\n".join(str(item) for item in (actual.get("texts") or []))
            missing = [item for item in expected if item not in joined]
            if missing:
                return f"text_contains: missing {missing!r}"
            continue
        if actual.get(key) != expected:
            return f"{key}: expected {expected!r} got {actual.get(key)!r}"
    return None


def _resolve(value: Any, previous: dict[str, Any] | None) -> Any:
    if isinstance(value, str) and value.startswith("$prev"):
        current: Any = previous
        for part in value.split(".")[1:]:
            if current is None:
                return None
            if isinstance(current, dict):
                current = current.get(part)
            elif isinstance(current, list) and part.isdigit():
                index = int(part)
                current = current[index] if 0 <= index < len(current) else None
            else:
                return None
        return current
    if isinstance(value, dict):
        return {key: _resolve(item, previous) for key, item in value.items()}
    if isinstance(value, list):
        return [_resolve(item, previous) for item in value]
    return value


def _safe(name: str) -> str:
    cleaned = "".join(character if character.isalnum() else "-" for character in name.lower())
    return cleaned.strip("-") or "case"


if __name__ == "__main__":
    raise SystemExit(main())
