"""Embedding contract.

The configured default model is ``BAAI/bge-m3``, with ``BAAI/bge-small-en-v1.5``
as the fallback id. Phase 1 does not download either model. Tests use
``HashingEmbedder``, which is deterministic and local. ``FastEmbedEmbedder``
is the intended runtime and raises until a later phase loads weights.
"""

from __future__ import annotations

import hashlib
import math
import re
from typing import Protocol, Sequence

from .config import KnowledgeConfig, check_model_id
from .models import EmbedderUnavailable

_TOKEN = re.compile(r"[0-9A-Za-z_]+")
HASH_DIMENSION = 32


class Embedder(Protocol):
    model_id: str
    fallback_model_id: str
    device: str

    def embed_documents(self, texts: Sequence[str]) -> Sequence[Sequence[float]]:
        """Return one vector per text."""

    def embed_query(self, text: str) -> Sequence[float]:
        """Return the vector for a search query."""


class HashingEmbedder:
    """Deterministic stand-in. It records the configured model id and downloads nothing."""

    def __init__(
        self,
        *,
        model_id: str,
        fallback_model_id: str,
        device: str = "cpu",
        dimension: int = HASH_DIMENSION,
    ) -> None:
        self.model_id = check_model_id(model_id, label="embed model")
        self.fallback_model_id = check_model_id(fallback_model_id, label="embed fallback model")
        self.device = device
        if dimension < 8 or dimension > 256:
            raise EmbedderUnavailable("hashing dimension is outside the test range")
        self._dimension = dimension

    def embed_documents(self, texts: Sequence[str]) -> tuple[tuple[float, ...], ...]:
        return tuple(self.embed_query(text) for text in texts)

    def embed_query(self, text: str) -> tuple[float, ...]:
        vector = [0.0] * self._dimension
        tokens = _TOKEN.findall(str(text or "").lower()) or ["empty"]
        for token in tokens:
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            index = digest[0] % self._dimension
            sign = 1.0 if digest[1] % 2 == 0 else -1.0
            vector[index] += sign
        return _unit(vector)


class FastEmbedEmbedder:
    """FastEmbed plus BGE, selected by config and not loaded in phase 1."""

    def __init__(self, config: KnowledgeConfig) -> None:
        self.model_id = config.embed_model
        self.fallback_model_id = config.embed_fallback_model
        self.device = config.embed_device
        self._cache = config.model_cache_dir

    def embed_documents(self, texts: Sequence[str]) -> Sequence[Sequence[float]]:
        raise self._unavailable()

    def embed_query(self, text: str) -> Sequence[float]:
        raise self._unavailable()

    def _unavailable(self) -> EmbedderUnavailable:
        return EmbedderUnavailable(
            "FastEmbed weights are not loaded in phase 1. "
            f"Configured model {self.model_id} on {self.device} was not downloaded."
        )


def build_embedder(config: KnowledgeConfig, *, runtime: str = "fastembed") -> Embedder:
    """Return the requested embedder. ``hashing`` is the offline test runtime."""

    if runtime == "hashing":
        return HashingEmbedder(
            model_id=config.embed_model,
            fallback_model_id=config.embed_fallback_model,
            device=config.embed_device,
        )
    if runtime == "fastembed":
        return FastEmbedEmbedder(config)
    raise EmbedderUnavailable("embed runtime is not supported")


def _unit(values: list[float]) -> tuple[float, ...]:
    norm = math.sqrt(sum(item * item for item in values))
    if norm == 0:
        return tuple(values)
    return tuple(item / norm for item in values)
