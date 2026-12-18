"""Source manifest.

The manifest records where a file lives, its sha256, its licence, and
whether it is reference-only. It does not copy file bytes. Manuals stay
outside the repo.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from .models import KnowledgeError

MANIFEST_VERSION = 1


@dataclass(frozen=True)
class ManifestEntry:
    source_id: str
    path: str
    sha256: str
    licence: str
    reference_only: bool
    loader: str
    media_type: str
    byte_size: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_id": self.source_id,
            "path": self.path,
            "sha256": self.sha256,
            "licence": self.licence,
            "reference_only": self.reference_only,
            "loader": self.loader,
            "media_type": self.media_type,
            "byte_size": self.byte_size,
        }


def source_id_for(sha256: str, name: str) -> str:
    stem = "".join(character if character.isalnum() else "-" for character in name.lower()).strip("-")
    stem = stem[:40] or "source"
    return f"{sha256[:12]}-{stem}"


def build_manifest(entries: tuple[ManifestEntry, ...] | list[ManifestEntry]) -> dict[str, Any]:
    seen: set[str] = set()
    sources: list[dict[str, Any]] = []
    for entry in entries:
        _validate_entry(entry)
        if entry.source_id in seen:
            raise KnowledgeError("manifest source id is duplicated")
        seen.add(entry.source_id)
        sources.append(entry.to_dict())
    return {"manifest_version": MANIFEST_VERSION, "sources": sources}


def dumps_manifest(payload: dict[str, Any]) -> str:
    loaded = loads_manifest(json.dumps(payload))
    return json.dumps(build_manifest(loaded), ensure_ascii=True, indent=2, sort_keys=True)


def loads_manifest(text: str) -> tuple[ManifestEntry, ...]:
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise KnowledgeError("manifest is not JSON") from exc
    if not isinstance(payload, dict) or payload.get("manifest_version") != MANIFEST_VERSION:
        raise KnowledgeError("manifest version is not supported")
    raw_sources = payload.get("sources")
    if not isinstance(raw_sources, list):
        raise KnowledgeError("manifest sources must be a list")
    entries: list[ManifestEntry] = []
    for item in raw_sources:
        if not isinstance(item, dict):
            raise KnowledgeError("manifest source is not an object")
        try:
            entry = ManifestEntry(
                source_id=str(item["source_id"]),
                path=str(item["path"]),
                sha256=str(item["sha256"]),
                licence=str(item["licence"]),
                reference_only=item["reference_only"],
                loader=str(item["loader"]),
                media_type=str(item["media_type"]),
                byte_size=item["byte_size"],
            )
        except KeyError as exc:
            raise KnowledgeError("manifest source is missing a field") from exc
        _validate_entry(entry)
        entries.append(entry)
    return tuple(entries)


def _validate_entry(entry: ManifestEntry) -> None:
    if not entry.source_id or len(entry.source_id) > 80:
        raise KnowledgeError("manifest source id is invalid")
    if not entry.path or len(entry.path) > 4096:
        raise KnowledgeError("manifest path is invalid")
    if len(entry.sha256) != 64 or any(character not in "0123456789abcdef" for character in entry.sha256):
        raise KnowledgeError("manifest sha256 is invalid")
    if not isinstance(entry.reference_only, bool):
        raise KnowledgeError("manifest reference_only must be a boolean")
    if entry.loader not in {"docling", "unstructured"}:
        raise KnowledgeError("manifest loader is not supported")
    if not entry.licence or len(entry.licence) > 64:
        raise KnowledgeError("manifest licence is invalid")
    if not isinstance(entry.byte_size, int) or isinstance(entry.byte_size, bool) or entry.byte_size < 0:
        raise KnowledgeError("manifest byte size is invalid")
    if len(entry.media_type) > 128:
        raise KnowledgeError("manifest media type is invalid")
