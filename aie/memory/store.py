"""SQLite memory store keyed by project and agent."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .models import CompactResult, MemoryRecord, MemoryStoreError
from .names import (
    COMPACTABLE_KINDS,
    DEFAULT_SEARCH_LIMIT,
    KINDS,
    MAX_SCAN,
    MAX_SEARCH_LIMIT,
    MAX_TEXT_CHARS,
    SOURCES,
    WRITE_KINDS,
    WRITE_SOURCES,
    clean_metadata,
    clean_tags,
    normalize_name,
    redact_text,
)
from .paths import resolve_memory_dir

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    project TEXT NOT NULL,
    agent TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    metadata_json TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    forgotten_at TEXT,
    compacted_at TEXT,
    superseded_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_memories_scope
    ON memories(project, agent, forgotten_at, compacted_at, created_at);
"""


def open_store(root: str | Path | None = None, **kwargs: Any) -> "MemoryStore":
    """Open the store at ``root`` or at the configured memory directory."""

    location = resolve_memory_dir() if root is None else root
    return MemoryStore(location, **kwargs)


class MemoryStore:
    """File-backed notes for one machine.

    Search hides forgotten and compacted rows unless a caller asks for them.
    Compaction is the only writer of ``kind=summary`` rows.
    """

    def __init__(
        self,
        root: str | Path,
        *,
        clock: Callable[[], datetime] | None = None,
        id_factory: Callable[[], str] | None = None,
    ) -> None:
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        if not self.root.is_dir():
            raise MemoryStoreError(f"memory directory is not writable: {self.root}")
        self.path = (self.root / "memory.sqlite3").resolve()
        if self.path.parent != self.root:
            raise MemoryStoreError("database path escaped the memory directory")
        self._clock = clock or _utc_now
        self._id_factory = id_factory or _default_id
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._conn.executescript(SCHEMA)
        self._conn.execute(
            "INSERT INTO meta(key, value) VALUES('schema_version', '1') "
            "ON CONFLICT(key) DO NOTHING"
        )
        self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def __enter__(self) -> "MemoryStore":
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def write(
        self,
        *,
        project: str,
        text: str,
        agent: str = "shared",
        kind: str = "note",
        tags: object = None,
        source: str = "agent",
        metadata: object = None,
    ) -> MemoryRecord:
        with self._lock:
            return self._write_unlocked(
                project=project,
                text=text,
                agent=agent,
                kind=kind,
                tags=tags,
                source=source,
                metadata=metadata,
            )

    def _write_unlocked(
        self,
        *,
        project: str,
        text: str,
        agent: str = "shared",
        kind: str = "note",
        tags: object = None,
        source: str = "agent",
        metadata: object = None,
    ) -> MemoryRecord:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent")
        kind_name = str(kind or "note").strip().lower()
        source_name = str(source or "agent").strip().lower()
        if kind_name not in WRITE_KINDS:
            raise MemoryStoreError("kind must be note, fact, or decision")
        if source_name not in WRITE_SOURCES:
            raise MemoryStoreError("source must be user, agent, or system")
        body = redact_text(str(text or "")).strip()
        if not body:
            raise MemoryStoreError("text is required")
        if len(body) > MAX_TEXT_CHARS:
            raise MemoryStoreError(f"text must be at most {MAX_TEXT_CHARS} characters")
        return self._insert(
            project=project_name,
            agent=agent_name,
            kind=kind_name,
            text=body,
            tags=clean_tags(tags),
            metadata=clean_metadata(metadata),
            source=source_name,
        )

    def get(self, record_id: str) -> MemoryRecord | None:
        with self._lock:
            return self._get_unlocked(record_id)

    def _get_unlocked(self, record_id: str) -> MemoryRecord | None:
        token = str(record_id or "").strip()
        if not token:
            return None
        row = self._conn.execute("SELECT * FROM memories WHERE id = ?", (token,)).fetchone()
        if row is None:
            return None
        return _record_from_row(row)

    def search(
        self,
        *,
        project: str,
        agent: str | None = None,
        query: str = "",
        limit: int = DEFAULT_SEARCH_LIMIT,
        include_forgotten: bool = False,
        include_compacted: bool = False,
    ) -> list[MemoryRecord]:
        with self._lock:
            return self._search_unlocked(
                project=project,
                agent=agent,
                query=query,
                limit=limit,
                include_forgotten=include_forgotten,
                include_compacted=include_compacted,
            )

    def _search_unlocked(
        self,
        *,
        project: str,
        agent: str | None = None,
        query: str = "",
        limit: int = DEFAULT_SEARCH_LIMIT,
        include_forgotten: bool = False,
        include_compacted: bool = False,
    ) -> list[MemoryRecord]:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent") if agent else None
        if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1 or limit > MAX_SEARCH_LIMIT:
            raise MemoryStoreError(f"limit must be from 1 to {MAX_SEARCH_LIMIT}")
        rows = self._conn.execute(
            """
            SELECT * FROM memories
            WHERE project = ?
              AND (? = '' OR agent = ?)
              AND (? = 1 OR forgotten_at IS NULL)
              AND (? = 1 OR compacted_at IS NULL)
            ORDER BY created_at DESC, id DESC
            LIMIT ?
            """,
            (
                project_name,
                "" if agent_name is None else agent_name,
                "" if agent_name is None else agent_name,
                1 if include_forgotten else 0,
                1 if include_compacted else 0,
                MAX_SCAN,
            ),
        ).fetchall()
        records = [_record_from_row(row) for row in rows]
        phrase = " ".join(str(query or "").lower().split())
        if not phrase:
            return records[:limit]
        tokens = [token for token in _tokens(phrase) if len(token) >= 2]
        ranked: list[tuple[int, str, str, MemoryRecord]] = []
        for record in records:
            score = _score(record, phrase=phrase, tokens=tokens)
            if score > 0:
                ranked.append((score, record.created_at, record.id, record))
        ranked.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
        return [item[3] for item in ranked[:limit]]

    def forget(
        self,
        *,
        project: str,
        agent: str | None = None,
        record_id: str | None = None,
        query: str | None = None,
        limit: int = DEFAULT_SEARCH_LIMIT,
    ) -> list[str]:
        with self._lock:
            project_name = normalize_name(project, label="project")
            agent_name = normalize_name(agent, label="agent") if agent else None
            if record_id:
                record = self._get_unlocked(record_id)
                if (
                    record is None
                    or record.project != project_name
                    or record.forgotten_at is not None
                    or (agent_name is not None and record.agent != agent_name)
                ):
                    raise MemoryStoreError("record not found in this namespace")
                self._forget_ids([record.id])
                return [record.id]
            phrase = str(query or "").strip()
            if not phrase:
                raise MemoryStoreError("forget needs a record id or a search query")
            matches = self._search_unlocked(project=project_name, agent=agent_name, query=phrase, limit=limit)
            ids = [record.id for record in matches]
            self._forget_ids(ids)
            return ids

    def compactable_records(self, *, project: str, agent: str) -> list[MemoryRecord]:
        with self._lock:
            return self._compactable_unlocked(project=project, agent=agent)

    def _compactable_unlocked(self, *, project: str, agent: str) -> list[MemoryRecord]:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent")
        rows = self._conn.execute(
            """
            SELECT * FROM memories
            WHERE project = ? AND agent = ?
              AND forgotten_at IS NULL
              AND compacted_at IS NULL
              AND kind IN ('note', 'fact')
            ORDER BY created_at ASC, id ASC
            """,
            (project_name, agent_name),
        ).fetchall()
        return [record for record in (_record_from_row(row) for row in rows) if record.kind in COMPACTABLE_KINDS]

    def insert_summary(
        self,
        *,
        project: str,
        agent: str,
        text: str,
        source_ids: list[str],
        summary_mode: str,
    ) -> MemoryRecord:
        with self._lock:
            return self._insert_summary_unlocked(
                project=project,
                agent=agent,
                text=text,
                source_ids=source_ids,
                summary_mode=summary_mode,
            )

    def _insert_summary_unlocked(
        self,
        *,
        project: str,
        agent: str,
        text: str,
        source_ids: list[str],
        summary_mode: str,
    ) -> MemoryRecord:
        body = redact_text(text).strip()
        if not body:
            raise MemoryStoreError("summary text is empty")
        if len(body) > MAX_TEXT_CHARS:
            body = body[: MAX_TEXT_CHARS - 3].rstrip() + "..."
        return self._insert(
            project=normalize_name(project, label="project"),
            agent=normalize_name(agent, label="agent"),
            kind="summary",
            text=body,
            tags=("summary",),
            metadata={"source_ids": list(source_ids), "summary_mode": summary_mode},
            source="compaction",
        )

    def mark_compacted(self, *, ids: list[str], summary_id: str) -> None:
        with self._lock:
            self._mark_compacted_unlocked(ids=ids, summary_id=summary_id)

    def _mark_compacted_unlocked(self, *, ids: list[str], summary_id: str) -> None:
        if not ids:
            return
        stamp = self._timestamp()
        self._conn.executemany(
            """
            UPDATE memories
            SET compacted_at = ?, superseded_by = ?, updated_at = ?
            WHERE id = ? AND forgotten_at IS NULL AND compacted_at IS NULL
            """,
            [(stamp, summary_id, stamp, record_id) for record_id in ids],
        )
        self._conn.commit()

    def compact(
        self,
        *,
        project: str,
        agent: str = "shared",
        summarizer: object | None = None,
        keep_recent: int = 8,
        min_batch: int = 3,
    ) -> CompactResult:
        from .compact import compact_namespace

        return compact_namespace(
            self,
            project=project,
            agent=agent,
            summarizer=summarizer,  # type: ignore[arg-type]
            keep_recent=keep_recent,
            min_batch=min_batch,
        )

    def _insert(
        self,
        *,
        project: str,
        agent: str,
        kind: str,
        text: str,
        tags: tuple[str, ...],
        metadata: dict[str, Any],
        source: str,
    ) -> MemoryRecord:
        if kind not in KINDS:
            raise MemoryStoreError("kind is not supported")
        if source not in SOURCES:
            raise MemoryStoreError("source is not supported")
        stamp = self._timestamp()
        record = MemoryRecord(
            id=self._next_id(),
            project=project,
            agent=agent,
            kind=kind,
            text=text,
            tags=tags,
            metadata=metadata,
            source=source,
            created_at=stamp,
            updated_at=stamp,
        )
        try:
            self._conn.execute(
                """
                INSERT INTO memories (
                    id, project, agent, kind, text, tags_json, metadata_json, source,
                    created_at, updated_at, forgotten_at, compacted_at, superseded_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
                """,
                (
                    record.id,
                    record.project,
                    record.agent,
                    record.kind,
                    record.text,
                    json.dumps(list(record.tags), ensure_ascii=True),
                    json.dumps(record.metadata, ensure_ascii=True, sort_keys=True),
                    record.source,
                    record.created_at,
                    record.updated_at,
                ),
            )
            self._conn.commit()
        except sqlite3.IntegrityError as exc:
            raise MemoryStoreError("could not store that memory") from exc
        return record

    def _forget_ids(self, ids: list[str]) -> None:
        if not ids:
            return
        stamp = self._timestamp()
        self._conn.executemany(
            """
            UPDATE memories
            SET forgotten_at = ?, updated_at = ?
            WHERE id = ? AND forgotten_at IS NULL
            """,
            [(stamp, stamp, record_id) for record_id in ids],
        )
        self._conn.commit()

    def _timestamp(self) -> str:
        current = self._clock()
        if current.tzinfo is None:
            current = current.replace(tzinfo=timezone.utc)
        return current.astimezone(timezone.utc).isoformat(timespec="microseconds")

    def _next_id(self) -> str:
        for _ in range(5):
            candidate = str(self._id_factory()).strip()
            if candidate and self.get(candidate) is None:
                return candidate
        raise MemoryStoreError("could not allocate a memory id")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _default_id() -> str:
    return f"mem_{uuid.uuid4().hex[:12]}"


