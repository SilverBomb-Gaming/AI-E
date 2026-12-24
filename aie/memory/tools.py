"""Tool surface for the shared memory store.

Schemas use the same function shape as ``plan_bounded_request`` in
``web/lib/aie/spine/tools.ts``. They are also published over the local MCP
server. The public web demo does not call these tools: a hosted page has no
local database, and the demo planner stays the only spine tool.
"""

from __future__ import annotations

from typing import Any

from .models import MemoryStoreError
from .names import bounded_int
from .store import MemoryStore
from .summarize import Summarizer

_PROJECT = {
    "type": "string",
    "description": "Project namespace segment. Letters, digits, dot, underscore, or hyphen.",
}
_AGENT = {
    "type": "string",
    "description": "Agent namespace segment. Omit on write to use 'shared'. Omit on search to read every agent in the project.",
}
_TEXT = {"type": "string", "description": "Note text stored on this machine."}
_QUERY = {"type": "string", "description": "Words to match against note text and tags."}
_LIMIT = {"type": "integer", "description": "Maximum records to return, from 1 to 50."}
_TAGS = {"type": "array", "items": {"type": "string"}, "description": "Short tags."}
_KIND = {"type": "string", "enum": ["note", "fact", "decision"], "description": "Record kind."}
_SOURCE = {"type": "string", "enum": ["user", "agent", "system"], "description": "Who wrote the note."}
_METADATA = {"type": "object", "description": "Small JSON object of scalars and lists of scalars."}
_RECORD_ID = {"type": "string", "description": "Memory id returned by memory_write."}
_KEEP = {"type": "integer", "description": "Newest notes and facts to leave verbatim. Decisions are never compacted."}
_MIN_BATCH = {"type": "integer", "description": "Minimum notes required before a summary is written."}
_INCLUDE_FORGOTTEN = {"type": "boolean", "description": "Include forgotten records. Default false."}


def _function_schema(name: str, description: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": required,
                "properties": properties,
            },
        },
    }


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
        "memory_write",
        "Store a local note for one AI-E project and agent. This does not call a model.",
        {
            "project": _PROJECT,
            "text": _TEXT,
            "agent": _AGENT,
            "kind": _KIND,
            "tags": _TAGS,
            "source": _SOURCE,
            "metadata": _METADATA,
        },
        ["project", "text"],
    ),
    (
        "memory_search",
        "Search active local notes in one project. Compacted and forgotten notes stay hidden unless requested.",
        {
            "project": _PROJECT,
            "agent": _AGENT,
            "query": _QUERY,
            "limit": _LIMIT,
            "include_forgotten": _INCLUDE_FORGOTTEN,
        },
        ["project"],
    ),
    (
        "memory_forget",
        "Hide a note from default search. Pass a record id or a query. This does not delete other projects.",
        {
            "project": _PROJECT,
            "agent": _AGENT,
            "record_id": _RECORD_ID,
            "query": _QUERY,
            "limit": _LIMIT,
        },
        ["project"],
    ),
    (
        "memory_compact",
        "Summarize older notes in one project and agent. Uses the configured local backend only when AIE_MEMORY_SUMMARY_MODEL is set, and that call runs under gpu_guard. Otherwise writes a deterministic extractive summary.",
        {
            "project": _PROJECT,
            "agent": _AGENT,
            "keep_recent": _KEEP,
            "min_batch": _MIN_BATCH,
        },
        ["project"],
    ),
)

MEMORY_TOOL_SCHEMAS: tuple[dict[str, Any], ...] = tuple(
    _function_schema(name, description, properties, required) for name, description, properties, required in _SPECS
)
MCP_TOOLS: tuple[dict[str, Any], ...] = tuple(
    _mcp_schema(name, description, properties, required) for name, description, properties, required in _SPECS
)

_ALLOWED: dict[str, frozenset[str]] = {
    name: frozenset(properties) for name, _description, properties, _required in _SPECS
}


