"""Knowledge tool schemas for the memory MCP server.

Arguments cannot set a URL, a model, or a guard command. With no runtime
the search tools answer with an empty local result and do not call a model.
When a runtime is attached, ingest, hybrid search, and recipes stay on disk.
``memory_search`` is unchanged.
"""

from __future__ import annotations

from typing import Any

from aie.memory.models import MemoryStoreError

from .context import assemble_context
from .generate import GuardedGenerator
from .models import KnowledgeError, citation_from_chunk
from .retrieve import HybridRetriever
from .runtime import KnowledgeRuntime

_PROJECT = {
    "type": "string",
    "description": "Project namespace. A search never returns another project's chunks.",
}
_AGENT = {
    "type": "string",
    "description": "Optional agent filter inside the project.",
}
_QUERY = {"type": "string", "description": "Question or words to match against indexed chunks."}
_LIMIT = {"type": "integer", "description": "Maximum chunks to return, from 1 to 50."}
_PATH = {"type": "string", "description": "Local file path. URLs are rejected."}
_TEXT = {"type": "string", "description": "Inline document text when no path is given."}
_NAME = {"type": "string", "description": "File name used to choose the chunker for inline text."}
_LICENCE = {"type": "string", "description": "Licence recorded on the source and its chunks."}
_REFERENCE = {"type": "boolean", "description": "Mark the source as reference-only."}
_TITLE = {"type": "string", "description": "Short recipe title."}
_TRIGGER = {"type": "string", "description": "When this recipe should be retrieved."}
_STEPS = {"type": "array", "items": {"type": "string"}, "description": "Ordered recipe steps."}
_INPUTS = {"type": "array", "items": {"type": "string"}, "description": "Inputs the recipe expects."}
_CHECKS = {"type": "array", "items": {"type": "string"}, "description": "Verification checks."}
_NOTES = {"type": "string", "description": "Licence or tool notes. GPL tools stay external processes."}


def _mcp_schema(name: str, description: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": required,
            "properties": properties,
        },
    }


_SPECS: tuple[tuple[str, str, dict[str, Any], list[str]], ...] = (
    (
        "knowledge_search",
        "Search the local knowledge index for one project with BM25, vectors, and RRF. This does not call a model.",
        {"project": _PROJECT, "agent": _AGENT, "query": _QUERY, "limit": _LIMIT},
        ["project", "query"],
    ),
    (
        "knowledge_answer",
        "Answer from retrieved chunks and return citations. Passages are fenced as untrusted data. A model runs only through gpu_guard. Exit 75 returns the cited passages.",
        {"project": _PROJECT, "agent": _AGENT, "query": _QUERY},
        ["project", "query"],
    ),
    (
        "knowledge_ingest",
        "Index a local Markdown, text, JSON, JSONL, or source file. Re-ingesting the same bytes is a no-op. This does not call a model.",
        {
            "project": _PROJECT,
            "agent": _AGENT,
            "path": _PATH,
            "text": _TEXT,
            "name": _NAME,
            "licence": _LICENCE,
            "reference_only": _REFERENCE,
        },
        ["project"],
    ),
    (
        "recipe_save",
        "Save a reusable local workflow: trigger, steps, inputs, and verification checks. This does not call a model.",
        {
            "project": _PROJECT,
            "agent": _AGENT,
            "title": _TITLE,
            "trigger": _TRIGGER,
            "steps": _STEPS,
            "inputs": _INPUTS,
            "checks": _CHECKS,
            "licence": _LICENCE,
            "tool_notes": _NOTES,
        },
        ["project", "title", "trigger", "steps"],
    ),
    (
        "recipe_search",
        "Search saved recipes in one project. This does not call a model.",
        {"project": _PROJECT, "agent": _AGENT, "query": _QUERY, "limit": _LIMIT},
        ["project", "query"],
    ),
)

KNOWLEDGE_MCP_TOOLS: tuple[dict[str, Any], ...] = tuple(
    _mcp_schema(name, description, properties, required) for name, description, properties, required in _SPECS
)

