"""Reranker contract.

An empty model id keeps the retrieval order. A configured id is checked
against the non-commercial exclusion list. Weights are not downloaded.
"""

from __future__ import annotations

from typing import Protocol, Sequence

from .config import KnowledgeConfig, check_model_id
from .models import RerankerUnavailable, ScoredChunk


class Reranker(Protocol):
    model_id: str

    def rerank(self, query: str, candidates: Sequence[ScoredChunk], *, limit: int) -> Sequence[ScoredChunk]:
        """Return at most ``limit`` candidates in display order."""


class PassthroughReranker:
    """Keep the incoming order. Used when reranking is disabled or in tests."""

    model_id = ""

    def rerank(self, query: str, candidates: Sequence[ScoredChunk], *, limit: int) -> tuple[ScoredChunk, ...]:
        bounded = _limit(limit)
        return tuple(candidates[:bounded])


class LocalReranker:
    """Holds the configured model id. Phase 1 does not load the weights."""

    def __init__(self, model_id: str) -> None:
        self.model_id = check_model_id(model_id, label="rerank model") if model_id else ""

    def rerank(self, query: str, candidates: Sequence[ScoredChunk], *, limit: int) -> tuple[ScoredChunk, ...]:
        bounded = _limit(limit)
        if not self.model_id:
            return tuple(candidates[:bounded])
        raise RerankerUnavailable(
            "reranker weights are not loaded in phase 1. "
            f"Configured model {self.model_id} was not downloaded."
        )


def build_reranker(config: KnowledgeConfig) -> Reranker:
    if not config.rerank_model:
        return PassthroughReranker()
    return LocalReranker(config.rerank_model)


def _limit(limit: int) -> int:
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 100:
        raise RerankerUnavailable("limit is outside the allowed range")
    return limit
