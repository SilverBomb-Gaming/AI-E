from __future__ import annotations

from pathlib import Path

from aie.evals.harness import EvalCase, load_cases, run_case, run_directory

GOLDEN = Path(__file__).resolve().parents[1] / "aie" / "evals" / "golden"


def test_golden_memory_cases_pass_offline(tmp_path: Path, monkeypatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    monkeypatch.setenv("AIE_MEMORY_SUMMARY_MODEL", "should-not-run")
    reports = run_directory(GOLDEN, root=tmp_path)
    assert sorted(report.name for report in reports) == [
        "extractive-compact-hides-older-notes",
        "hybrid-rrf-finds-the-matching-section",
        "incremental-ingest-skips-same-bytes",
        "injected-instructions-stay-data",
        "project-namespace-isolation",
        "recipe-save-search-round-trip",
        "reingest-then-search-finds-preview",
        "retrieved-instructions-stay-fenced-data",
        "write-search-forget",
    ]
    failed = [report for report in reports if not report.passed]
    assert failed == [], [f"{report.name}: {report.detail}" for report in failed]


def test_loader_reads_every_golden_file() -> None:
    cases = load_cases(GOLDEN)
    assert len(cases) == 9
    assert all(case.steps for case in cases)


def test_harness_reports_a_mismatch(tmp_path: Path) -> None:
    case = EvalCase(
        name="bad",
        steps=({"tool": "memory_search", "arguments": {"project": "video"}},),
        expect={"count": 5},
    )
    report = run_case(case, root=tmp_path / "bad")
    assert report.passed is False
    assert "count" in report.detail
