"""Records returned by the shared memory store."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


class MemoryStoreError(ValueError):
    """A memory operation could not be completed."""


@dataclass(frozen=True)
class MemoryRecord:
    id: str
    project: str
    agent: str
    kind: str
    text: str
    tags: tuple[str, ...]
    metadata: dict[str, Any]
    source: str
    created_at: str
    updated_at: str
    forgotten_at: str | None = None
    compacted_at: str | None = None
    superseded_by: str | None = None

    @property
    def namespace(self) -> str:
        return f"{self.project}/{self.agent}"

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "project": self.project,
            "agent": self.agent,
            "namespace": self.namespace,
            "kind": self.kind,
            "text": self.text,
            "tags": list(self.tags),
            "metadata": dict(self.metadata),
            "source": self.source,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "forgotten": self.forgotten_at is not None,
            "compacted": self.compacted_at is not None,
            "superseded_by": self.superseded_by,
        }


@dataclass(frozen=True)
class CompactResult:
    summary_mode: str
    summary: MemoryRecord | None
    compacted_ids: tuple[str, ...]
    warning: str

    def to_dict(self) -> dict[str, Any]:
        records = [self.summary.to_dict()] if self.summary is not None else []
        return {
            "summary_mode": self.summary_mode,
            "records": records,
            "count": len(records),
            "compacted_ids": list(self.compacted_ids),
            "warning": self.warning,
        }
