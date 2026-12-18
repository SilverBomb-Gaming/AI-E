"""Configurable locations for the shared memory file.

No drive letter, machine name, or GPU name is assumed. A relative path is
resolved from the process working directory.

``AIE_MEMORY_DIR`` wins. Otherwise ``AIE_DATA_ROOT/memory`` wins over a
config file, then the file's own memory or data-root paths, then
``~/.aie/memory``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Mapping


def resolve_memory_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    """Return the directory that should hold ``memory.sqlite3``."""

    from aie.knowledge.config import resolve_configured_memory_dir

    return resolve_configured_memory_dir(env, home=home)
