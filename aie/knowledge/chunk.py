"""Deterministic, structure-aware chunking for local documents.

Markdown, plain text, JSON, JSONL, and source files are split on heading
or section boundaries first. A section that is still longer than the
configured size is windowed with overlap. The same bytes always produce
the same chunks. Nothing here opens a socket or loads a model.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from .models import KnowledgeError

DEFAULT_CHUNK_SIZE = 800
DEFAULT_CHUNK_OVERLAP = 120
MIN_CHUNK_SIZE = 64
MAX_CHUNK_SIZE = 8_000
MAX_CHUNK_OVERLAP = 2_000

_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
_SETEXT = re.compile(r"^(=+|-+)\s*$")
_CODE_BOUNDARY = re.compile(
    r"^(?:async\s+def |def |class |function |export (?:async )?function |export class |export default )"
)
_FENCE = re.compile(r"^```")

MEDIA_TYPES = {
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".txt": "text/plain",
    ".rst": "text/plain",
    ".json": "application/json",
    ".jsonl": "application/jsonl",
    ".py": "text/x-python",
    ".js": "text/javascript",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".jsx": "text/javascript",
    ".toml": "application/toml",
    ".yml": "text/yaml",
    ".yaml": "text/yaml",
    ".css": "text/css",
    ".html": "text/html",
    ".sh": "text/x-shellscript",
}


@dataclass(frozen=True)
class TextChunk:
    """One chunk of a source document, before it is stored."""

    text: str
    heading: str = ""
    index: int = 0
    page: int | None = None


@dataclass(frozen=True)
class Section:
    heading: str
    body: str


def media_type_for(name: str) -> str:
    suffix = Path(name).suffix.lower()
    return MEDIA_TYPES.get(suffix, "text/plain")


def supported_suffix(name: str) -> bool:
    return Path(name).suffix.lower() in MEDIA_TYPES or Path(name).suffix == ""


def chunk_document(
    text: str,
    *,
    name: str = "document.txt",
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> tuple[TextChunk, ...]:
    """Split one document into deterministic chunks."""

    size, window = _bounds(chunk_size, overlap)
    sections = split_sections(text, name=name)
    packed: list[TextChunk] = []
    for section in sections:
        packed.extend(_window_section(section, size=size, overlap=window, start=len(packed)))
    return tuple(packed)


def split_sections(text: str, *, name: str = "document.txt") -> tuple[Section, ...]:
    """Return heading-bounded sections for the document's format."""

    suffix = Path(name).suffix.lower()
    body = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    if suffix in {".md", ".markdown"}:
        return _markdown_sections(body)
    if suffix == ".json":
        return _json_sections(body)
    if suffix == ".jsonl":
        return _jsonl_sections(body)
    if suffix in {".py", ".js", ".ts", ".tsx", ".jsx", ".sh"}:
        return _code_sections(body)
    return _plain_sections(body)


def _bounds(chunk_size: int, overlap: int) -> tuple[int, int]:
    if not isinstance(chunk_size, int) or isinstance(chunk_size, bool):
        raise KnowledgeError("chunk size must be an integer")
    if not isinstance(overlap, int) or isinstance(overlap, bool):
        raise KnowledgeError("chunk overlap must be an integer")
    if chunk_size < MIN_CHUNK_SIZE or chunk_size > MAX_CHUNK_SIZE:
        raise KnowledgeError("chunk size is outside the allowed range")
    if overlap < 0 or overlap > MAX_CHUNK_OVERLAP or overlap >= chunk_size:
        raise KnowledgeError("chunk overlap is outside the allowed range")
    return chunk_size, overlap


def _markdown_sections(text: str) -> tuple[Section, ...]:
    lines = text.split("\n")
    sections: list[Section] = []
    heading = ""
    body: list[str] = []
    in_fence = False
    index = 0
    while index < len(lines):
        line = lines[index]
        if _FENCE.match(line.strip()):
            in_fence = not in_fence
            body.append(line)
            index += 1
            continue
        atx = None if in_fence else _HEADING.match(line)
        setext = None
        if not in_fence and index + 1 < len(lines) and line.strip() and _SETEXT.match(lines[index + 1]):
            setext = line.strip()
        if atx or setext:
            _flush(sections, heading, body)
            heading = (atx.group(2) if atx else setext or "")[:200]
            body = []
            index += 1 if atx else 2
            continue
        body.append(line)
        index += 1
    _flush(sections, heading, body)
    return tuple(sections) or (Section("", text.strip()),)


