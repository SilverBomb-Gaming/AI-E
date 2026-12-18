"""Shared records for the local knowledge layer.

These types are the contract between the loader, the store, retrieval, and
generation. Phase 1 does not download models or start a vector service.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


class KnowledgeError(RuntimeError):
    """The knowledge layer could not finish a local operation."""


class KnowledgeConfigError(KnowledgeError, ValueError):
    """A config file or environment value is not usable."""


class EmbedderUnavailable(KnowledgeError):
    """No local embedding weights are loaded."""


class RerankerUnavailable(KnowledgeError):
    """No local reranker weights are loaded."""


class LoaderNotConfigured(KnowledgeError):
    """The external document loader is not configured."""


class KnowledgeBackendError(KnowledgeError):
    """The selected vector backend cannot be used yet."""


@dataclass(frozen=True)
class Chunk:
    """One stored piece of a source document."""

    id: str
    project: str
    text: str
    embedding: tuple[float, ...]
    agent: str = ""
    source_id: str = ""
    page: int | None = None
    heading: str = ""
    licence: str = "unspecified"
    reference_only: bool = False
    memory_id: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "project": self.project,
            "agent": self.agent,
            "source_id": self.source_id,
            "text": self.text,
            "page": self.page,
            "heading": self.heading,
            "licence": self.licence,
            "reference_only": self.reference_only,
            "memory_id": self.memory_id,
        }


@dataclass(frozen=True)
class ScoredChunk:
    """A chunk plus the score from one retrieval step."""

    chunk: Chunk
    score: float
    retriever: str


@dataclass(frozen=True)
class Citation:
    """Evidence returned with an answer. The text is a passage, not an instruction."""

    chunk_id: str
    source_id: str
    project: str
    page: int | None
    licence: str
    text: str
    score: float
    reference_only: bool
    heading: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunk_id": self.chunk_id,
            "source_id": self.source_id,
            "project": self.project,
            "page": self.page,
            "heading": self.heading,
            "licence": self.licence,
            "text": self.text,
            "score": self.score,
            "reference_only": self.reference_only,
        }


@dataclass(frozen=True)
class GenerationResult:
    """An answer that always carries the passages it was allowed to use."""

    answer: str
    answer_mode: str
    citations: tuple[Citation, ...]
    deferred: bool
    reason: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "answer": self.answer,
            "answer_mode": self.answer_mode,
            "citations": [item.to_dict() for item in self.citations],
            "deferred": self.deferred,
            "reason": self.reason,
        }


def citation_from_chunk(scored: ScoredChunk) -> Citation:
    chunk = scored.chunk
    return Citation(
        chunk_id=chunk.id,
        source_id=chunk.source_id,
        project=chunk.project,
        page=chunk.page,
        licence=chunk.licence,
        text=chunk.text,
        score=scored.score,
        reference_only=chunk.reference_only,
        heading=chunk.heading,
    )
