"""Vector store backends. SQLite is the only backend that opens a file."""

from __future__ import annotations

from ..config import KnowledgeConfig
from ..models import KnowledgeConfigError
from .base import VectorStore
from .remote import PgVectorStore, QdrantVectorStore
from .sqlite import SqliteVecStore

__all__ = [
    "PgVectorStore",
    "QdrantVectorStore",
    "SqliteVecStore",
    "VectorStore",
    "open_vector_store",
]


def open_vector_store(config: KnowledgeConfig) -> VectorStore:
    """Open the backend named by config. Only sqlite touches the disk."""

    if config.vector_backend == "sqlite":
        return SqliteVecStore(config.knowledge_dir)
    if config.vector_backend == "qdrant":
        return QdrantVectorStore(config.qdrant_url)
    if config.vector_backend == "pgvector":
        return PgVectorStore(dsn_configured=bool(config.pgvector_dsn))
    raise KnowledgeConfigError("vector backend is not supported")
