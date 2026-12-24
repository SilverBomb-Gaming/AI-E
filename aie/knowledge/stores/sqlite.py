"""Embedded SQLite store: FTS5 for BM25, sqlite-vec when the extension loads.

Vectors are always stored as JSON so search still works when ``sqlite-vec``
is not installed. A loaded extension also fills a ``vec0`` table and is
preferred when it can fill the requested page. Results never leave the
requested project.
"""

from __future__ import annotations

import json
import math
import re
import sqlite3
import threading
from pathlib import Path
from typing import Sequence

from aie.memory.names import MAX_TEXT_CHARS, normalize_name, redact_text

from ..models import Chunk, KnowledgeError, ScoredChunk

_CHUNK_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_TOKEN = re.compile(r"[0-9A-Za-z_]+")
_MAX_EMBEDDING = 8192
_MAX_SCAN = 5000

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY,
    project TEXT NOT NULL,
    agent TEXT NOT NULL,
    source_id TEXT NOT NULL,
    text TEXT NOT NULL,
    heading TEXT NOT NULL,
    page INTEGER,
    licence TEXT NOT NULL,
    reference_only INTEGER NOT NULL,
    memory_id TEXT NOT NULL,
    embedding_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_project ON chunks(project, agent);
CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(project, source_id);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
    chunk_id UNINDEXED,
    text,
    tokenize = 'unicode61'
);
CREATE TABLE IF NOT EXISTS sources (
    source_id TEXT NOT NULL,
    project TEXT NOT NULL,
    agent TEXT NOT NULL,
    path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    licence TEXT NOT NULL,
    ingested_at TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    PRIMARY KEY (project, path)
);
"""


class SqliteVecStore:
    """Default ``VectorStore``. One ``knowledge.sqlite3`` file per directory."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        if not self.root.is_dir():
            raise KnowledgeError(f"knowledge directory is not writable: {self.root}")
        self.path = (self.root / "knowledge.sqlite3").resolve()
        if self.path.parent != self.root:
            raise KnowledgeError("database path escaped the knowledge directory")
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._conn.executescript(SCHEMA)
        self._conn.execute(
            "INSERT INTO meta(key, value) VALUES('schema_version', '2') ON CONFLICT(key) DO UPDATE SET value = '2'"
        )
        self._vec_ready = _try_load_sqlite_vec(self._conn)
        self._vec_dimension: int | None = None
        self._conn.commit()

    @property
    def vec_extension_loaded(self) -> bool:
        return self._vec_ready

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def upsert(self, chunks: Sequence[Chunk]) -> None:
        with self._lock:
            try:
                self._upsert_locked(chunks)
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise

    def _upsert_locked(self, chunks: Sequence[Chunk]) -> None:
        for chunk in chunks:
            stored = _prepare_chunk(chunk)
            self._conn.execute("DELETE FROM chunks_fts WHERE chunk_id = ?", (stored.id,))
            self._delete_vec(stored.id)
            self._conn.execute(
                """
                INSERT INTO chunks(
                    id, project, agent, source_id, text, heading, page, licence,
                    reference_only, memory_id, embedding_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    project = excluded.project,
                    agent = excluded.agent,
                    source_id = excluded.source_id,
                    text = excluded.text,
                    heading = excluded.heading,
                    page = excluded.page,
                    licence = excluded.licence,
                    reference_only = excluded.reference_only,
                    memory_id = excluded.memory_id,
                    embedding_json = excluded.embedding_json
                """,
                (
                    stored.id,
                    stored.project,
                    stored.agent,
                    stored.source_id,
                    stored.text,
                    stored.heading,
                    stored.page,
                    stored.licence,
                    1 if stored.reference_only else 0,
                    stored.memory_id,
                    json.dumps(list(stored.embedding)),
                ),
            )
            self._conn.execute(
                "INSERT INTO chunks_fts(chunk_id, text) VALUES (?, ?)",
                (stored.id, stored.text),
            )
            self._insert_vec(stored)

    def delete(self, ids: Sequence[str]) -> None:
        with self._lock:
            for chunk_id in ids:
                if not isinstance(chunk_id, str) or not _CHUNK_ID.fullmatch(chunk_id):
                    continue
                self._conn.execute("DELETE FROM chunks WHERE id = ?", (chunk_id,))
                self._conn.execute("DELETE FROM chunks_fts WHERE chunk_id = ?", (chunk_id,))
                self._delete_vec(chunk_id)
            self._conn.commit()

    def search_bm25(
        self,
        query: str,
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> list[ScoredChunk]:
        project_name = normalize_name(project, label="project")
        agent_name = _optional_agent(agent)
        match = _match_query(query)
        bounded = _limit(limit)
        if not match:
            return []
        sql = """
            SELECT chunks_fts.chunk_id AS chunk_id, bm25(chunks_fts) AS rank
            FROM chunks_fts
            JOIN chunks ON chunks.id = chunks_fts.chunk_id
            WHERE chunks_fts MATCH ? AND chunks.project = ?
        """
        params: list[object] = [match, project_name]
        if agent_name is not None:
            sql += " AND chunks.agent = ?"
            params.append(agent_name)
        sql += " ORDER BY rank ASC LIMIT ?"
        params.append(bounded)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
            return [self._scored(str(row["chunk_id"]), -float(row["rank"]), "bm25") for row in rows]

    def search_vector(
        self,
        vector: Sequence[float],
        *,
        project: str,
        agent: str | None = None,
        limit: int = 20,
    ) -> list[ScoredChunk]:
        project_name = normalize_name(project, label="project")
        agent_name = _optional_agent(agent)
        query = _normalize(vector)
        bounded = _limit(limit)
        with self._lock:
            cosine_hits = self._cosine_search(query, project_name, agent_name, bounded)
            if not self._vec_ready:
                return cosine_hits
            try:
                vec_hits = self._vec_search(query, project_name, agent_name, bounded)
            except sqlite3.Error:
                self._vec_ready = False
                return cosine_hits
            if len(vec_hits) >= bounded or len(vec_hits) >= len(cosine_hits):
                return vec_hits[:bounded]
            return cosine_hits

    def _cosine_search(
        self,
        query: tuple[float, ...],
        project: str,
        agent: str | None,
        limit: int,
    ) -> list[ScoredChunk]:
        sql = "SELECT id, embedding_json FROM chunks WHERE project = ?"
        params: list[object] = [project]
        if agent is not None:
            sql += " AND agent = ?"
            params.append(agent)
        sql += " LIMIT ?"
        params.append(_MAX_SCAN)
        ranked: list[ScoredChunk] = []
        for row in self._conn.execute(sql, params):
            try:
                stored = tuple(float(item) for item in json.loads(row["embedding_json"]))
            except (TypeError, ValueError, json.JSONDecodeError):
                continue
            if len(stored) != len(query):
                continue
            score = _dot(query, stored)
            ranked.append(self._scored(str(row["id"]), score, "vector"))
        ranked.sort(key=lambda item: item.score, reverse=True)
        return ranked[:limit]

    def _vec_search(
        self,
        query: tuple[float, ...],
        project: str,
        agent: str | None,
        limit: int,
    ) -> list[ScoredChunk]:
        if self._vec_dimension is None or self._vec_dimension != len(query):
            return []
        k = min(_MAX_SCAN, max(limit, limit * 20))
        rows = self._conn.execute(
            """
            SELECT chunk_id, distance
            FROM vec_chunks
            WHERE embedding MATCH ? AND k = ?
            """,
            (json.dumps(list(query)), k),
        ).fetchall()
        hits: list[ScoredChunk] = []
        for row in rows:
            chunk = self._load(str(row["chunk_id"]))
            if chunk is None or chunk.project != project:
                continue
            if agent is not None and chunk.agent != agent:
                continue
            distance = float(row["distance"])
            hits.append(ScoredChunk(chunk, 1.0 / (1.0 + distance), "vector"))
            if len(hits) >= limit:
                break
        return hits

    def _insert_vec(self, chunk: Chunk) -> None:
        if not self._vec_ready:
            return
        dimension = len(chunk.embedding)
        if not isinstance(dimension, int) or dimension < 1 or dimension > _MAX_EMBEDDING:
            self._vec_ready = False
            return
        try:
            if self._vec_dimension is None:
                self._conn.execute(
                    f"""
                    CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
                        embedding float[{dimension}],
                        +chunk_id TEXT,
                        +project TEXT
                    )
                    """
                )
                self._vec_dimension = dimension
            if dimension != self._vec_dimension:
                raise KnowledgeError("embedding dimension does not match the sqlite-vec table")
            self._conn.execute(
                "INSERT INTO vec_chunks(embedding, chunk_id, project) VALUES (?, ?, ?)",
                (json.dumps(list(chunk.embedding)), chunk.id, chunk.project),
            )
        except sqlite3.Error:
            self._vec_ready = False

    def _delete_vec(self, chunk_id: str) -> None:
        if not self._vec_ready or self._vec_dimension is None:
            return
        self._conn.execute("DELETE FROM vec_chunks WHERE chunk_id = ?", (chunk_id,))

    def _scored(self, chunk_id: str, score: float, retriever: str) -> ScoredChunk:
        chunk = self._load(chunk_id)
        if chunk is None:
            raise KnowledgeError(f"chunk {chunk_id} disappeared during search")
        return ScoredChunk(chunk, score, retriever)

    def _load(self, chunk_id: str) -> Chunk | None:
        row = self._conn.execute("SELECT * FROM chunks WHERE id = ?", (chunk_id,)).fetchone()
        if row is None:
            return None
        try:
            embedding = tuple(float(item) for item in json.loads(row["embedding_json"]))
        except (TypeError, ValueError, json.JSONDecodeError):
            embedding = ()
        page = row["page"]
        return Chunk(
            id=str(row["id"]),
            project=str(row["project"]),
            agent=str(row["agent"]),
            source_id=str(row["source_id"]),
            text=str(row["text"]),
            embedding=embedding,
            heading=str(row["heading"]),
            page=None if page is None else int(page),
            licence=str(row["licence"]),
            reference_only=bool(row["reference_only"]),
            memory_id=str(row["memory_id"]),
        )

    def get_source(self, *, project: str, path: str) -> dict[str, object] | None:
        project_name = normalize_name(project, label="project")
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM sources WHERE project = ? AND path = ?",
                (project_name, path),
            ).fetchone()
        if row is None:
            return None
        return {
            "source_id": str(row["source_id"]),
            "project": str(row["project"]),
            "agent": str(row["agent"]),
            "path": str(row["path"]),
            "sha256": str(row["sha256"]),
            "licence": str(row["licence"]),
            "ingested_at": str(row["ingested_at"]),
            "chunk_count": int(row["chunk_count"]),
            "media_type": str(row["media_type"]),
        }

    def record_source(
        self,
        *,
        source_id: str,
        project: str,
        agent: str,
        path: str,
        sha256: str,
        licence: str,
        ingested_at: str,
        chunk_count: int,
        media_type: str,
    ) -> None:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent") if agent else ""
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO sources(
                    source_id, project, agent, path, sha256, licence,
                    ingested_at, chunk_count, media_type
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(project, path) DO UPDATE SET
                    source_id = excluded.source_id,
                    agent = excluded.agent,
                    sha256 = excluded.sha256,
                    licence = excluded.licence,
                    ingested_at = excluded.ingested_at,
                    chunk_count = excluded.chunk_count,
                    media_type = excluded.media_type
                """,
                (
                    source_id,
                    project_name,
                    agent_name,
                    path,
                    sha256,
                    licence,
                    ingested_at,
                    chunk_count,
                    media_type,
                ),
            )
            self._conn.commit()

    def chunk_ids_for_source(self, *, project: str, source_id: str) -> list[str]:
        project_name = normalize_name(project, label="project")
        with self._lock:
            rows = self._conn.execute(
                "SELECT id FROM chunks WHERE project = ? AND source_id = ? ORDER BY id",
                (project_name, source_id),
            ).fetchall()
        return [str(row["id"]) for row in rows]


def _prepare_chunk(chunk: Chunk) -> Chunk:
    if not isinstance(chunk.id, str) or not _CHUNK_ID.fullmatch(chunk.id):
        raise KnowledgeError("chunk id is invalid")
    project = normalize_name(chunk.project, label="project")
    agent = normalize_name(chunk.agent, label="agent") if chunk.agent else ""
    text = redact_text(str(chunk.text or ""))
    if not text.strip():
        raise KnowledgeError("chunk text is empty")
    if len(text) > MAX_TEXT_CHARS:
        raise KnowledgeError("chunk text is too long")
    licence = str(chunk.licence or "unspecified").strip() or "unspecified"
    if len(licence) > 64:
        raise KnowledgeError("licence is too long")
    page = chunk.page
    if page is not None and (not isinstance(page, int) or isinstance(page, bool) or page < 0):
        raise KnowledgeError("page must be a non-negative integer or empty")
    heading = str(chunk.heading or "")[:200]
    source_id = str(chunk.source_id or "")[:128]
    memory_id = str(chunk.memory_id or "")[:128]
    return Chunk(
        id=chunk.id,
        project=project,
        agent=agent,
        source_id=source_id,
        text=text,
        embedding=_normalize(chunk.embedding),
        heading=heading,
        page=page,
        licence=licence,
        reference_only=bool(chunk.reference_only),
        memory_id=memory_id,
    )


def _normalize(vector: Sequence[float]) -> tuple[float, ...]:
    if isinstance(vector, (str, bytes)) or not isinstance(vector, Sequence):
        raise KnowledgeError("embedding must be a sequence of numbers")
    try:
        values = tuple(float(item) for item in vector)
    except (TypeError, ValueError) as exc:
        raise KnowledgeError("embedding must be a sequence of numbers") from exc
    if not values or len(values) > _MAX_EMBEDDING:
        raise KnowledgeError("embedding length is outside the allowed range")
    if any(math.isnan(item) or math.isinf(item) for item in values):
        raise KnowledgeError("embedding has a non-finite value")
    norm = math.sqrt(sum(item * item for item in values))
    if norm == 0:
        return values
    return tuple(item / norm for item in values)


def _dot(left: Sequence[float], right: Sequence[float]) -> float:
    return sum(a * b for a, b in zip(left, right))


def _match_query(text: str) -> str:
    tokens = _TOKEN.findall(str(text or "").lower())
    if not tokens:
        return ""
    return " OR ".join(f'"{token}"' for token in tokens[:32])


def _optional_agent(agent: str | None) -> str | None:
    if agent is None or agent == "":
        return None
    return normalize_name(agent, label="agent")


def _limit(limit: int) -> int:
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 100:
        raise KnowledgeError("limit is outside the allowed range")
    return limit


def _try_load_sqlite_vec(conn: sqlite3.Connection) -> bool:
    try:
        import sqlite_vec
    except ImportError:
        return False
    try:
        conn.enable_load_extension(True)
        sqlite_vec.load(conn)
        conn.enable_load_extension(False)
    except (AttributeError, sqlite3.Error, OSError):
        return False
    return True
