"""Local JSON reports for the Ragas eval tiers.

Writing a report does not open a socket. A configured Langfuse host is
recorded and left for a later phase.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from aie.knowledge.config import KnowledgeConfig


def build_local_report(config: KnowledgeConfig) -> dict[str, Any]:
    """Describe one phase 1 run. Thresholds are proposed, not a baseline."""

    langfuse = "configured-not-contacted" if config.langfuse_host else "disabled"
    return {
        "phase": 1,
        "framework": config.eval_framework,
        "report": "local",
        "langfuse": langfuse,
        "seed": config.seed,
        "embed_model": config.embed_model,
        "embed_fallback_model": config.embed_fallback_model,
        "embed_device": config.embed_device,
        "rerank_model": config.rerank_model,
        "vector_backend": config.vector_backend,
        "loader": config.loader,
        "thresholds": config.eval_thresholds.name,
        "tiers": {
            "T0": "golden-no-model",
            "T1": "ragas-local",
            "T2": "ragas-guarded-judge",
        },
    }


def write_local_report(report: dict[str, Any], directory: str | Path) -> Path:
    root = Path(directory)
    root.mkdir(parents=True, exist_ok=True)
    path = root / "rag-report.json"
    path.write_text(json.dumps(report, ensure_ascii=True, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return path


def load_thresholds(path: str | Path) -> dict[str, Any]:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("thresholds file must be an object")
    return payload
