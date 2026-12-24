"""Local document ingestion.

Markdown, plain text, JSON, JSONL, and source files are read from disk or
from an inline body, chunked, hashed, and written to the SQLite index.
A second ingest of the same bytes is a no-op. Docling and Unstructured
stay in a separate interpreter and are not imported here.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable
from urllib.parse import urlparse

from aie.memory.names import normalize_name, redact_text

from .chunk import chunk_document, media_type_for, supported_suffix
from .embed import Embedder
from .manifest import source_id_for
from .models import Chunk, KnowledgeError
from .stores.sqlite import SqliteVecStore

_MAX_BYTES = 2_000_000
_INLINE_SCHEMES = frozenset({"http", "https", "ftp", "file"})


@dataclass(frozen=True)
class IngestResult:
    source_id: str
    path: str
    sha256: str
    project: str
    agent: str
    licence: str
    media_type: str
    chunk_count: int
    skipped: bool
    ingested_at: str

    def to_dict(self) -> dict[str, object]:
        return {
            "source_id": self.source_id,
            "path": self.path,
            "sha256": self.sha256,
            "project": self.project,
            "agent": self.agent,
            "licence": self.licence,
            "media_type": self.media_type,
            "chunk_count": self.chunk_count,
            "skipped": self.skipped,
            "ingested_at": self.ingested_at,
        }


class Ingestor:
    """Index one local document into a project namespace."""

    def __init__(
        self,
        store: SqliteVecStore,
        embedder: Embedder,
        *,
        chunk_size: int = 800,
        overlap: int = 120,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.store = store
        self.embedder = embedder
        self.chunk_size = chunk_size
        self.overlap = overlap
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    def ingest_path(
        self,
        path: str | Path,
        *,
        project: str,
        agent: str = "",
        licence: str = "unspecified",
        reference_only: bool = False,
    ) -> IngestResult:
        source = _local_file(path)
        data = source.read_bytes()
        if len(data) > _MAX_BYTES:
            raise KnowledgeError("document is too large to ingest")
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise KnowledgeError("document is not utf-8 text") from exc
        return self.ingest_text(
            text,
            name=source.name,
            path=str(source),
            project=project,
            agent=agent,
            licence=licence,
            reference_only=reference_only,
            digest=hashlib.sha256(data).hexdigest(),
        )

    def ingest_text(
        self,
        text: str,
        *,
        name: str,
        project: str,
        agent: str = "",
        licence: str = "unspecified",
        reference_only: bool = False,
        path: str = "",
        digest: str = "",
    ) -> IngestResult:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent") if agent else ""
        filename = Path(str(name or "document.txt")).name
        if not filename or filename in {".", ".."}:
            raise KnowledgeError("document name is invalid")
        if not supported_suffix(filename):
            raise KnowledgeError("document type is not supported")
        body = redact_text(str(text or ""))
        if not body.strip():
            raise KnowledgeError("document text is empty")
        sha256 = digest or hashlib.sha256(body.encode("utf-8")).hexdigest()
        stored_path = path or f"inline:{filename}"
        existing = self.store.get_source(project=project_name, path=stored_path)
        stamp = _stamp(self._clock())
        media = media_type_for(filename)
        licence_name = str(licence or "unspecified").strip() or "unspecified"
        if existing and existing.get("sha256") == sha256:
            return IngestResult(
                source_id=str(existing["source_id"]),
                path=stored_path,
                sha256=sha256,
                project=project_name,
                agent=str(existing.get("agent") or agent_name),
                licence=str(existing.get("licence") or licence_name),
                media_type=str(existing.get("media_type") or media),
                chunk_count=int(existing.get("chunk_count") or 0),
                skipped=True,
                ingested_at=str(existing.get("ingested_at") or stamp),
            )
        source_id = source_id_for(sha256, filename)
        if existing:
            stale = self.store.chunk_ids_for_source(project=project_name, source_id=str(existing["source_id"]))
            if stale:
                self.store.delete(stale)
        pieces = chunk_document(body, name=filename, chunk_size=self.chunk_size, overlap=self.overlap)
        if not pieces:
            raise KnowledgeError("document produced no chunks")
        vectors = self.embedder.embed_documents([piece.text for piece in pieces])
        if len(vectors) != len(pieces):
            raise KnowledgeError("embedder returned the wrong number of vectors")
        chunks = [
            Chunk(
                id=_chunk_id(source_id, piece.index, piece.text),
                project=project_name,
                agent=agent_name,
                source_id=source_id,
                text=piece.text,
                embedding=tuple(float(value) for value in vectors[index]),
                heading=piece.heading,
                page=piece.page,
                licence=licence_name,
                reference_only=reference_only,
            )
            for index, piece in enumerate(pieces)
        ]
        self.store.upsert(chunks)
        self.store.record_source(
            source_id=source_id,
            project=project_name,
            agent=agent_name,
            path=stored_path,
            sha256=sha256,
            licence=licence_name,
            ingested_at=stamp,
            chunk_count=len(chunks),
            media_type=media,
        )
        return IngestResult(
            source_id=source_id,
            path=stored_path,
            sha256=sha256,
            project=project_name,
            agent=agent_name,
            licence=licence_name,
            media_type=media,
            chunk_count=len(chunks),
            skipped=False,
            ingested_at=stamp,
        )


def _local_file(path: str | Path) -> Path:
    raw = str(path or "").strip()
    if not raw:
        raise KnowledgeError("document path is empty")
    parsed = urlparse(raw)
    if parsed.scheme.lower() in _INLINE_SCHEMES or "://" in raw:
        raise KnowledgeError("document path must be a local file")
    source = Path(raw).expanduser()
    if not source.is_file():
        raise KnowledgeError("document path is not a file")
    return source.resolve()


def _chunk_id(source_id: str, index: int, text: str) -> str:
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:8]
    stem = "".join(character if character.isalnum() or character in "._:-" else "-" for character in source_id)
    ident = f"{stem[:80]}-{index:04d}-{digest}"
    return ident[:128]


def _stamp(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
