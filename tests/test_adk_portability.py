from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_adk_sources_do_not_hardcode_drives_or_gpu_models() -> None:
    banned = re.compile(r"(?<![A-Za-z])[A-Za-z]:[\\/]|GeForce|RTX\s?\d|OPTIX|nvidia-smi|SBG_PC", re.IGNORECASE)
    root = REPO_ROOT / "aie" / "adk"
    checked = 0
    patterns = ("*.py", "*.json", "*.md", "*.cjs", "*.js")
    files = []
    for pattern in patterns:
        files.extend(root.rglob(pattern))
    for path in files:
        checked += 1
        assert banned.search(path.read_text(encoding="utf-8")) is None, path.name
    assert checked > 0
    docs = (REPO_ROOT / "docs" / "AGENT_DEVELOPMENT_KIT.md").read_text(encoding="utf-8")
    assert banned.search(docs) is None
    kit_docs = (REPO_ROOT / "docs" / "CODE2VIDEO_KIT.md").read_text(encoding="utf-8")
    assert banned.search(kit_docs) is None
