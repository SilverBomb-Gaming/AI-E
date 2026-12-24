"""Shared limits and name checks for memory records."""

from __future__ import annotations

import math
import re
from typing import Any

from .models import MemoryStoreError

NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
SECRET_PATTERN = re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b|\b\d{6,}:[A-Za-z0-9_-]{20,}\b")

KINDS = frozenset({"note", "fact", "decision", "summary"})
WRITE_KINDS = frozenset({"note", "fact", "decision"})
SOURCES = frozenset({"user", "agent", "system", "compaction"})
WRITE_SOURCES = frozenset({"user", "agent", "system"})
COMPACTABLE_KINDS = frozenset({"note", "fact"})

MAX_TEXT_CHARS = 16_384
MAX_TAGS = 12
MAX_TAG_CHARS = 32
MAX_METADATA_KEYS = 32
MAX_METADATA_CHARS = 4_096
MAX_METADATA_STRING = 500
MAX_METADATA_LIST = 50
MAX_SEARCH_LIMIT = 50
DEFAULT_SEARCH_LIMIT = 20
MAX_SCAN = 500
DEFAULT_KEEP_RECENT = 8
DEFAULT_MIN_BATCH = 3
MAX_COMPACT_BATCH = 100
SUMMARY_TEXT_CHARS = 1_200
SENTENCE_CHARS = 180


def normalize_name(value: str, *, label: str) -> str:
    text = str(value or "").strip().lower()
    if ".." in text or not NAME_PATTERN.fullmatch(text):
        raise MemoryStoreError(
            f"{label} must be 1-64 characters and use letters, digits, dot, underscore, or hyphen"
        )
    return text


def redact_text(value: str) -> str:
    cleaned = value.replace("\x00", "")
    return SECRET_PATTERN.sub("[redacted]", cleaned)


def clean_tags(value: object) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, str) or not isinstance(value, (list, tuple)):
        raise MemoryStoreError("tags must be a list of strings")
    if len(value) > MAX_TAGS:
        raise MemoryStoreError(f"tags accepts at most {MAX_TAGS} entries")
    tags: list[str] = []
    for item in value:
        if not isinstance(item, str):
            raise MemoryStoreError("tags must be a list of strings")
        tag = normalize_name(item, label="tag")
        if len(tag) > MAX_TAG_CHARS:
            raise MemoryStoreError(f"tag must be at most {MAX_TAG_CHARS} characters")
        if tag not in tags:
            tags.append(tag)
    return tuple(tags)


def clean_metadata(value: object) -> dict[str, Any]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise MemoryStoreError("metadata must be an object")
    if len(value) > MAX_METADATA_KEYS:
        raise MemoryStoreError("metadata has too many keys")
    cleaned: dict[str, Any] = {}
    for raw_key, raw_item in value.items():
        if not isinstance(raw_key, str) or not raw_key.strip() or len(raw_key) > 64:
            raise MemoryStoreError("metadata key is invalid")
        cleaned[raw_key.strip()] = _clean_meta_value(raw_item)
    return cleaned


def _clean_meta_value(item: object) -> Any:
    if item is None or isinstance(item, bool):
        return item
    if isinstance(item, int):
        return item
    if isinstance(item, float):
        if not math.isfinite(item):
            raise MemoryStoreError("metadata number is invalid")
        return item
    if isinstance(item, str):
        if len(item) > MAX_METADATA_STRING:
            raise MemoryStoreError("metadata string is too long")
        return redact_text(item)
    if isinstance(item, list):
        if len(item) > MAX_METADATA_LIST:
            raise MemoryStoreError("metadata list is too long")
        return [_clean_meta_scalar(entry) for entry in item]
    raise MemoryStoreError("metadata values must be scalars or lists of scalars")


def _clean_meta_scalar(item: object) -> Any:
    if isinstance(item, list) or isinstance(item, dict):
        raise MemoryStoreError("metadata lists cannot contain objects")
    return _clean_meta_value(item)


def bounded_int(value: object, *, default: int, low: int, high: int, label: str) -> int:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise MemoryStoreError(f"{label} must be an integer")
    if value < low or value > high:
        raise MemoryStoreError(f"{label} must be from {low} to {high}")
    return value
