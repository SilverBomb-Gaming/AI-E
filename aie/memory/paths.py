"""Configurable locations for the shared memory file.

No drive letter, machine name, or GPU name is assumed. A relative
``AIE_MEMORY_DIR`` is resolved from the process working directory.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Mapping


def resolve_memory_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> Path:
    """Return the directory that should hold ``memory.sqlite3``."""

    environ = os.environ if env is None else env
    configured = str(environ.get("AIE_MEMORY_DIR") or "").strip()
    if configured:
        return Path(configured).expanduser().resolve()
    base = Path.home() if home is None else Path(home)
    return (base.expanduser() / ".aie" / "memory").resolve()
