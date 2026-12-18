"""Vector store contract.

SQLite is the default backend. Qdrant and pgvector implement the same
methods and stay unconnected until a later phase selects them.
"""

from __future__ import annotations

from typing import Protocol, Sequence

from ..models import Chunk, ScoredChunk


class VectorStore(Protocol):
    def upsert(self, chunks: Sequence[Chunk]) -> None:
        """Insert or replace chunks. Text is redacted by the SQLite backend."""

    def delete(self, ids: Sequence[str]) -> None:
        """Remove chunks by id. Unknown ids are ignored."""

    def search_bm25(
        self,
        query: str,
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        """Full-text search inside one project."""

    def search_vector(
        self,
        vector: Sequence[float],
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        """Nearest chunks inside one project. Higher scores are better."""

    def close(self) -> None:
        """Release the local connection, if this backend has one."""
