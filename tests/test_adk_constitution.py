from __future__ import annotations

from pathlib import Path

from aie.adk.constitution import load_constitution, parse_sections
from aie.adk.paths import global_constitution_path, resolve_aie_home


def test_aie_home_wins_over_default(tmp_path: Path) -> None:
    home = tmp_path / "custom-home"
    resolved = resolve_aie_home({"AIE_HOME": str(home)}, home=tmp_path / "os-home")
    assert resolved == home.resolve()
    fallback = resolve_aie_home({}, home=tmp_path / "os-home")
    assert fallback == (tmp_path / "os-home" / ".aie").resolve()
    data_root = resolve_aie_home({"AIE_DATA_ROOT": str(tmp_path / "data")}, home=tmp_path / "os-home")
    assert data_root == (tmp_path / "data").resolve()


def test_constitution_merge_order_and_section_override(tmp_path: Path) -> None:
    adk_home = tmp_path / "adk-home"
    project = tmp_path / "project"
    adk_home.mkdir()
    (project / ".aie").mkdir(parents=True)
    (adk_home / "AIE.md").write_text(
        "# Global\n\n## Architecture rules\nGlobal architecture.\n\n## Naming conventions\nGlobal names.\n",
        encoding="utf-8",
    )
    (project / "AIE.md").write_text(
        "# Project\n\n## Architecture rules\nProject architecture.\n\n## Test expectations\nRun pytest.\n",
        encoding="utf-8",
    )
    (project / ".aie" / "AIE.md").write_text(
        "# Dot\n\n## Architecture rules\nDot architecture wins.\n\n## Repo map\n- aie/adk\n",
        encoding="utf-8",
    )
    constitution = load_constitution(project, {"AIE_HOME": str(adk_home)}, home=tmp_path)
    assert [item.scope for item in constitution.sources] == ["global", "project", "project_dot_aie"]
    assert constitution.sections["architecture"] == "Dot architecture wins."
    assert constitution.sections["naming"] == "Global names."
    assert constitution.sections["tests"] == "Run pytest."
    assert "aie/adk" in constitution.sections["repo_map"]
    prompt = constitution.system_prompt_block()
    assert "CONSTITUTION" in prompt
    assert "Dot architecture wins." in prompt
    assert global_constitution_path({"AIE_HOME": str(adk_home)}) == (adk_home / "AIE.md").resolve()


def test_missing_constitution_files_are_skipped(tmp_path: Path) -> None:
    constitution = load_constitution(tmp_path / "empty-project", {"AIE_HOME": str(tmp_path / "missing-home")}, home=tmp_path)
    assert constitution.loaded is False
    assert "No AIE.md" in constitution.system_prompt_block()


def test_parse_sections_aliases() -> None:
    sections = parse_sections("## Testing\nKeep tests offline.\n\n## Repository map\n- docs\n")
    assert sections["tests"] == "Keep tests offline."
    assert sections["repo_map"] == "- docs"