def _record_from_row(row: sqlite3.Row) -> MemoryRecord:
    try:
        tags = tuple(item for item in json.loads(row["tags_json"]) if isinstance(item, str))
    except (TypeError, json.JSONDecodeError):
        tags = ()
    try:
        metadata = json.loads(row["metadata_json"])
    except (TypeError, json.JSONDecodeError):
        metadata = {}
    if not isinstance(metadata, dict):
        metadata = {}
    return MemoryRecord(
        id=row["id"],
        project=row["project"],
        agent=row["agent"],
        kind=row["kind"],
        text=row["text"],
        tags=tags,
        metadata=metadata,
        source=row["source"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        forgotten_at=row["forgotten_at"],
        compacted_at=row["compacted_at"],
        superseded_by=row["superseded_by"],
    )


def _tokens(text: str) -> list[str]:
    token = []
    tokens: list[str] = []
    for character in text.lower():
        if character.isalnum():
            token.append(character)
            continue
        if token:
            tokens.append("".join(token))
            token = []
    if token:
        tokens.append("".join(token))
    return tokens


def _score(record: MemoryRecord, *, phrase: str, tokens: list[str]) -> int:
    haystack = record.text.lower()
    tag_text = " ".join(record.tags)
    score = 0
    if phrase and phrase in haystack:
        score += 10
    for token in tokens:
        if token in haystack:
            score += 3
        if token in tag_text:
            score += 2
        if token == record.kind:
            score += 1
    return score
