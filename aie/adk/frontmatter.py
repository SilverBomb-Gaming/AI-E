"""Minimal YAML-like frontmatter reader.

The ADK does not depend on PyYAML. Frontmatter is a leading ``---`` block
of ``key: value`` lines. Nested ``metadata`` keys may be indented by two
spaces. Lists are comma-separated scalars.
"""

from __future__ import annotations

from typing import Any


def split_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    raw = text.replace("\r\n", "\n")
    if not raw.startswith("---\n"):
        return {}, raw
    end = raw.find("\n---", 4)
    if end < 0:
        return {}, raw
    block = raw[4:end]
    body = raw[end + 4 :]
    if body.startswith("\n"):
        body = body[1:]
    return parse_frontmatter_block(block), body


def parse_frontmatter_block(block: str) -> dict[str, Any]:
    data: dict[str, Any] = {}
    current_map: dict[str, Any] | None = None
    current_key = ""
    for line in block.split("\n"):
        if not line.strip() or line.strip().startswith("#"):
            continue
        if line.startswith("  ") and current_map is not None:
            key, value = _split_pair(line.strip())
            if key:
                current_map[key] = _coerce(value)
            continue
        key, value = _split_pair(line)
        if not key:
            continue
        if value == "" and key == "metadata":
            current_map = {}
            current_key = key
            data[key] = current_map
            continue
        current_map = None
        current_key = key
        data[key] = _coerce(value)
    if current_key == "metadata" and isinstance(data.get("metadata"), dict):
        data["metadata"] = dict(data["metadata"])
    return data


def _split_pair(line: str) -> tuple[str, str]:
    if ":" not in line:
        return "", ""
    key, value = line.split(":", 1)
    return key.strip(), value.strip()


def _coerce(value: str) -> Any:
    if value == "":
        return ""
    lowered = value.lower()
    if lowered in {"true", "yes", "on"}:
        return True
    if lowered in {"false", "no", "off"}:
        return False
    if (value.startswith('"') and value.endswith('"')) or (value.startswith("'") and value.endswith("'")):
        return value[1:-1]
    if value.startswith("[") and value.endswith("]"):
        inner = value[1:-1].strip()
        if not inner:
            return []
        return [_coerce(part.strip()) for part in inner.split(",")]
    if "," in value and not value.startswith("http"):
        parts = [part.strip() for part in value.split(",") if part.strip()]
        if len(parts) > 1:
            return parts
    return value