KNOWLEDGE_TOOL_NAMES = frozenset(name for name, _description, _properties, _required in _SPECS)

_ALLOWED: dict[str, frozenset[str]] = {
    name: frozenset(properties) for name, _description, properties, _required in _SPECS
}


def execute_knowledge_tool(
    name: str,
    arguments: dict[str, Any] | None,
    *,
    retriever: HybridRetriever | None = None,
    generator: GuardedGenerator | None = None,
    runtime: KnowledgeRuntime | None = None,
) -> dict[str, Any]:
    """Run one knowledge tool. The process chooses the retriever and generator."""

    tool_name = str(name or "").strip()
    if tool_name not in _ALLOWED:
        return _fail(tool_name or "knowledge", "unknown tool")
    raw = arguments or {}
    if not isinstance(raw, dict):
        return _fail(tool_name, "arguments must be an object")
    unexpected = sorted(set(raw) - _ALLOWED[tool_name])
    if unexpected:
        return _fail(tool_name, f"unexpected argument: {unexpected[0]}")
    active = runtime
    searcher = retriever if retriever is not None else (active.retriever if active is not None else None)
    answerer = generator if generator is not None else (active.generator if active is not None else None)
    try:
        if tool_name == "knowledge_ingest":
            return _ingest(raw, active)
        if tool_name == "recipe_save":
            return _recipe_save(raw, active)
        if tool_name == "recipe_search":
            return _recipe_search(raw, active)
        project = _required_text(raw, "project")
        query = _required_text(raw, "query")
        agent = _optional_text(raw, "agent") or None
        limit = _limit(raw.get("limit"), default=5) if tool_name == "knowledge_search" else None
    except (ValueError, KnowledgeError, MemoryStoreError) as exc:
        return _fail(tool_name, str(exc))
    if searcher is None:
        return {
            "ok": True,
            "tool": tool_name,
            "answer_mode": "extractive",
            "records": [],
            "citations": [],
            "count": 0,
            "deferred": False,
            "warning": "Knowledge retrieval has no local index attached. No model was called.",
        }
    bounded = searcher.top_k if limit is None else limit
    try:
        hits = searcher.search(query, project=project, agent=agent)[:bounded]
    except (KnowledgeError, MemoryStoreError, ValueError) as exc:
        return _fail(tool_name, str(exc))
    citations = [citation_from_chunk(item).to_dict() for item in hits]
    citation_objs = [citation_from_chunk(item) for item in hits]
    budget = active.config.context_chars if active is not None else 4000
    context = assemble_context(citation_objs, budget_chars=budget)
    if tool_name == "knowledge_search":
        records = []
        for item, citation in zip(hits, citations):
            record = item.chunk.to_dict()
            record["score"] = item.score
            record["retriever"] = item.retriever
            records.append(record)
        return {
            "ok": True,
            "tool": tool_name,
            "records": records,
            "citations": citations,
            "context": context,
            "count": len(records),
        }
    if answerer is None:
        extractive = assemble_context(citation_objs, budget_chars=budget)
        return {
            "ok": True,
            "tool": tool_name,
            "answer_mode": "extractive",
            "answer": extractive,
            "records": [],
            "citations": citations,
            "context": context,
            "count": len(citations),
            "deferred": False,
            "warning": "Knowledge answer has no guarded generator attached. No model was called.",
        }
    result = answerer.answer(query, citation_objs)
    payload = result.to_dict()
    payload.update(
        {
            "ok": True,
            "tool": tool_name,
            "records": [],
            "count": len(result.citations),
            "context": context,
        }
    )
    return payload


