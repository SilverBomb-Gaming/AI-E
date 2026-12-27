"""Layer 4: isolated subagents with a hard recursion guard.

A parent may delegate to a subagent. The child gets its own context,
model profile, tool allowlist/denylist, and permission profile. Only the
structured result returns. A subagent cannot spawn another subagent.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from .errors import RecursionGuardError
from .frontmatter import split_frontmatter
from .paths import agents_search_dirs, builtin_root, resolve_project_dir
from .permissions import PermissionProfile, get_profile, intersect_profiles

MAX_RESULT_CHARS = 8_000


@dataclass(frozen=True)
class SubagentSpec:
    name: str
    description: str
    system_prompt: str
    model_profile: str = "mock"
    tools_allow: tuple[str, ...] = ()
    tools_deny: tuple[str, ...] = ()
    permission_profile: str = "readonly"
    source: str = "builtin"

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "model_profile": self.model_profile,
            "tools_allow": list(self.tools_allow),
            "tools_deny": list(self.tools_deny),
            "permission_profile": self.permission_profile,
            "source": self.source,
        }


@dataclass
class RecursionGuard:
    """Deterministic one-level delegation. Depth 0 is the parent session."""

    depth: int = 0
    role: str = "parent"

    @property
    def is_subagent(self) -> bool:
        return self.role != "parent" or self.depth > 0

    def child(self) -> "RecursionGuard":
        if self.is_subagent or self.depth >= 1:
            raise RecursionGuardError("subagents cannot spawn subagents")
        return RecursionGuard(depth=self.depth + 1, role="subagent")

    def assert_can_delegate(self) -> None:
        if self.is_subagent or self.depth >= 1:
            raise RecursionGuardError("subagents cannot spawn subagents")


@dataclass(frozen=True)
class SubagentResult:
    name: str
    ok: bool
    summary: str
    artifacts: dict[str, Any] = field(default_factory=dict)
    blocked: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "ok": self.ok,
            "summary": self.summary[:MAX_RESULT_CHARS],
            "artifacts": self.artifacts,
            "blocked": self.blocked,
        }


WorkerFn = Callable[[SubagentSpec, str, RecursionGuard, PermissionProfile], SubagentResult]


PRESETS: dict[str, SubagentSpec] = {
    "code-reviewer": SubagentSpec(
        name="code-reviewer",
        description="Read-only review of local source for defects, portability, and missing tests.",
        system_prompt=(
            "You are the code-reviewer subagent. Read files, report findings, and do not write. "
            "Return a short result. Do not spawn other agents."
        ),
        model_profile="mock",
        tools_allow=("read_file", "list_dir", "grep"),
        tools_deny=("write_file", "run_command", "delegate_subagent", "spawn_team"),
        permission_profile="readonly",
    ),
    "test-runner": SubagentSpec(
        name="test-runner",
        description="Run local unit tests and return the pass or fail summary.",
        system_prompt=(
            "You are the test-runner subagent. Run only approved local test commands. "
            "Do not install packages. Do not spawn other agents."
        ),
        model_profile="mock",
        tools_allow=("run_command", "read_file", "list_dir"),
        tools_deny=("write_file", "delegate_subagent", "spawn_team"),
        permission_profile="restricted",
    ),
    "explorer": SubagentSpec(
        name="explorer",
        description="Map a local repository tree and summarize what lives where.",
        system_prompt=(
            "You are the explorer subagent. List directories and read files. "
            "Do not modify the tree. Do not spawn other agents."
        ),
        model_profile="mock",
        tools_allow=("list_dir", "read_file", "grep"),
        tools_deny=("write_file", "run_command", "delegate_subagent", "spawn_team"),
        permission_profile="readonly",
    ),
}


def discover_subagents(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra_dirs: Sequence[Path] = (),
    include_builtin: bool = True,
) -> dict[str, SubagentSpec]:
    found: dict[str, SubagentSpec] = {}
    if include_builtin:
        found.update(PRESETS)
        for spec in _load_dir(builtin_root() / "agents", "builtin"):
            found[spec.name] = spec
    search = list(agents_search_dirs(project, env, home=home, extra=tuple(extra_dirs)))
    project_root = resolve_project_dir(project)
    for directory in search:
        source = "project" if str(directory).startswith(str(project_root)) else "global"
        if directory in extra_dirs:
            source = "plugin"
        for spec in _load_dir(directory, source):
            found[spec.name] = spec
    return found


def filter_tools(
    available: Sequence[str],
    spec: SubagentSpec,
    profile: PermissionProfile,
) -> tuple[str, ...]:
    names = []
    deny = set(spec.tools_deny) | {"delegate_subagent", "spawn_team"}
    allow = set(spec.tools_allow) if spec.tools_allow else set(available)
    for name in available:
        if name in deny:
            continue
        if name not in allow:
            continue
        if name in {"write_file", "edit_file"} and not profile.allow_write:
            continue
        if name == "run_command" and not profile.allow_shell:
            continue
        names.append(name)
    return tuple(names)


def delegate(
    spec: SubagentSpec,
    task: str,
    *,
    guard: RecursionGuard,
    parent_profile: PermissionProfile,
    worker: WorkerFn,
) -> SubagentResult:
    guard.assert_can_delegate()
    child_guard = guard.child()
    child_profile = intersect_profiles(parent_profile, get_profile(spec.permission_profile))
    if not parent_profile.allow_delegate:
        return SubagentResult(spec.name, False, "parent permission profile cannot delegate", blocked=True)
    result = worker(spec, task, child_guard, child_profile)
    return SubagentResult(
        name=result.name,
        ok=result.ok,
        summary=result.summary[:MAX_RESULT_CHARS],
        artifacts=dict(result.artifacts),
        blocked=result.blocked,
    )


def _load_dir(directory: Path, source: str) -> list[SubagentSpec]:
    if not directory.is_dir():
        return []
    specs: list[SubagentSpec] = []
    for path in sorted(directory.iterdir()):
        if path.suffix.lower() == ".json":
            specs.append(_from_json(path, source))
        elif path.suffix.lower() == ".md":
            specs.append(_from_markdown(path, source))
    return specs


def _from_json(path: Path, source: str) -> SubagentSpec:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return _spec_from_mapping(payload, source=source, fallback=path.stem)


def _from_markdown(path: Path, source: str) -> SubagentSpec:
    meta, body = split_frontmatter(path.read_text(encoding="utf-8"))
    payload = dict(meta)
    payload.setdefault("system_prompt", body.strip())
    return _spec_from_mapping(payload, source=source, fallback=path.stem)


def _spec_from_mapping(payload: Mapping[str, Any], *, source: str, fallback: str) -> SubagentSpec:
    allow = payload.get("tools_allow") or payload.get("tools") or ()
    deny = payload.get("tools_deny") or ()
    return SubagentSpec(
        name=str(payload.get("name") or fallback),
        description=str(payload.get("description") or ""),
        system_prompt=str(payload.get("system_prompt") or payload.get("prompt") or ""),
        model_profile=str(payload.get("model_profile") or payload.get("model") or "mock"),
        tools_allow=tuple(str(item) for item in _as_list(allow)),
        tools_deny=tuple(str(item) for item in _as_list(deny)),
        permission_profile=str(payload.get("permission_profile") or payload.get("permissions") or "readonly"),
        source=source,
    )


def _as_list(value: object) -> list[object]:
    if isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if isinstance(value, (list, tuple)):
        return list(value)
    return []
