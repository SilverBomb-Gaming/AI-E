from __future__ import annotations

from pathlib import Path

from aie.adk.skills import discover_skills, load_skill, load_skill_context, match_skills


def _write_skill(root: Path, name: str, description: str, *, context: str = "inline") -> Path:
    directory = root / name
    directory.mkdir(parents=True)
    (directory / "SKILL.md").write_text(
        f"---\nname: {name}\ndescription: {description}\ncontext: {context}\n---\n\n# {name}\n\nBody for {name}.\n",
        encoding="utf-8",
    )
    (directory / "reference").mkdir()
    (directory / "reference" / "notes.md").write_text("Reference note.\n", encoding="utf-8")
    return directory / "SKILL.md"


def test_discover_and_match_skills(tmp_path: Path) -> None:
    project = tmp_path / "project"
    skills_dir = project / ".aie" / "skills"
    _write_skill(skills_dir, "preview-width", "Set the local preview width for a thumbnail export.")
    _write_skill(skills_dir, "unrelated-audio", "Inspect a music stem without rewriting the source.")
    found = discover_skills(project, {"AIE_HOME": str(tmp_path / "home")}, home=tmp_path, include_builtin=False)
    names = {item.name for item in found}
    assert names == {"preview-width", "unrelated-audio"}
    matches = match_skills("please set the preview width on the thumbnail", found)
    assert matches[0].skill.name == "preview-width"
    context = load_skill_context(matches[0].skill)
    assert "Reference note." in context


def test_fork_context_flag(tmp_path: Path) -> None:
    skill_md = _write_skill(tmp_path / "skills", "deep-review", "Review local source in isolation.", context="fork")
    skill = load_skill(skill_md)
    assert skill is not None
    assert skill.fork is True
    assert skill.references


def test_builtin_skills_include_recipe_pointer() -> None:
    skills = discover_skills(include_builtin=True)
    names = {item.name for item in skills}
    assert "local-recipe-lookup" in names
    recipe = next(item for item in skills if item.name == "local-recipe-lookup")
    assert "recipe_search" in recipe.body
    assert "aie.knowledge.recipes" in recipe.body
