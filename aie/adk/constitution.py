"""Layer 1: always-loaded AIE.md constitution.

Merge order is deterministic and later files win for the same structured
section:

1. Global ``$AIE_HOME/AIE.md`` (or ``~/.aie/AIE.md``)
2. Project ``<project>/AIE.md``
3. Project ``<project>/.aie/AIE.md``

Missing files are skipped. The merged text is injected into the session
system prompt at start.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping

from .paths import global_constitution_path, project_constitution_paths, resolve_project_dir

SECTION_ALIASES: dict[str, tuple[str, ...]] = {
    "architecture": ("architecture", "architecture rules", "architecture rule"),
    "naming": ("naming", "naming conventions", "naming convention"),
    "tests": ("tests", "test expectations", "test expectation", "testing"),
    "repo_map": ("repo map", "repository map", "repo_map", "layout"),
}

_HEADING = re.compile(r"^(#{1,3})\s+(.+?)\s*$")


@dataclass(frozen=True)
class ConstitutionSource:
    path: str
    scope: str
    text: str
    sections: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, object]:
        return {
            "path": self.path,
            "scope": self.scope,
            "sections": dict(self.sections),
            "chars": len(self.text),
        }


@dataclass(frozen=True)
class Constitution:
    sources: tuple[ConstitutionSource, ...]
    merged_text: str
    sections: dict[str, str]

    @property
    def loaded(self) -> bool:
        return bool(self.sources)

    def system_prompt_block(self) -> str:
        if not self.loaded:
            return (
                "CONSTITUTION\n"
                "No AIE.md constitution was found. Follow the operator request "
                "and the built-in safety rules."
            )
        lines = [
            "CONSTITUTION",
            "The following AIE.md files are always loaded. Later sources override earlier ones for the same section.",
            "",
            self.merged_text.strip(),
        ]
        structured = []
        labels = {
            "architecture": "Architecture rules",
            "naming": "Naming conventions",
            "tests": "Test expectations",
            "repo_map": "Repo map",
        }
        for key, label in labels.items():
            body = self.sections.get(key, "").strip()
            if body:
                structured.append(f"## {label}\n{body}")
        if structured:
            lines.extend(["", "STRUCTURED SECTIONS", *structured])
        return "\n".join(lines).strip()

    def to_dict(self) -> dict[str, object]:
        return {
            "loaded": self.loaded,
            "sources": [item.to_dict() for item in self.sources],
            "sections": dict(self.sections),
            "merged_text": self.merged_text,
        }


def load_constitution(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Constitution:
    project_root = resolve_project_dir(project)
    global_path = global_constitution_path(env, home=home)
    project_file, project_dot = project_constitution_paths(project_root)
    candidates = (
        (global_path, "global"),
        (project_file, "project"),
        (project_dot, "project_dot_aie"),
    )
    sources: list[ConstitutionSource] = []
    merged_parts: list[str] = []
    sections: dict[str, str] = {}
    for path, scope in candidates:
        source = _read_source(path, scope)
        if source is None:
            continue
        sources.append(source)
        merged_parts.append(f"<!-- {scope}: {path} -->\n{source.text.strip()}")
        for key, body in source.sections.items():
            if body.strip():
                sections[key] = body.strip()
    return Constitution(
        sources=tuple(sources),
        merged_text="\n\n".join(merged_parts).strip(),
        sections=sections,
    )


def parse_sections(text: str) -> dict[str, str]:
    found: dict[str, list[str]] = {}
    current = ""
    for line in text.replace("\r\n", "\n").split("\n"):
        match = _HEADING.match(line)
        if match:
            current = _canonical_section(match.group(2))
            if current and current not in found:
                found[current] = []
            continue
        if current:
            found.setdefault(current, []).append(line)
    return {key: "\n".join(lines).strip() for key, lines in found.items() if "\n".join(lines).strip()}


def _canonical_section(title: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", " ", title.strip().lower()).strip()
    for key, aliases in SECTION_ALIASES.items():
        if normalized in aliases:
            return key
    return ""


def _read_source(path: Path, scope: str) -> ConstitutionSource | None:
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    return ConstitutionSource(
        path=str(path),
        scope=scope,
        text=text,
        sections=parse_sections(text),
    )
