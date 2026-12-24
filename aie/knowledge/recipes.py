"""Local recipe store for reusable workflows.

A recipe is a deterministic record: trigger, steps, inputs, verification
checks, and licence or tool notes. Search is SQLite FTS5. Nothing here
calls a model or opens a network socket.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Sequence

from aie.memory.names import normalize_name, redact_text

from .models import KnowledgeError

_RECIPE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_TOKEN = re.compile(r"[0-9A-Za-z_]+")
MAX_STEPS = 40
MAX_STEP_CHARS = 500
MAX_TITLE = 200
MAX_TRIGGER = 500
MAX_NOTES = 1_000

SCHEMA = """
CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    project TEXT NOT NULL,
    agent TEXT NOT NULL,
    title TEXT NOT NULL,
    trigger TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    inputs_json TEXT NOT NULL,
    checks_json TEXT NOT NULL,
    licence TEXT NOT NULL,
    tool_notes TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipes_project ON recipes(project, agent);
CREATE VIRTUAL TABLE IF NOT EXISTS recipes_fts USING fts5(
    recipe_id UNINDEXED,
    text,
    tokenize = 'unicode61'
);
"""


@dataclass(frozen=True)
class Recipe:
    """One reusable local workflow."""

    id: str
    project: str
    title: str
    trigger: str
    steps: tuple[str, ...]
    agent: str = ""
    inputs: tuple[str, ...] = ()
    checks: tuple[str, ...] = ()
    licence: str = "unspecified"
    tool_notes: str = ""
    created_at: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "project": self.project,
            "agent": self.agent,
            "title": self.title,
            "trigger": self.trigger,
            "steps": list(self.steps),
            "inputs": list(self.inputs),
            "checks": list(self.checks),
            "licence": self.licence,
            "tool_notes": self.tool_notes,
            "created_at": self.created_at,
        }

    def search_text(self) -> str:
        parts = [self.title, self.trigger, *self.steps, *self.inputs, *self.checks, self.tool_notes]
        return "\n".join(part for part in parts if part)


class RecipeStore:
    """SQLite recipes beside the knowledge index."""

    def __init__(
        self,
        root: str | Path,
        *,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        if not self.root.is_dir():
            raise KnowledgeError(f"knowledge directory is not writable: {self.root}")
        self.path = (self.root / "recipes.sqlite3").resolve()
        if self.path.parent != self.root:
            raise KnowledgeError("recipe database path escaped the knowledge directory")
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._conn.executescript(SCHEMA)
        self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def save(
        self,
        *,
        project: str,
        title: str,
        trigger: str,
        steps: Sequence[str],
        agent: str = "",
        inputs: Sequence[str] | None = None,
        checks: Sequence[str] | None = None,
        licence: str = "unspecified",
        tool_notes: str = "",
        recipe_id: str = "",
    ) -> Recipe:
        recipe = _prepare(
            project=project,
            title=title,
            trigger=trigger,
            steps=steps,
            agent=agent,
            inputs=inputs or (),
            checks=checks or (),
            licence=licence,
            tool_notes=tool_notes,
            recipe_id=recipe_id,
            created_at=_stamp(self._clock()),
        )
        with self._lock:
            try:
                self._conn.execute("DELETE FROM recipes_fts WHERE recipe_id = ?", (recipe.id,))
                self._conn.execute(
                    """
                    INSERT INTO recipes(
                        id, project, agent, title, trigger, steps_json, inputs_json,
                        checks_json, licence, tool_notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        project = excluded.project,
                        agent = excluded.agent,
                        title = excluded.title,
                        trigger = excluded.trigger,
                        steps_json = excluded.steps_json,
                        inputs_json = excluded.inputs_json,
                        checks_json = excluded.checks_json,
                        licence = excluded.licence,
                        tool_notes = excluded.tool_notes,
                        created_at = excluded.created_at
                    """,
                    (
                        recipe.id,
                        recipe.project,
                        recipe.agent,
                        recipe.title,
                        recipe.trigger,
                        json.dumps(list(recipe.steps), ensure_ascii=True),
                        json.dumps(list(recipe.inputs), ensure_ascii=True),
                        json.dumps(list(recipe.checks), ensure_ascii=True),
                        recipe.licence,
                        recipe.tool_notes,
                        recipe.created_at,
                    ),
                )
                self._conn.execute(
                    "INSERT INTO recipes_fts(recipe_id, text) VALUES (?, ?)",
                    (recipe.id, recipe.search_text()),
                )
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise
        return recipe

    def search(
        self,
        query: str,
        *,
        project: str,
        agent: str | None = None,
        limit: int = 5,
    ) -> list[Recipe]:
        project_name = normalize_name(project, label="project")
        agent_name = normalize_name(agent, label="agent") if agent else None
        match = _match_query(query)
        bounded = _limit(limit)
        if not match:
            return []
        sql = """
            SELECT recipes_fts.recipe_id AS recipe_id
            FROM recipes_fts
            JOIN recipes ON recipes.id = recipes_fts.recipe_id
            WHERE recipes_fts MATCH ? AND recipes.project = ?
        """
        params: list[object] = [match, project_name]
        if agent_name is not None:
            sql += " AND recipes.agent = ?"
            params.append(agent_name)
        sql += " ORDER BY bm25(recipes_fts) ASC LIMIT ?"
        params.append(bounded)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
            found: list[Recipe] = []
            for row in rows:
                recipe = self._load(str(row["recipe_id"]))
                if recipe is not None:
                    found.append(recipe)
            return found

    def get(self, recipe_id: str, *, project: str) -> Recipe | None:
        project_name = normalize_name(project, label="project")
        with self._lock:
            recipe = self._load(recipe_id)
        if recipe is None or recipe.project != project_name:
            return None
        return recipe

    def _load(self, recipe_id: str) -> Recipe | None:
        row = self._conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        if row is None:
            return None
        return Recipe(
            id=str(row["id"]),
            project=str(row["project"]),
            agent=str(row["agent"]),
            title=str(row["title"]),
            trigger=str(row["trigger"]),
            steps=_load_list(row["steps_json"]),
            inputs=_load_list(row["inputs_json"]),
            checks=_load_list(row["checks_json"]),
            licence=str(row["licence"]),
            tool_notes=str(row["tool_notes"]),
            created_at=str(row["created_at"]),
        )


def recipe_id_for(project: str, title: str, trigger: str) -> str:
    digest = hashlib.sha256(f"{project}\n{title}\n{trigger}".encode("utf-8")).hexdigest()
    return f"rcp_{digest[:16]}"


def _prepare(
    *,
    project: str,
    title: str,
    trigger: str,
    steps: Sequence[str],
    agent: str,
    inputs: Sequence[str],
    checks: Sequence[str],
    licence: str,
    tool_notes: str,
    recipe_id: str,
    created_at: str,
) -> Recipe:
    project_name = normalize_name(project, label="project")
    agent_name = normalize_name(agent, label="agent") if agent else ""
    clean_title = redact_text(str(title or "")).strip()
    clean_trigger = redact_text(str(trigger or "")).strip()
    if not clean_title or len(clean_title) > MAX_TITLE:
        raise KnowledgeError("recipe title is empty or too long")
    if not clean_trigger or len(clean_trigger) > MAX_TRIGGER:
        raise KnowledgeError("recipe trigger is empty or too long")
    clean_steps = _clean_lines(steps, label="steps", required=True)
    clean_inputs = _clean_lines(inputs, label="inputs", required=False)
    clean_checks = _clean_lines(checks, label="checks", required=False)
    clean_licence = str(licence or "unspecified").strip() or "unspecified"
    if len(clean_licence) > 64:
        raise KnowledgeError("licence is too long")
    notes = redact_text(str(tool_notes or "")).strip()
    if len(notes) > MAX_NOTES:
        raise KnowledgeError("tool notes are too long")
    ident = recipe_id.strip() if recipe_id else recipe_id_for(project_name, clean_title, clean_trigger)
    if not _RECIPE_ID.fullmatch(ident):
        raise KnowledgeError("recipe id is invalid")
    return Recipe(
        id=ident,
        project=project_name,
        agent=agent_name,
        title=clean_title,
        trigger=clean_trigger,
        steps=clean_steps,
        inputs=clean_inputs,
        checks=clean_checks,
        licence=clean_licence,
        tool_notes=notes,
        created_at=created_at,
    )


def _clean_lines(values: Sequence[str], *, label: str, required: bool) -> tuple[str, ...]:
    if isinstance(values, str) or not isinstance(values, Sequence):
        raise KnowledgeError(f"{label} must be a list of strings")
    if len(values) > MAX_STEPS:
        raise KnowledgeError(f"{label} accepts at most {MAX_STEPS} entries")
    cleaned: list[str] = []
    for item in values:
        if not isinstance(item, str):
            raise KnowledgeError(f"{label} must be a list of strings")
        text = redact_text(item).strip()
        if not text:
            continue
        if len(text) > MAX_STEP_CHARS:
            raise KnowledgeError(f"{label} entry is too long")
        cleaned.append(text)
    if required and not cleaned:
        raise KnowledgeError(f"{label} is empty")
    return tuple(cleaned)


def _load_list(raw: object) -> tuple[str, ...]:
    try:
        payload = json.loads(str(raw or "[]"))
    except json.JSONDecodeError:
        return ()
    if not isinstance(payload, list):
        return ()
    return tuple(str(item) for item in payload if isinstance(item, str))


def _match_query(text: str) -> str:
    tokens = _TOKEN.findall(str(text or "").lower())
    if not tokens:
        return ""
    return " OR ".join(f'"{token}"' for token in tokens[:32])


def _limit(limit: int) -> int:
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 50:
        raise KnowledgeError("limit is outside the allowed range")
    return limit


def _stamp(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
