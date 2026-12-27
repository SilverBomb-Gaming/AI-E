"""Layer 2: on-demand SKILL.md knowledge packages.

Skills stay off the always-on prompt. A session matches the user request
against each skill description and loads only the winners. A skill with
``context: fork`` (frontmatter or metadata) runs in an isolated subagent
so the parent context stays small.

This layer does not replace the Phase 2 recipe store. Recipes remain
SQLite workflows in ``aie.knowledge.recipes``. A skill may tell the agent
to call ``recipe_search``; it does not store recipes itself.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Mapping, Sequence

from .frontmatter import split_frontmatter
from .paths import builtin_root, resolve_project_dir, skills_search_dirs

_TOKEN = re.compile(r"[0-9A-Za-z_]+")
_STOP = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "from",
        "that",
        "this",
        "into",
        "your",
        "when",
        "then",
        "than",
        "over",
        "onto",
        "aie",
        "skill",
        "skills",
        "using",
        "used",
        "use",
    }
)
MAX_SKILL_CHARS = 12_000
DEFAULT_MATCH_LIMIT = 3
DEFAULT_MIN_SCORE = 2


@dataclass(frozen=True)
class Skill:
    name: str
    description: str
    directory: str
    skill_md: str
    body: str
    context: str
    metadata: dict[str, object] = field(default_factory=dict)
    source: str = "project"
    references: tuple[str, ...] = ()
    scripts: tuple[str, ...] = ()
    templates: tuple[str, ...] = ()

    @property
    def fork(self) -> bool:
        return self.context == "fork"

    def to_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "description": self.description,
            "directory": self.directory,
            "context": self.context,
            "fork": self.fork,
            "source": self.source,
            "metadata": dict(self.metadata),
            "references": list(self.references),
            "scripts": list(self.scripts),
            "templates": list(self.templates),
        }


@dataclass(frozen=True)
class SkillMatch:
    skill: Skill
    score: int
    reasons: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        payload = self.skill.to_dict()
        payload["score"] = self.score
        payload["reasons"] = list(self.reasons)
        return payload


def discover_skills(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra_dirs: Sequence[Path] = (),
    include_builtin: bool = True,
) -> tuple[Skill, ...]:
    found: dict[str, Skill] = {}
    search: list[tuple[Path, str]] = []
    if include_builtin:
        search.append((builtin_root() / "skills", "builtin"))
    for directory in skills_search_dirs(project, env, home=home, extra=tuple(extra_dirs)):
        source = _source_for(directory, project, env, home)
        search.append((directory, source))
    for directory, source in search:
        for skill in _load_dir(directory, source):
            found[skill.name] = skill
    return tuple(sorted(found.values(), key=lambda item: item.name))


def match_skills(
    query: str,
    skills: Sequence[Skill],
    *,
    limit: int = DEFAULT_MATCH_LIMIT,
    min_score: int = DEFAULT_MIN_SCORE,
) -> tuple[SkillMatch, ...]:
    tokens = _tokens(query)
    if not tokens:
        return ()
    ranked: list[SkillMatch] = []
    query_lower = query.lower()
    for skill in skills:
        score, reasons = _score(skill, tokens, query_lower)
        if score >= min_score:
            ranked.append(SkillMatch(skill=skill, score=score, reasons=tuple(reasons)))
    ranked.sort(key=lambda item: (-item.score, item.skill.name))
    return tuple(ranked[: max(1, limit)])


def load_skill_context(skill: Skill, *, max_chars: int = MAX_SKILL_CHARS) -> str:
    parts = [
        f"# Skill: {skill.name}",
        skill.description,
        "",
        skill.body.strip(),
    ]
    directory = Path(skill.directory)
    for relative in skill.references:
        path = directory / relative
        if path.is_file():
            parts.extend(["", f"## Reference: {relative}", path.read_text(encoding="utf-8").strip()])
    text = "\n".join(parts).strip()
    if len(text) > max_chars:
        return text[: max_chars - 20] + "\n...[truncated]..."
    return text


def _load_dir(directory: Path, source: str) -> Iterable[Skill]:
    if not directory.is_dir():
        return ()
    skills: list[Skill] = []
    for child in sorted(directory.iterdir()):
        skill_md = child / "SKILL.md" if child.is_dir() else None
        if skill_md is None or not skill_md.is_file():
            continue
        loaded = load_skill(skill_md, source=source)
        if loaded is not None:
            skills.append(loaded)
    return skills


def load_skill(skill_md: Path, *, source: str = "project") -> Skill | None:
    text = skill_md.read_text(encoding="utf-8")
    meta, body = split_frontmatter(text)
    name = str(meta.get("name") or skill_md.parent.name).strip()
    description = str(meta.get("description") or "").strip()
    if not name or not description:
        return None
    metadata = meta.get("metadata") if isinstance(meta.get("metadata"), dict) else {}
    context = str(meta.get("context") or metadata.get("context") or "inline").strip().lower()
    if context not in {"inline", "fork"}:
        context = "inline"
    directory = skill_md.parent
    return Skill(
        name=name,
        description=description,
        directory=str(directory),
        skill_md=str(skill_md),
        body=body.strip(),
        context=context,
        metadata=dict(metadata),
        source=source,
        references=_list_files(directory / "reference"),
        scripts=_list_files(directory / "scripts"),
        templates=_list_files(directory / "templates"),
    )


def _list_files(directory: Path) -> tuple[str, ...]:
    if not directory.is_dir():
        return ()
    names = []
    for path in sorted(directory.rglob("*")):
        if path.is_file():
            names.append(str(path.relative_to(directory.parent)).replace("\\", "/"))
    return tuple(names)


def _source_for(
    directory: Path,
    project: str | Path | None,
    env: Mapping[str, str] | None,
    home: Path | None,
) -> str:
    resolved = directory.resolve()
    project_root = resolve_project_dir(project)
    if resolved == (project_root / ".aie" / "skills").resolve() or resolved == (project_root / "skills").resolve():
        return "project"
    from .paths import resolve_aie_home

    if resolved == (resolve_aie_home(env, home=home) / "skills").resolve():
        return "global"
    return "plugin"


def _tokens(text: str) -> set[str]:
    return {token.lower() for token in _TOKEN.findall(text) if token.lower() not in _STOP and len(token) > 2}


def _score(skill: Skill, query_tokens: set[str], query_lower: str) -> tuple[int, list[str]]:
    reasons: list[str] = []
    score = 0
    name_tokens = _tokens(skill.name.replace("-", " "))
    desc_tokens = _tokens(skill.description)
    if skill.name.lower() in query_lower:
        score += 5
        reasons.append("name")
    overlap_name = query_tokens & name_tokens
    if overlap_name:
        score += 2 * len(overlap_name)
        reasons.append("name-tokens")
    overlap_desc = query_tokens & desc_tokens
    if overlap_desc:
        score += len(overlap_desc)
        reasons.append("description")
    return score, reasons
