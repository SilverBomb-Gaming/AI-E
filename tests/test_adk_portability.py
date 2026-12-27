from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_adk_sources_do_not_hardcode_drives_or_gpu_models() -> None:
    banned = re.compile(r"(?<![A-Za-z])[A-Za-z]:[\\/]|GeForce|RTX\s?\d|OPTIX|nvidia-smi", re.IGNORECASE)
    root = REPO_ROOT / "aie" / "adk"
    checked = 0
    for path in list(root.rglob("*.py")) + list(root.rglob("*.json")) + list(root.rglob("*.md")):
        checked += 1
        assert banned.search(path.read_text(encoding="utf-8")) is None, path.name
    assert checked > 0
    docs = (REPO_ROOT / "docs" / "AGENT_DEVELOPMENT_KIT.md").read_text(encoding="utf-8")
    assert banned.search(docs) is None
