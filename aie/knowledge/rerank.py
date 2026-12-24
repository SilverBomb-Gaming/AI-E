"""Reranker contract.

The default reranker scores token overlap with the query. It needs no
weights and no network. A configured cross-encoder id is a hook for a
later local runtime. Phase 2 still does not download those weights.
"""

from __future__ import annotations

import re
from typing import Protocol, Sequence

from .config import KnowledgeConfig, check_model_id
from .models import RerankerUnavailable, ScoredChunk

_TOKEN = re.compile(r"[0-9A-Za-z_]+")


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


class LexicalOverlapReranker:
    """Deterministic overlap reranker. Ties keep the fused order, then chunk id."""

    model_id = "lexical-overlap"

    def rerank(self, query: str, candidates: Sequence[ScoredChunk], *, limit: int) -> tuple[ScoredChunk, ...]:
        bounded = _limit(limit)
        query_tokens = set(_TOKEN.findall(str(query or "").lower()))
        ranked: list[tuple[float, int, str, ScoredChunk]] = []
        for index, item in enumerate(candidates):
            text_tokens = set(_TOKEN.findall(item.chunk.text.lower()))
            heading_tokens = set(_TOKEN.findall(item.chunk.heading.lower()))
            overlap = len(query_tokens & (text_tokens | heading_tokens))
            denom = max(1, len(query_tokens))
            score = overlap / denom
            ranked.append((score, -index, item.chunk.id, ScoredChunk(item.chunk, score, "lexical")))
        ranked.sort(key=lambda row: (row[0], row[1], row[2]), reverse=True)
        return tuple(row[3] for row in ranked[:bounded])


class LocalReranker:
    """Holds the configured cross-encoder id. Weights are not loaded here."""

    def __init__(self, model_id: str) -> None:
        self.model_id = check_model_id(model_id, label="rerank model") if model_id else ""

    def rerank(self, query: str, candidates: Sequence[ScoredChunk], *, limit: int) -> tuple[ScoredChunk, ...]:
        bounded = _limit(limit)
        if not self.model_id:
            return tuple(candidates[:bounded])
        raise RerankerUnavailable(
            "cross-encoder weights are not loaded. "
            f"Configured model {self.model_id} was not downloaded. "
            "Set AIE_RERANK_RUNTIME=lexical for the offline overlap reranker."
        )


def build_reranker(config: KnowledgeConfig) -> Reranker:
    runtime = getattr(config, "rerank_runtime", "lexical")
    if runtime == "passthrough":
        return PassthroughReranker()
    if runtime == "cross-encoder":
        if not config.rerank_model:
            return PassthroughReranker()
        return LocalReranker(config.rerank_model)
    return LexicalOverlapReranker()


def _limit(limit: int) -> int:
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 100:
        raise RerankerUnavailable("limit is outside the allowed range")
    return limit