def execute_memory_tool(
    name: str,
    arguments: dict[str, Any] | None,
    *,
    store: MemoryStore,
    summarizer: Summarizer | None = None,
) -> dict[str, Any]:
    """Run one memory tool and return a JSON-ready object.

    ``summarizer`` is chosen by the process, not by tool arguments, so a
    caller cannot point compaction at an arbitrary URL.
    """

    tool_name = str(name or "").strip()
    if tool_name not in _ALLOWED:
        return _fail(tool_name or "memory", "unknown tool")
    raw = arguments or {}
    if not isinstance(raw, dict):
        return _fail(tool_name, "arguments must be an object")
    unexpected = sorted(set(raw) - _ALLOWED[tool_name])
    if unexpected:
        return _fail(tool_name, f"unexpected argument: {unexpected[0]}")
    try:
        if tool_name == "memory_write":
            record = store.write(
                project=_required_text(raw, "project"),
                text=_required_text(raw, "text"),
                agent=_optional_text(raw, "agent") or "shared",
                kind=_optional_text(raw, "kind") or "note",
                tags=raw.get("tags"),
                source=_optional_text(raw, "source") or "agent",
                metadata=raw.get("metadata"),
            )
            return _ok(tool_name, records=[record.to_dict()])
        if tool_name == "memory_search":
            records = store.search(
                project=_required_text(raw, "project"),
                agent=_optional_text(raw, "agent") or None,
                query=_optional_text(raw, "query"),
                limit=bounded_int(raw.get("limit"), default=20, low=1, high=50, label="limit"),
                include_forgotten=_optional_bool(raw, "include_forgotten"),
            )
            return _ok(tool_name, records=[record.to_dict() for record in records])
        if tool_name == "memory_forget":
            forgotten = store.forget(
                project=_required_text(raw, "project"),
                agent=_optional_text(raw, "agent") or None,
                record_id=_optional_text(raw, "record_id") or None,
                query=_optional_text(raw, "query") or None,
                limit=bounded_int(raw.get("limit"), default=20, low=1, high=50, label="limit"),
            )
            return {
                "ok": True,
                "tool": tool_name,
                "records": [],
                "count": len(forgotten),
                "forgotten": forgotten,
                "forgotten_count": len(forgotten),
            }
        result = store.compact(
            project=_required_text(raw, "project"),
            agent=_optional_text(raw, "agent") or "shared",
            summarizer=summarizer,
            keep_recent=bounded_int(raw.get("keep_recent"), default=8, low=0, high=100, label="keep_recent"),
            min_batch=bounded_int(raw.get("min_batch"), default=3, low=1, high=100, label="min_batch"),
        )
        payload = result.to_dict()
        payload.update({"ok": True, "tool": tool_name, "summary_mode": result.summary_mode, "warning": result.warning})
        return payload
    except MemoryStoreError as exc:
        return _fail(tool_name, str(exc))


def _ok(tool_name: str, *, records: list[dict[str, Any]]) -> dict[str, Any]:
    return {"ok": True, "tool": tool_name, "records": records, "count": len(records)}


def _fail(tool_name: str, error: str) -> dict[str, Any]:
    return {"ok": False, "tool": tool_name, "error": error, "records": [], "count": 0}


def _required_text(raw: dict[str, Any], key: str) -> str:
    value = raw.get(key)
    if not isinstance(value, str) or not value.strip():
        raise MemoryStoreError(f"{key} is required")
    return value


def _optional_text(raw: dict[str, Any], key: str) -> str:
    value = raw.get(key)
    if value is None:
        return ""
    if not isinstance(value, str):
        raise MemoryStoreError(f"{key} must be a string")
    return value.strip()


def _optional_bool(raw: dict[str, Any], key: str) -> bool:
    value = raw.get(key, False)
    if not isinstance(value, bool):
        raise MemoryStoreError(f"{key} must be a boolean")
    return value
