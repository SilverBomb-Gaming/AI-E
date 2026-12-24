"""Hybrid retrieval over the swappable store, embedder, and reranker.

Reciprocal rank fusion needs no shared score scale. BM25 and cosine lists
are fused, then the configured reranker runs. The default reranker is
lexical overlap. This module does not download models.
"""

from __future__ import annotations

from typing import Sequence

from .embed import Embedder
from .models import ScoredChunk
from .rerank import Reranker
from .stores.base import VectorStore


def reciprocal_rank_fusion(rankings: Sequence[Sequence[ScoredChunk]], *, k: int = 60) -> list[ScoredChunk]:
    """Fuse ranked lists. ``k`` follows the usual RRF constant."""

    if k < 1:
        raise ValueError("rrf k must be positive")
    scores: dict[str, float] = {}
    chosen: dict[str, ScoredChunk] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            chunk_id = item.chunk.id
            scores[chunk_id] = scores.get(chunk_id, 0.0) + 1.0 / (k + rank)
            chosen.setdefault(chunk_id, item)
    ordered = sorted(scores, key=lambda chunk_id: scores[chunk_id], reverse=True)
    return [ScoredChunk(chosen[chunk_id].chunk, scores[chunk_id], "rrf") for chunk_id in ordered]


class HybridRetriever:
    """BM25 plus vectors, fused, then passed through the reranker."""

    def __init__(
        self,
        store: VectorStore,
        embedder: Embedder,
        reranker: Reranker,
        *,
        candidates: int = 30,
        top_k: int = 5,
    ) -> None:
        if candidates < 1 or top_k < 1 or candidates < top_k:
            raise ValueError("candidates must be at least top_k and both must be positive")
        self.store = store
        self.embedder = embedder
        self.reranker = reranker
        self.candidates = candidates
        self.top_k = top_k

    def search(self, query: str, *, project: str, agent: str | None = None) -> list[ScoredChunk]:
        lexical = self.store.search_bm25(query, project=project, agent=agent, limit=self.candidates)
        vector = self.embedder.embed_query(query)
        semantic = self.store.search_vector(vector, project=project, agent=agent, limit=self.candidates)
        fused = reciprocal_rank_fusion((lexical, semantic))
        return list(self.reranker.rerank(query, fused[: self.candidates], limit=self.top_k))