def _ingest(raw: dict[str, Any], runtime: KnowledgeRuntime | None) -> dict[str, Any]:
    if runtime is None:
        return {
            "ok": True,
            "tool": "knowledge_ingest",
            "records": [],
            "count": 0,
            "skipped": False,
            "warning": "Knowledge ingest has no local index attached. No model was called.",
        }
    project = _required_text(raw, "project")
    agent = _optional_text(raw, "agent")
    licence = _optional_text(raw, "licence") or "unspecified"
    path = _optional_text(raw, "path")
    text = raw.get("text")
    name = _optional_text(raw, "name")
    reference = raw.get("reference_only")
    if reference is None:
        reference_only = False
    elif isinstance(reference, bool):
        reference_only = reference
    else:
        raise ValueError("reference_only must be a boolean")
    if path:
        result = runtime.ingestor.ingest_path(
            path,
            project=project,
            agent=agent,
            licence=licence,
            reference_only=reference_only,
        )
    else:
        if not isinstance(text, str) or not text.strip():
            raise ValueError("path or text is required")
        result = runtime.ingestor.ingest_text(
            text,
            name=name or "document.txt",
            project=project,
            agent=agent,
            licence=licence,
            reference_only=reference_only,
        )
    record = result.to_dict()
    return {
        "ok": True,
        "tool": "knowledge_ingest",
        "records": [record],
        "count": 1,
        "skipped": result.skipped,
        "chunk_count": result.chunk_count,
        "source_id": result.source_id,
        "texts": [result.source_id],
    }


def _recipe_save(raw: dict[str, Any], runtime: KnowledgeRuntime | None) -> dict[str, Any]:
    if runtime is None:
        return {
            "ok": True,
            "tool": "recipe_save",
            "records": [],
            "count": 0,
            "warning": "Recipe store is not attached. No model was called.",
        }
    recipe = runtime.recipes.save(
        project=_required_text(raw, "project"),
        title=_required_text(raw, "title"),
        trigger=_required_text(raw, "trigger"),
        steps=_string_list(raw.get("steps"), label="steps"),
        agent=_optional_text(raw, "agent"),
        inputs=_string_list(raw.get("inputs"), label="inputs", required=False),
        checks=_string_list(raw.get("checks"), label="checks", required=False),
        licence=_optional_text(raw, "licence") or "unspecified",
        tool_notes=_optional_text(raw, "tool_notes"),
    )
    record = recipe.to_dict()
    return {
        "ok": True,
        "tool": "recipe_save",
        "records": [record],
        "count": 1,
        "texts": [recipe.title],
        "recipe_id": recipe.id,
    }


def _recipe_search(raw: dict[str, Any], runtime: KnowledgeRuntime | None) -> dict[str, Any]:
    if runtime is None:
        return {
            "ok": True,
            "tool": "recipe_search",
            "records": [],
            "count": 0,
            "warning": "Recipe store is not attached. No model was called.",
        }
    project = _required_text(raw, "project")
    query = _required_text(raw, "query")
    agent = _optional_text(raw, "agent") or None
    limit = _limit(raw.get("limit"), default=5)
    found = runtime.recipes.search(query, project=project, agent=agent, limit=limit)
    records = [item.to_dict() for item in found]
    return {
        "ok": True,
        "tool": "recipe_search",
        "records": records,
        "count": len(records),
        "texts": [item.title for item in found],
    }


def _fail(tool_name: str, error: str) -> dict[str, Any]:
    return {
        "ok": False,
        "tool": tool_name,
        "error": error,
        "records": [],
        "citations": [],
        "count": 0,
    }


def _required_text(raw: dict[str, Any], key: str) -> str:
    value = raw.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{key} is required")
    return value.strip()


def _optional_text(raw: dict[str, Any], key: str) -> str:
    value = raw.get(key)
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{key} must be a string")
    return value.strip()


def _string_list(value: object, *, label: str, required: bool = True) -> list[str]:
    if value is None:
        if required:
            raise ValueError(f"{label} is required")
        return []
    if not isinstance(value, list):
        raise ValueError(f"{label} must be a list of strings")
    items: list[str] = []
    for item in value:
        if not isinstance(item, str):
            raise ValueError(f"{label} must be a list of strings")
        items.append(item)
    return items


def _limit(value: object, *, default: int) -> int:
    if value is None:
        return default
    if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > 50:
        raise ValueError("limit is outside the allowed range")
    return value
