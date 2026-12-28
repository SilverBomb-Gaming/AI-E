"""Portable locations for ADK data.

``AIE_HOME`` wins. When it is unset, ``AIE_DATA_ROOT`` is used so a
workstation can keep every ADK file off the OS drive. Otherwise the
fallback is ``~/.aie``. Relative values resolve from the process working
directory. Nothing here assumes a drive letter, machine name, or GPU.
Importing this module does not create directories.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Mapping


def _mapping(env: Mapping[str, str] | None) -> Mapping[str, str]:
    return os.environ if env is None else env


def _present(env: Mapping[str, str], key: str) -> str:
    return str(env.get(key) or "").strip()


def expand_path(value: str, *, home: Path | None = None) -> Path:
    text = value.strip()
    if text.startswith("~"):
        base = Path.home() if home is None else Path(home)
        text = str(base) + text[1:]
    path = Path(text)
    if not path.is_absolute():
        path = Path.cwd() / path
    return path.resolve()


def resolve_aie_home(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    """Return the global ADK home directory."""

    environ = _mapping(env)
    explicit = _present(environ, "AIE_HOME")
    if explicit:
        return expand_path(explicit, home=home)
    data_root = _present(environ, "AIE_DATA_ROOT")
    if data_root:
        return expand_path(data_root, home=home)
    base = Path.home() if home is None else Path(home)
    return (base.expanduser() / ".aie").resolve()


def resolve_project_dir(project: str | Path | None = None) -> Path:
    if project is None or str(project).strip() == "":
        return Path.cwd().resolve()
    return Path(project).expanduser().resolve()


def global_constitution_path(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    return resolve_aie_home(env, home=home) / "AIE.md"


def project_constitution_paths(project: str | Path | None = None) -> tuple[Path, Path]:
    root = resolve_project_dir(project)
    return (root / "AIE.md", root / ".aie" / "AIE.md")


def skills_search_dirs(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra: tuple[Path, ...] = (),
) -> tuple[Path, ...]:
    root = resolve_project_dir(project)
    adk_home = resolve_aie_home(env, home=home)
    ordered = [
        adk_home / "skills",
        root / "skills",
        root / ".aie" / "skills",
        *extra,
    ]
    seen: set[Path] = set()
    unique: list[Path] = []
    for item in ordered:
        resolved = item.resolve()
        if resolved in seen:
            continue
        seen.add(resolved)
        unique.append(resolved)
    return tuple(unique)


def hooks_config_paths(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> tuple[Path, Path]:
    return (
        resolve_aie_home(env, home=home) / "hooks.json",
        resolve_project_dir(project) / ".aie" / "hooks.json",
    )


def agents_search_dirs(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra: tuple[Path, ...] = (),
) -> tuple[Path, ...]:
    root = resolve_project_dir(project)
    adk_home = resolve_aie_home(env, home=home)
    return (
        adk_home / "agents",
        root / ".aie" / "agents",
        *extra,
    )


def plugins_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    return resolve_aie_home(env, home=home) / "plugins"


def plugin_registry_path(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    return plugins_dir(env, home=home) / "registry.json"


def mcp_config_paths(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> tuple[Path, Path]:
    return (
        resolve_aie_home(env, home=home) / "mcp.json",
        resolve_project_dir(project) / ".aie" / "mcp.json",
    )


def teams_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    return resolve_aie_home(env, home=home) / "teams"


def jobs_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    """Detached background jobs live under ADK home, or ``AIE_JOBS_DIR``."""

    environ = _mapping(env)
    explicit = _present(environ, "AIE_JOBS_DIR")
    if explicit:
        return expand_path(explicit, home=home)
    return resolve_aie_home(env, home=home) / "jobs"


def builtin_root() -> Path:
    return Path(__file__).resolve().parent / "builtin"
