"""Placeholders for scale-up backends.

Both classes match ``VectorStore`` and refuse every call. They do not open
a socket and they do not import a client library. pgvector's DSN is not
kept on the object, so a log of the instance cannot print it.
"""

from __future__ import annotations

from typing import Sequence

from ..models import Chunk, KnowledgeBackendError, ScoredChunk


class QdrantVectorStore:
    """Apache-2.0 Qdrant, reached later over HTTP on the local machine."""

    def __init__(self, url: str) -> None:
        self.url = url

    def upsert(self, chunks: Sequence[Chunk]) -> None:
        self._refuse()

    def delete(self, ids: Sequence[str]) -> None:
        self._refuse()

    def search_bm25(
        self,
        query: str,
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        self._refuse()

    def search_vector(
        self,
        vector: Sequence[float],
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        self._refuse()

    def close(self) -> None:
        return None

    def _refuse(self) -> None:
        raise KnowledgeBackendError("qdrant is reserved for a later phase and is not contacted")


class PgVectorStore:
    """Postgres with pgvector. The client library is not imported."""

    def __init__(self, *, dsn_configured: bool) -> None:
        self.dsn_configured = dsn_configured

    def __repr__(self) -> str:
        return f"PgVectorStore(dsn_configured={self.dsn_configured!r})"

    def upsert(self, chunks: Sequence[Chunk]) -> None:
        self._refuse()

    def delete(self, ids: Sequence[str]) -> None:
        self._refuse()

    def search_bm25(
        self,
        query: str,
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        self._refuse()

    def search_vector(
        self,
        vector: Sequence[float],
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> Sequence[ScoredChunk]:
        self._refuse()

    def close(self) -> None:
        return None

    def _refuse(self) -> None:
        raise KnowledgeBackendError("pgvector is reserved for a later phase and is not contacted")
