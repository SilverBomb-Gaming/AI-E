"""Local knowledge layer next to the shared memory notes.

Importing this package does not create directories, download models, or
contact Ollama or Colibri. The note store in ``aie.memory`` stays the system of record.
"""

from .config import (
    DEFAULT_EMBED_FALLBACK,
    DEFAULT_EMBED_MODEL,
    KnowledgeConfig,
    cache_environment,
    load_knowledge_config,
)
from .models import Chunk, Citation, GenerationResult, KnowledgeConfigError, ScoredChunk
from .recipes import Recipe

__all__ = [
    "DEFAULT_EMBED_FALLBACK",
    "DEFAULT_EMBED_MODEL",
    "Chunk",
    "Citation",
    "GenerationResult",
    "KnowledgeConfig",
    "KnowledgeConfigError",
    "Recipe",
    "ScoredChunk",
    "cache_environment",
    "load_knowledge_config",
]