def _plain_sections(text: str) -> tuple[Section, ...]:
    blocks = [block.strip() for block in re.split(r"\n\s*\n", text) if block.strip()]
    if not blocks:
        stripped = text.strip()
        return (Section("", stripped),) if stripped else ()
    return tuple(Section("", block) for block in blocks)


def _code_sections(text: str) -> tuple[Section, ...]:
    lines = text.split("\n")
    sections: list[Section] = []
    heading = ""
    body: list[str] = []
    for line in lines:
        if _CODE_BOUNDARY.match(line) and body:
            _flush(sections, heading, body)
            heading = line.strip()[:200]
            body = [line]
            continue
        if _CODE_BOUNDARY.match(line) and not body:
            heading = line.strip()[:200]
        body.append(line)
    _flush(sections, heading, body)
    return tuple(sections) or _plain_sections(text)


def _json_sections(text: str) -> tuple[Section, ...]:
    stripped = text.strip()
    if not stripped:
        return ()
    try:
        payload = json.loads(stripped)
    except json.JSONDecodeError:
        return _plain_sections(text)
    return tuple(_sections_from_json(payload, heading=""))


def _jsonl_sections(text: str) -> tuple[Section, ...]:
    sections: list[Section] = []
    for number, line in enumerate(text.split("\n"), start=1):
        raw = line.strip()
        if not raw:
            continue
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            sections.append(Section(f"line {number}", raw))
            continue
        heading = _json_heading(payload, fallback=f"line {number}")
        sections.extend(_sections_from_json(payload, heading=heading))
    return tuple(sections)


def _sections_from_json(payload: object, *, heading: str) -> list[Section]:
    if isinstance(payload, list):
        sections: list[Section] = []
        for index, item in enumerate(payload, start=1):
            item_heading = _json_heading(item, fallback=f"{heading or 'item'} {index}")
            sections.extend(_sections_from_json(item, heading=item_heading))
        return sections
    if isinstance(payload, dict):
        nested_lists = [
            (str(key), value)
            for key, value in payload.items()
            if isinstance(value, list) and value and all(isinstance(entry, (dict, list, str)) for entry in value)
        ]
        if nested_lists and len(nested_lists) == 1 and len(payload) <= 3:
            key, value = nested_lists[0]
            return _sections_from_json(value, heading=heading or key)
        title = heading or _json_heading(payload, fallback="")
        return [Section(title[:200], _render_json(payload))]
    text = "" if payload is None else str(payload)
    return [Section(heading[:200], text)] if text.strip() else []


def _json_heading(payload: object, *, fallback: str) -> str:
    if isinstance(payload, dict):
        for key in ("title", "name", "scenario", "id", "question", "heading"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:200]
    return fallback[:200]


def _render_json(payload: object) -> str:
    if isinstance(payload, dict):
        lines: list[str] = []
        for key, value in payload.items():
            if isinstance(value, (dict, list)):
                rendered = json.dumps(value, ensure_ascii=True, sort_keys=True)
            else:
                rendered = "" if value is None else str(value)
            lines.append(f"{key}: {rendered}")
        return "\n".join(lines)
    if isinstance(payload, list):
        return json.dumps(payload, ensure_ascii=True, sort_keys=True)
    return "" if payload is None else str(payload)


def _flush(sections: list[Section], heading: str, body: list[str]) -> None:
    text = "\n".join(body).strip()
    if text:
        sections.append(Section(heading, text))


def _window_section(section: Section, *, size: int, overlap: int, start: int) -> list[TextChunk]:
    text = section.body.strip()
    if not text:
        return []
    if len(text) <= size:
        return [TextChunk(text=text, heading=section.heading, index=start)]
    chunks: list[TextChunk] = []
    step = max(1, size - overlap)
    offset = 0
    while offset < len(text):
        piece = text[offset : offset + size].strip()
        if piece:
            chunks.append(TextChunk(text=piece, heading=section.heading, index=start + len(chunks)))
        if offset + size >= len(text):
            break
        offset += step
    return chunks
