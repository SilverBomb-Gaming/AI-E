"""Knowledge tool schemas for the memory MCP server.

Arguments cannot set a URL, a model, or a guard command. With no retriever
the tools answer with an empty local result and do not call a model.
``memory_search`` is unchanged.
"""

from __future__ import annotations

from typing import Any

from aie.memory.models import MemoryStoreError

from .generate import GuardedGenerator
from .models import KnowledgeError, citation_from_chunk
from .retrieve import HybridRetriever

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
        "Search the local knowledge index for one project. Phase 1 returns no hits until an index is attached. This does not call a model.",
        {"project": _PROJECT, "agent": _AGENT, "query": _QUERY, "limit": _LIMIT},
        ["project", "query"],
    ),
    (
        "knowledge_answer",
        "Answer from retrieved chunks and return citations. A model runs only through gpu_guard. Exit 75 returns the cited passages.",
        {"project": _PROJECT, "agent": _AGENT, "query": _QUERY},
        ["project", "query"],
    ),
)

KNOWLEDGE_MCP_TOOLS: tuple[dict[str, Any], ...] = tuple(
    _mcp_schema(name, description, properties, required) for name, description, properties, required in _SPECS
)

_ALLOWED: dict[str, frozenset[str]] = {
    name: frozenset(properties) for name, _description, properties, _required in _SPECS
}


def execute_knowledge_tool(
    name: str,
    arguments: dict[str, Any] | None,
    *,
    retriever: HybridRetriever | None = None,
    generator: GuardedGenerator | None = None,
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
    try:
        project = _required_text(raw, "project")
        query = _required_text(raw, "query")
        agent = _optional_text(raw, "agent") or None
        limit = _limit(raw.get("limit"), default=5) if tool_name == "knowledge_search" else None
    except ValueError as exc:
        return _fail(tool_name, str(exc))
    if retriever is None:
        return {
            "ok": True,
            "tool": tool_name,
            "answer_mode": "extractive",
            "records": [],
            "citations": [],
            "count": 0,
            "deferred": False,
            "warning": "Knowledge retrieval is not built in this phase. No model was called.",
        }
    bounded = retriever.top_k if limit is None else limit
    try:
        hits = retriever.search(query, project=project, agent=agent)[:bounded]
    except (KnowledgeError, MemoryStoreError, ValueError) as exc:
        return _fail(tool_name, str(exc))
    citations = [citation_from_chunk(item).to_dict() for item in hits]
    if tool_name == "knowledge_search":
        records = []
        for item, citation in zip(hits, citations):
            record = item.chunk.to_dict()
            record["score"] = item.score
            record["retriever"] = item.retriever
            records.append(record)
        return {"ok": True, "tool": tool_name, "records": records, "citations": citations, "count": len(records)}
    if generator is None:
        return {
            "ok": True,
            "tool": tool_name,
            "answer_mode": "extractive",
            "answer": "",
            "records": [],
            "citations": citations,
            "count": len(citations),
            "deferred": False,
            "warning": "Knowledge answer has no guarded generator attached. No model was called.",
        }
    result = generator.answer(query, [citation_from_chunk(item) for item in hits])
    payload = result.to_dict()
    payload.update({"ok": True, "tool": tool_name, "records": [], "count": len(result.citations)})
    return payload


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


def _limit(value: object, *, default: int) -> int:
    if value is None:
        return default
    if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > 50:
        raise ValueError("limit is outside the allowed range")
    return value
