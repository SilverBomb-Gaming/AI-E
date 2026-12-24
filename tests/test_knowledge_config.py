from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

from aie.knowledge.config import (
    DEFAULT_EMBED_FALLBACK,
    DEFAULT_EMBED_MODEL,
    cache_environment,
    load_knowledge_config,
    read_config_file,
)
from aie.knowledge.models import KnowledgeConfigError
from aie.memory.paths import resolve_memory_dir

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_defaults_are_local_and_do_not_create_directories(tmp_path: Path) -> None:
    before = os.environ.get("HF_HOME")
    config = load_knowledge_config({}, home=tmp_path / "home")
    assert os.environ.get("HF_HOME") == before
    assert config.embed_model == DEFAULT_EMBED_MODEL == "BAAI/bge-m3"
    assert config.embed_fallback_model == DEFAULT_EMBED_FALLBACK == "BAAI/bge-small-en-v1.5"
    assert config.embed_device == "cpu"
    assert config.vector_backend == "sqlite"
    assert config.eval_framework == "ragas"
    assert config.langfuse_host == ""
    assert config.tracing == "local"
    assert config.cpu_fallback is False
    assert config.embed_runtime == "hashing"
    assert config.rerank_runtime == "lexical"
    assert config.chunk_size == 800
    assert config.chunk_overlap == 120
    assert config.context_chars == 4000
    assert config.inference_backend == "ollama"
    assert config.colibri_base_url == "http://127.0.0.1:8000/v1"
    assert config.colibri_model == "glm-5.2-colibri"
    assert config.colibri_cache_dir == config.knowledge_dir / "colibri-cache"
    assert not config.colibri_cache_dir.exists()
    assert config.memory_dir == (tmp_path / "home" / ".aie" / "memory").resolve()
    assert config.knowledge_dir == (tmp_path / "home" / ".aie" / "knowledge").resolve()
    assert config.model_cache_dir == config.knowledge_dir / "models"
    assert not config.memory_dir.exists()
    assert not config.knowledge_dir.exists()
    cache = cache_environment(config)
    assert cache["HF_HOME"] == str(config.model_cache_dir)
    assert cache["FASTEMBED_CACHE_PATH"].endswith("fastembed")
    assert not config.model_cache_dir.exists()


def test_data_root_and_explicit_memory_dir(tmp_path: Path) -> None:
    home = tmp_path / "home"
    data = tmp_path / "data"
    explicit = tmp_path / "explicit"
    assert resolve_memory_dir({"AIE_DATA_ROOT": str(data)}, home=home) == (data / "memory").resolve()
    assert resolve_memory_dir({"AIE_MEMORY_DIR": str(explicit), "AIE_DATA_ROOT": str(data)}, home=home) == explicit.resolve()
    config = load_knowledge_config({"AIE_DATA_ROOT": str(data)}, home=home)
    assert config.knowledge_dir == (data / "knowledge").resolve()
    sibling = load_knowledge_config({"AIE_MEMORY_DIR": str(tmp_path / "custom" / "memory")}, home=home)
    assert sibling.knowledge_dir == (tmp_path / "custom" / "knowledge").resolve()


def test_config_file_paths_and_env_override(tmp_path: Path) -> None:
    file_root = tmp_path / "from-file"
    file_memory = tmp_path / "file-memory"
    config_path = tmp_path / "knowledge.toml"
    config_path.write_text(
        "\n".join(
            [
                f"data_root = '{file_root}'",
                "",
                "[paths]",
                f"memory_dir = '{file_memory}'",
                f"knowledge_dir = '{tmp_path / 'file-knowledge'}'",
                "",
                "[embed]",
                'model = "BAAI/bge-small-en-v1.5"',
                "",
                "[eval]",
                'framework = "ragas"',
                'langfuse_host = ""',
            ]
        ),
        encoding="utf-8",
    )
    from_file = load_knowledge_config({"AIE_KNOWLEDGE_CONFIG": str(config_path)}, home=tmp_path / "home")
    assert from_file.memory_dir == file_memory.resolve()
    assert from_file.knowledge_dir == (tmp_path / "file-knowledge").resolve()
    assert from_file.embed_model == "BAAI/bge-small-en-v1.5"
    overridden = load_knowledge_config(
        {"AIE_KNOWLEDGE_CONFIG": str(config_path), "AIE_DATA_ROOT": str(tmp_path / "env-root")},
        home=tmp_path / "home",
    )
    assert overridden.memory_dir == (tmp_path / "env-root" / "memory").resolve()
    assert overridden.knowledge_dir == (tmp_path / "env-root" / "knowledge").resolve()
    assert overridden.data_root == (tmp_path / "env-root").resolve()


def test_example_config_is_not_hardcoded_into_defaults() -> None:
    example = REPO_ROOT / "docs" / "knowledge.example.toml"
    text = example.read_text(encoding="utf-8")
    assert "G:\\AI-E-Data" in text
    loaded = read_config_file(example)
    assert loaded["data_root"] == "G:\\AI-E-Data"
    assert loaded["embed_model"] == "BAAI/bge-m3"
    assert loaded["embed_device"] == "cpu"
    assert loaded["vector_backend"] == "sqlite"
    assert loaded["eval_framework"] == "ragas"
    assert loaded["inference_backend"] == "ollama"
    assert loaded["colibri_model"] == "glm-5.2-colibri"
    assert loaded["colibri_base_url"] == "http://127.0.0.1:8000/v1"
    defaults = load_knowledge_config({}, home=Path("/tmp/aie-home-not-used"))
    assert "AI-E-Data" not in str(defaults.memory_dir)


def test_noncommercial_models_are_rejected_and_apache_jina_is_allowed() -> None:
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_EMBED_MODEL": "jinaai/jina-embeddings-v3"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_EMBED_FALLBACK_MODEL": "jinaai/jina-embeddings-v5-text-small"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_RERANK_MODEL": "jinaai/jina-reranker-v2-base-multilingual"})
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_EMBED_MODEL": "jinaai/jina-embeddings-v4"})
    allowed = load_knowledge_config({"AIE_EMBED_MODEL": "jinaai/jina-embeddings-v2-base-en"})
    assert allowed.embed_model == "jinaai/jina-embeddings-v2-base-en"


def test_eval_framework_stays_ragas_and_dsn_is_redacted() -> None:
    with pytest.raises(KnowledgeConfigError):
        load_knowledge_config({"AIE_EVAL_FRAMEWORK": "deepeval"})
    config = load_knowledge_config(
        {
            "AIE_VECTOR_BACKEND": "pgvector",
            "AIE_PGVECTOR_DSN": "postgresql://user:secret-token@127.0.0.1/db",
            "AIE_LANGFUSE_HOST": "http://127.0.0.1:3000",
        }
    )
    rendered = repr(config)
    assert "secret-token" not in rendered
    assert "<redacted>" in rendered
    assert config.tracing == "langfuse"
    assert config.langfuse_host == "http://127.0.0.1:3000"


def test_python_sources_do_not_hardcode_drives_or_gpu_models() -> None:
    banned = re.compile(r"(?<![A-Za-z])[A-Za-z]:[\\/]|GeForce|RTX\s?\d|OPTIX|nvidia-smi", re.IGNORECASE)
    roots = [REPO_ROOT / "aie" / "knowledge", REPO_ROOT / "aie" / "memory", REPO_ROOT / "aie" / "evals"]
    checked = 0
    for root in roots:
        for path in root.rglob("*.py"):
            checked += 1
            assert banned.search(path.read_text(encoding="utf-8")) is None, path.name
    assert checked > 0
