"""Local knowledge runtime used by ingest, search, recipes, and MCP.

Opening a runtime creates the knowledge directory. Importing this module
does not. The default embedder is the hashing stand-in, so search works
with no model download. FastEmbed stays unavailable until a later phase
loads weights through gpu_guard.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable

from .config import KnowledgeConfig, load_knowledge_config
from .embed import Embedder, build_embedder
from .generate import GuardedGenerator, generator_from_settings
from .guard import load_guard_settings
from .ingest import Ingestor
from .models import KnowledgeError
from .recipes import RecipeStore
from .rerank import Reranker, build_reranker
from .retrieve import HybridRetriever
from .stores.sqlite import SqliteVecStore


@dataclass
class KnowledgeRuntime:
    config: KnowledgeConfig
    store: SqliteVecStore
    embedder: Embedder
    reranker: Reranker
    retriever: HybridRetriever
    recipes: RecipeStore
    ingestor: Ingestor
    generator: GuardedGenerator | None = None

    def close(self) -> None:
        self.store.close()
        self.recipes.close()


def open_runtime(
    config: KnowledgeConfig | None = None,
    *,
    root: str | Path | None = None,
    clock: Callable[[], datetime] | None = None,
    attach_generator: bool = False,
) -> KnowledgeRuntime:
    """Open the local SQLite index, hashing embedder, and recipe store."""

    resolved = config if config is not None else load_knowledge_config()
    knowledge_dir = Path(root).expanduser().resolve() if root is not None else resolved.knowledge_dir
    if resolved.vector_backend != "sqlite" and root is None:
        raise KnowledgeError("phase 2 ingest and recipes use the sqlite backend")
    store = SqliteVecStore(knowledge_dir)
    embedder = build_embedder(resolved, runtime=resolved.embed_runtime)
    reranker = build_reranker(resolved)
    retriever = HybridRetriever(
        store,
        embedder,
        reranker,
        candidates=resolved.candidates,
        top_k=resolved.top_k,
    )
    recipes = RecipeStore(knowledge_dir, clock=clock)
    ingestor = Ingestor(
        store,
        embedder,
        chunk_size=resolved.chunk_size,
        overlap=resolved.chunk_overlap,
        clock=clock,
    )
    generator = None
    if attach_generator:
        settings = load_guard_settings()
        generator = generator_from_settings(settings, gen_model=resolved.gen_model)
    return KnowledgeRuntime(
        config=resolved,
        store=store,
        embedder=embedder,
        reranker=reranker,
        retriever=retriever,
        recipes=recipes,
        ingestor=ingestor,
        generator=generator,
    )
