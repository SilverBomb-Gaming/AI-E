"""Config and portable paths for the knowledge layer.

Environment variables override a TOML file. The file is read only when
``AIE_KNOWLEDGE_CONFIG`` is set, so an example file in the repo is never
loaded on its own. Nothing here creates directories or contacts a model.

Path rules, first match wins:

* ``AIE_MEMORY_DIR``, else ``AIE_DATA_ROOT/memory``, else the file's
  ``memory_dir``, else the file's ``data_root/memory``, else ``~/.aie/memory``.
* ``AIE_KNOWLEDGE_DIR``, else ``AIE_DATA_ROOT/knowledge``, else the file's
  ``knowledge_dir``, else the file's ``data_root/knowledge``, else the
  sibling ``knowledge`` directory next to the memory directory.
* ``AIE_MODEL_CACHE_DIR``, else the file's ``model_cache_dir``, else
  ``<knowledge_dir>/models``.
* ``AIE_COLIBRI_CACHE_DIR``, else the file's ``colibri_cache_dir``, else
  ``<knowledge_dir>/colibri-cache``.

Relative paths resolve from the process working directory. No drive letter
is assumed.
"""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

from .models import KnowledgeConfigError

DEFAULT_EMBED_MODEL = "BAAI/bge-m3"
DEFAULT_EMBED_FALLBACK = "BAAI/bge-small-en-v1.5"
DEFAULT_RERANK_MODEL = "BAAI/bge-reranker-v2-m3"
DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434"
DEFAULT_COLIBRI_URL = "http://127.0.0.1:8000/v1"
DEFAULT_COLIBRI_MODEL = "glm-5.2-colibri"
DEFAULT_COLIBRI_BIN = "coli"
DEFAULT_INFERENCE_BACKEND = "ollama"
DEFAULT_QDRANT_URL = "http://127.0.0.1:6333"
DEFAULT_JOB_TYPE = "gpu_analysis"
DEFAULT_SEED = 20261216
DEFAULT_TOP_K = 5
DEFAULT_CANDIDATES = 30
DEFAULT_CHUNK_SIZE = 800
DEFAULT_CHUNK_OVERLAP = 120
DEFAULT_CONTEXT_CHARS = 4000
DEFAULT_EMBED_RUNTIME = "hashing"
DEFAULT_RERANK_RUNTIME = "lexical"
EVAL_FRAMEWORK = "ragas"

_JOB_TYPES = frozenset({"nvenc_render", "nvdec_analysis", "gpu_analysis"})
_LOADERS = frozenset({"docling", "unstructured"})
_DEVICES = frozenset({"cpu", "cuda", "auto"})
_BACKENDS = frozenset({"sqlite", "qdrant", "pgvector"})
_INFERENCE_BACKENDS = frozenset({"ollama", "colibri"})
_EMBED_RUNTIMES = frozenset({"hashing", "fastembed"})
_RERANK_RUNTIMES = frozenset({"lexical", "passthrough", "cross-encoder"})
_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_TRUE = frozenset({"1", "true", "yes", "on"})
_FALSE = frozenset({"0", "false", "no", "off"})

# Non-commercial or unverified embedding and reranker ids. Apache-2.0 Jina
# v2 ids do not match these markers and stay allowed.
EXCLUDED_MODEL_MARKERS = (
    "jina-embeddings-v3",
    "jina-embeddings-v4",
    "jina-embeddings-v5",
    "jina-reranker-v2",
    "cc-by-nc",
    "non-commercial",
    "noncommercial",
)

_PATH_KEYS = (
    "data_root",
    "memory_dir",
    "knowledge_dir",
    "model_cache_dir",
    "sources",
    "reference_dirs",
    "loader",
    "loader_python",
    "embed_model",
    "embed_fallback_model",
    "embed_device",
    "vector_backend",
    "qdrant_url",
    "pgvector_dsn",
    "rerank_model",
    "top_k",
    "candidates",
    "chunk_size",
    "chunk_overlap",
    "context_chars",
    "embed_runtime",
    "rerank_runtime",
    "gen_model",
    "cpu_fallback",
    "ollama_base_url",
    "inference_backend",
    "colibri_base_url",
    "colibri_model",
    "colibri_bin",
    "colibri_model_dir",
    "colibri_cache_dir",
    "gpu_guard_cmd",
    "gpu_guard_job_type",
    "gpu_guard_vram_mb",
    "gpu_guard_est_min",
    "gpu_guard_no_wait",
    "seed",
    "langfuse_host",
    "eval_framework",
    "eval_thresholds",
)


def default_thresholds_path() -> Path:
    return Path(__file__).resolve().parents[1] / "evals" / "rag" / "thresholds.json"


@dataclass(frozen=True)
class KnowledgeConfig:
    """Resolved settings. ``pgvector_dsn`` is omitted from ``repr``."""

    data_root: Path | None
    memory_dir: Path
    knowledge_dir: Path
    sources: tuple[Path, ...]
    reference_dirs: tuple[Path, ...]
    loader: str
    loader_python: str
    embed_model: str
    embed_fallback_model: str
    embed_device: str
    embed_runtime: str
    model_cache_dir: Path
    vector_backend: str
    qdrant_url: str
    pgvector_dsn: str
    rerank_model: str
    rerank_runtime: str
    top_k: int
    candidates: int
    chunk_size: int
    chunk_overlap: int
    context_chars: int
    gen_model: str
    cpu_fallback: bool
    ollama_base_url: str
    inference_backend: str
    colibri_base_url: str
    colibri_model: str
    colibri_bin: str
    colibri_model_dir: Path | None
    colibri_cache_dir: Path
    gpu_guard_cmd: str
    gpu_guard_job_type: str
    gpu_guard_vram_mb: int
    gpu_guard_est_min: int
    gpu_guard_no_wait: bool
    seed: int
    langfuse_host: str
    eval_framework: str
    eval_thresholds: Path
    reports_dir: Path

    def __repr__(self) -> str:
        dsn = "<unset>" if not self.pgvector_dsn else "<redacted>"
        return (
            "KnowledgeConfig("
            f"vector_backend={self.vector_backend!r}, "
            f"embed_model={self.embed_model!r}, "
            f"embed_device={self.embed_device!r}, "
            f"inference_backend={self.inference_backend!r}, "
            f"eval_framework={self.eval_framework!r}, "
            f"pgvector_dsn={dsn!r})"
        )

    @property
    def tracing(self) -> str:
        """Local JSON reports are the phase 1 default. Langfuse is optional."""

        return "langfuse" if self.langfuse_host else "local"


def cache_environment(config: KnowledgeConfig) -> dict[str, str]:
    """Environment updates that point model caches at ``model_cache_dir``.

    The caller applies these. Importing the package does not change the
    process environment.
    """

    root = config.model_cache_dir
    return {
        "HF_HOME": str(root),
        "HUGGINGFACE_HUB_CACHE": str(root / "hub"),
        "SENTENCE_TRANSFORMERS_HOME": str(root / "sentence-transformers"),
        "FASTEMBED_CACHE_PATH": str(root / "fastembed"),
    }


def load_knowledge_config(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
) -> KnowledgeConfig:
    """Load defaults, then the TOML file, then environment overrides."""

    environ = os.environ if env is None else env
    file_values = read_config_file(config_path_from_env(environ)) if _present(environ, "AIE_KNOWLEDGE_CONFIG") else {}
    memory_dir = resolve_configured_memory_dir(environ, home=home, file_values=file_values)
    data_root = _resolve_data_root(environ, file_values)
    knowledge_dir = _resolve_knowledge_dir(environ, file_values, memory_dir=memory_dir, data_root=data_root, home=home)
    model_cache = _first_path(
        _present(environ, "AIE_MODEL_CACHE_DIR"),
        _file_text(file_values, "model_cache_dir"),
    )
    if model_cache is None:
        model_cache = knowledge_dir / "models"
    reports = knowledge_dir / "reports"
    thresholds_raw = _override(
        environ,
        "AIE_EVAL_THRESHOLDS",
        _file_text(file_values, "eval_thresholds"),
        "",
    )
    thresholds = _expand(thresholds_raw) if thresholds_raw else default_thresholds_path()
    embed_model = check_model_id(
        _override(environ, "AIE_EMBED_MODEL", _file_text(file_values, "embed_model"), DEFAULT_EMBED_MODEL),
        label="embed model",
    )
    fallback = check_model_id(
        _override(
            environ,
            "AIE_EMBED_FALLBACK_MODEL",
            _file_text(file_values, "embed_fallback_model"),
            DEFAULT_EMBED_FALLBACK,
        ),
        label="embed fallback model",
    )
    device = _choice(
        _override(environ, "AIE_EMBED_DEVICE", _file_text(file_values, "embed_device"), "cpu"),
        allowed=_DEVICES,
        label="embed device",
    )
    loader = _choice(
        _override(environ, "AIE_LOADER", _file_text(file_values, "loader"), "docling"),
        allowed=_LOADERS,
        label="loader",
    )
    backend = _choice(
        _override(environ, "AIE_VECTOR_BACKEND", _file_text(file_values, "vector_backend"), "sqlite"),
        allowed=_BACKENDS,
        label="vector backend",
    )
    framework = _override(environ, "AIE_EVAL_FRAMEWORK", _file_text(file_values, "eval_framework"), EVAL_FRAMEWORK)
    if framework.strip().lower() != EVAL_FRAMEWORK:
        raise KnowledgeConfigError("phase 1 eval framework is ragas, with local JSON reports")
    top_k = _positive(
        _override(environ, "AIE_RAG_TOP_K", _file_text(file_values, "top_k"), str(DEFAULT_TOP_K)),
        label="top_k",
    )
    candidates = _positive(
        _override(environ, "AIE_RAG_CANDIDATES", _file_text(file_values, "candidates"), str(DEFAULT_CANDIDATES)),
        label="candidates",
    )
    if candidates < top_k:
        raise KnowledgeConfigError("candidates must be at least top_k")
    if candidates > 100:
        raise KnowledgeConfigError("candidates must be at most 100")
    chunk_size = _positive(
        _override(environ, "AIE_CHUNK_SIZE", _file_text(file_values, "chunk_size"), str(DEFAULT_CHUNK_SIZE)),
        label="chunk_size",
    )
    chunk_overlap = _nonnegative(
        _override(environ, "AIE_CHUNK_OVERLAP", _file_text(file_values, "chunk_overlap"), str(DEFAULT_CHUNK_OVERLAP)),
        label="chunk_overlap",
    )
    if chunk_size < 64 or chunk_size > 8000:
        raise KnowledgeConfigError("chunk_size is outside the allowed range")
    if chunk_overlap >= chunk_size or chunk_overlap > 2000:
        raise KnowledgeConfigError("chunk_overlap is outside the allowed range")
    context_chars = _positive(
        _override(environ, "AIE_CONTEXT_CHARS", _file_text(file_values, "context_chars"), str(DEFAULT_CONTEXT_CHARS)),
        label="context_chars",
    )
    if context_chars < 200 or context_chars > 32000:
        raise KnowledgeConfigError("context_chars is outside the allowed range")
    embed_runtime = _choice(
        _override(environ, "AIE_EMBED_RUNTIME", _file_text(file_values, "embed_runtime"), DEFAULT_EMBED_RUNTIME),
        allowed=_EMBED_RUNTIMES,
        label="embed runtime",
    )
    rerank_runtime = _choice(
        _override(environ, "AIE_RERANK_RUNTIME", _file_text(file_values, "rerank_runtime"), DEFAULT_RERANK_RUNTIME),
        allowed=_RERANK_RUNTIMES,
        label="rerank runtime",
    )
    rerank = _override(environ, "AIE_RERANK_MODEL", _file_text(file_values, "rerank_model"), DEFAULT_RERANK_MODEL)
    if rerank:
        rerank = check_model_id(rerank, label="rerank model")
    gen_model = _override(environ, "AIE_RAG_GEN_MODEL", _file_text(file_values, "gen_model"), "")
    ollama_url = _ollama_url(environ, file_values)
    _validate_http_url(ollama_url, label="Ollama base URL")
    inference_backend = _choice(
        _override(
            environ,
            "AIE_INFERENCE_BACKEND",
            _file_text(file_values, "inference_backend"),
            DEFAULT_INFERENCE_BACKEND,
        ),
        allowed=_INFERENCE_BACKENDS,
        label="inference backend",
    )
    colibri_url = normalize_colibri_base_url(
        _override(environ, "AIE_COLIBRI_BASE_URL", _file_text(file_values, "colibri_base_url"), DEFAULT_COLIBRI_URL)
    )
    validate_localhost_url(colibri_url, label="Colibri base URL")
    colibri_model = _override(
        environ, "AIE_COLIBRI_MODEL", _file_text(file_values, "colibri_model"), DEFAULT_COLIBRI_MODEL
    )
    if not colibri_model:
        raise KnowledgeConfigError("Colibri model is empty")
    colibri_bin = _override(environ, "AIE_COLIBRI_BIN", _file_text(file_values, "colibri_bin"), DEFAULT_COLIBRI_BIN)
    if not colibri_bin:
        raise KnowledgeConfigError("Colibri binary is empty")
    colibri_model_dir = _first_path(
        _present(environ, "AIE_COLIBRI_MODEL_DIR"),
        _file_text(file_values, "colibri_model_dir"),
    )
    colibri_cache = _first_path(
        _present(environ, "AIE_COLIBRI_CACHE_DIR"),
        _file_text(file_values, "colibri_cache_dir"),
    )
    if colibri_cache is None:
        colibri_cache = knowledge_dir / "colibri-cache"
    qdrant_url = _override(environ, "AIE_QDRANT_URL", _file_text(file_values, "qdrant_url"), DEFAULT_QDRANT_URL)
    _validate_http_url(qdrant_url, label="Qdrant URL")
    langfuse = _override(environ, "AIE_LANGFUSE_HOST", _file_text(file_values, "langfuse_host"), "")
    if langfuse:
        _validate_http_url(langfuse, label="Langfuse host")
    dsn = _secret(
        _override(environ, "AIE_PGVECTOR_DSN", _file_text(file_values, "pgvector_dsn"), ""),
    )
    job_type = _choice(
        _override(environ, "AIE_GPU_GUARD_JOB_TYPE", _file_text(file_values, "gpu_guard_job_type"), DEFAULT_JOB_TYPE),
        allowed=_JOB_TYPES,
        label="gpu_guard job type",
    )
    return KnowledgeConfig(
        data_root=data_root,
        memory_dir=memory_dir,
        knowledge_dir=knowledge_dir,
        sources=_path_list(environ, "AIE_KNOWLEDGE_SOURCES", file_values.get("sources")),
        reference_dirs=_path_list(environ, "AIE_KNOWLEDGE_REFERENCE_DIRS", file_values.get("reference_dirs")),
        loader=loader,
        loader_python=_override(environ, "AIE_LOADER_PYTHON", _file_text(file_values, "loader_python"), ""),
        embed_model=embed_model,
        embed_fallback_model=fallback,
        embed_device=device,
        embed_runtime=embed_runtime,
        model_cache_dir=model_cache,
        vector_backend=backend,
        qdrant_url=qdrant_url,
        pgvector_dsn=dsn,
        rerank_model=rerank,
        rerank_runtime=rerank_runtime,
        top_k=top_k,
        candidates=candidates,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        context_chars=context_chars,
        gen_model=gen_model,
        cpu_fallback=_bool_value(
            _override(environ, "AIE_RAG_CPU_FALLBACK", _file_text(file_values, "cpu_fallback"), "false"),
            label="cpu fallback",
        ),
        ollama_base_url=ollama_url.rstrip("/"),
        inference_backend=inference_backend,
        colibri_base_url=colibri_url,
        colibri_model=colibri_model,
        colibri_bin=colibri_bin,
        colibri_model_dir=colibri_model_dir,
        colibri_cache_dir=colibri_cache,
        gpu_guard_cmd=_override(environ, "AIE_GPU_GUARD_CMD", _file_text(file_values, "gpu_guard_cmd"), ""),
        gpu_guard_job_type=job_type,
        gpu_guard_vram_mb=_nonnegative(
            _override(environ, "AIE_GPU_GUARD_VRAM_MB", _file_text(file_values, "gpu_guard_vram_mb"), "0"),
            label="vram_mb",
        ),
        gpu_guard_est_min=_positive(
            _override(environ, "AIE_GPU_GUARD_EST_MIN", _file_text(file_values, "gpu_guard_est_min"), "1"),
            label="est_min",
        ),
        gpu_guard_no_wait=_bool_value(
            _override(environ, "AIE_GPU_GUARD_NO_WAIT", _file_text(file_values, "gpu_guard_no_wait"), "true"),
            label="no_wait",
        ),
        seed=_nonnegative(
            _override(environ, "AIE_RAG_SEED", _file_text(file_values, "seed"), str(DEFAULT_SEED)),
            label="seed",
        ),
        langfuse_host=langfuse.rstrip("/") if langfuse else "",
        eval_framework=EVAL_FRAMEWORK,
        eval_thresholds=thresholds,
        reports_dir=reports,
    )


def resolve_configured_memory_dir(
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    file_values: Mapping[str, object] | None = None,
) -> Path:
    """Return the memory directory using the shared data-root rules."""

    environ = os.environ if env is None else env
    explicit = _present(environ, "AIE_MEMORY_DIR")
    if explicit:
        return _expand(explicit)
    values = file_values
    if values is None:
        values = read_config_file(config_path_from_env(environ)) if _present(environ, "AIE_KNOWLEDGE_CONFIG") else {}
    env_root = _present(environ, "AIE_DATA_ROOT")
    if env_root:
        return (_expand(env_root) / "memory").resolve()
    file_memory = _file_text(values, "memory_dir")
    if file_memory:
        return _expand(file_memory)
    file_root = _file_text(values, "data_root")
    if file_root:
        return (_expand(file_root) / "memory").resolve()
    base = Path.home() if home is None else Path(home)
    return (base.expanduser() / ".aie" / "memory").resolve()


def config_path_from_env(env: Mapping[str, str]) -> Path:
    raw = _present(env, "AIE_KNOWLEDGE_CONFIG")
    if not raw:
        raise KnowledgeConfigError("AIE_KNOWLEDGE_CONFIG is empty")
    return _expand(raw)


def read_config_file(path: Path | None) -> dict[str, object]:
    """Flatten a knowledge TOML file. Missing path returns an empty mapping."""

    if path is None:
        return {}
    if not path.is_file():
        raise KnowledgeConfigError("knowledge config file was not found")
    try:
        with path.open("rb") as handle:
            payload = tomllib.load(handle)
    except (OSError, tomllib.TOMLDecodeError) as exc:
        raise KnowledgeConfigError("knowledge config file could not be read") from exc
    if not isinstance(payload, dict):
        raise KnowledgeConfigError("knowledge config file must be a table")
    return _flatten(payload)


def ollama_base_url(env: Mapping[str, str], file_values: Mapping[str, object] | None = None) -> str:
    """``AIE_OLLAMA_BASE_URL`` overrides ``OLLAMA_BASE_URL``, which overrides the file."""

    return _ollama_url(env, file_values or {})


def inference_backend(env: Mapping[str, str], file_values: Mapping[str, object] | None = None) -> str:
    """Return ``ollama`` or ``colibri``. Ollama stays the default."""

    values = file_values or {}
    return _choice(
        _override(env, "AIE_INFERENCE_BACKEND", _file_text(values, "inference_backend"), DEFAULT_INFERENCE_BACKEND),
        allowed=_INFERENCE_BACKENDS,
        label="inference backend",
    )


def colibri_base_url(env: Mapping[str, str], file_values: Mapping[str, object] | None = None) -> str:
    """Return a localhost Colibri OpenAI base URL, including the ``/v1`` suffix."""

    values = file_values or {}
    url = normalize_colibri_base_url(
        _override(env, "AIE_COLIBRI_BASE_URL", _file_text(values, "colibri_base_url"), DEFAULT_COLIBRI_URL)
    )
    validate_localhost_url(url, label="Colibri base URL")
    return url


def colibri_model_id(env: Mapping[str, str], file_values: Mapping[str, object] | None = None) -> str:
    values = file_values or {}
    model = _override(env, "AIE_COLIBRI_MODEL", _file_text(values, "colibri_model"), DEFAULT_COLIBRI_MODEL)
    if not model:
        raise KnowledgeConfigError("Colibri model is empty")
    return model


def colibri_bin(env: Mapping[str, str], file_values: Mapping[str, object] | None = None) -> str:
    values = file_values or {}
    binary = _override(env, "AIE_COLIBRI_BIN", _file_text(values, "colibri_bin"), DEFAULT_COLIBRI_BIN)
    if not binary:
        raise KnowledgeConfigError("Colibri binary is empty")
    return binary


def colibri_serve_argv(
    *,
    binary: str,
    base_url: str,
    model: str,
    model_dir: Path | None,
) -> list[str]:
    """Build ``coli serve`` arguments. This process does not start the server."""

    from urllib.parse import urlparse

    parsed = urlparse(base_url)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    argv = [binary, "serve", "--host", host, "--port", str(port), "--model-id", model]
    if model_dir is not None:
        argv.extend(["--model", str(model_dir)])
    return argv


def colibri_environment(
    *,
    model_dir: Path | None,
    cache_dir: Path,
    model: str,
) -> dict[str, str]:
    """Environment updates for an operator-started ``coli serve``. Not applied on import."""

    updates = {"COLI_MODEL_ID": model, "AIE_COLIBRI_CACHE_DIR": str(cache_dir)}
    if model_dir is not None:
        updates["COLI_MODEL"] = str(model_dir)
    return updates


def normalize_colibri_base_url(value: str) -> str:
    trimmed = value.strip().rstrip("/")
    if not trimmed:
        return DEFAULT_COLIBRI_URL
    if trimmed.endswith("/v1"):
        return trimmed
    return trimmed + "/v1"


def validate_localhost_url(value: str, *, label: str) -> None:
    """Accept only http(s) URLs whose host is loopback. Credentials are rejected."""

    from urllib.parse import urlparse

    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise KnowledgeConfigError(f"{label} must be an http or https URL")
    if parsed.username or parsed.password:
        raise KnowledgeConfigError(f"{label} must not include credentials")
    host = (parsed.hostname or "").lower()
    if host not in _LOCAL_HOSTS:
        raise KnowledgeConfigError(f"{label} must be a localhost URL")


def check_model_id(value: str, *, label: str) -> str:
    """Reject non-commercial and unverified model ids. Empty is invalid."""

    text = str(value or "").strip()
    if not text:
        raise KnowledgeConfigError(f"{label} is empty")
    lowered = text.lower()
    for marker in EXCLUDED_MODEL_MARKERS:
        if marker in lowered:
            raise KnowledgeConfigError(
                f"{label} is excluded because its licence is non-commercial or unverified"
            )
    return text


def _resolve_data_root(environ: Mapping[str, str], file_values: Mapping[str, object]) -> Path | None:
    env_root = _present(environ, "AIE_DATA_ROOT")
    if env_root:
        return _expand(env_root)
    file_root = _file_text(file_values, "data_root")
    if file_root:
        return _expand(file_root)
    return None


def _resolve_knowledge_dir(
    environ: Mapping[str, str],
    file_values: Mapping[str, object],
    *,
    memory_dir: Path,
    data_root: Path | None,
    home: Path | None,
) -> Path:
    explicit = _present(environ, "AIE_KNOWLEDGE_DIR")
    if explicit:
        return _expand(explicit)
    if _present(environ, "AIE_DATA_ROOT") and data_root is not None:
        return (data_root / "knowledge").resolve()
    file_knowledge = _file_text(file_values, "knowledge_dir")
    if file_knowledge and not _present(environ, "AIE_DATA_ROOT"):
        return _expand(file_knowledge)
    if data_root is not None:
        return (data_root / "knowledge").resolve()
    if _present(environ, "AIE_MEMORY_DIR") or _file_text(file_values, "memory_dir") or _file_text(file_values, "data_root"):
        return (memory_dir.parent / "knowledge").resolve()
    base = Path.home() if home is None else Path(home)
    return (base.expanduser() / ".aie" / "knowledge").resolve()


def _flatten(payload: Mapping[str, object]) -> dict[str, object]:
    flat: dict[str, object] = {}
    for key in _PATH_KEYS:
        if key in payload:
            flat[key] = payload[key]
    sections = {
        "paths": ("memory_dir", "knowledge_dir", "model_cache_dir", "sources", "reference_dirs"),
        "loader": ("name", "python"),
        "embed": ("model", "fallback_model", "device", "runtime"),
        "store": ("backend", "qdrant_url", "pgvector_dsn"),
        "rerank": ("model", "runtime"),
        "retrieval": ("top_k", "candidates", "chunk_size", "chunk_overlap", "context_chars"),
        "generation": ("model", "cpu_fallback", "ollama_base_url", "backend"),
        "colibri": ("base_url", "model", "bin", "model_dir", "cache_dir"),
        "gpu_guard": ("command", "job_type", "vram_mb", "est_min", "no_wait"),
        "eval": ("framework", "langfuse_host", "thresholds", "seed"),
    }
    rename = {
        ("loader", "name"): "loader",
        ("loader", "python"): "loader_python",
        ("embed", "model"): "embed_model",
        ("embed", "fallback_model"): "embed_fallback_model",
        ("embed", "device"): "embed_device",
        ("embed", "runtime"): "embed_runtime",
        ("store", "backend"): "vector_backend",
        ("rerank", "model"): "rerank_model",
        ("rerank", "runtime"): "rerank_runtime",
        ("generation", "model"): "gen_model",
        ("generation", "backend"): "inference_backend",
        ("colibri", "base_url"): "colibri_base_url",
        ("colibri", "model"): "colibri_model",
        ("colibri", "bin"): "colibri_bin",
        ("colibri", "model_dir"): "colibri_model_dir",
        ("colibri", "cache_dir"): "colibri_cache_dir",
        ("gpu_guard", "command"): "gpu_guard_cmd",
        ("gpu_guard", "job_type"): "gpu_guard_job_type",
        ("gpu_guard", "vram_mb"): "gpu_guard_vram_mb",
        ("gpu_guard", "est_min"): "gpu_guard_est_min",
        ("gpu_guard", "no_wait"): "gpu_guard_no_wait",
        ("eval", "framework"): "eval_framework",
        ("eval", "thresholds"): "eval_thresholds",
    }
    for section, keys in sections.items():
        raw = payload.get(section)
        if not isinstance(raw, dict):
            continue
        for key in keys:
            if key not in raw:
                continue
            flat[rename.get((section, key), key)] = raw[key]
    if "data_root" in payload:
        flat["data_root"] = payload["data_root"]
    return flat


def _path_list(environ: Mapping[str, str], env_key: str, file_value: object) -> tuple[Path, ...]:
    if env_key in environ:
        raw = str(environ.get(env_key) or "").strip()
        if not raw:
            return ()
        return tuple(_expand(part) for part in raw.split(os.pathsep) if part.strip())
    if file_value is None:
        return ()
    if isinstance(file_value, str):
        text = file_value.strip()
        return (_expand(text),) if text else ()
    if isinstance(file_value, (list, tuple)):
        paths: list[Path] = []
        for item in file_value:
            if not isinstance(item, str) or not item.strip():
                raise KnowledgeConfigError(f"{env_key} entries must be paths")
            paths.append(_expand(item))
        return tuple(paths)
    raise KnowledgeConfigError(f"{env_key} must be a path or a list of paths")


def _override(environ: Mapping[str, str], key: str, file_value: str, default: str) -> str:
    if key in environ:
        return str(environ.get(key) or "").strip()
    if file_value:
        return file_value
    return default


def _file_text(values: Mapping[str, object], key: str) -> str:
    raw = values.get(key)
    if raw is None:
        return ""
    if isinstance(raw, bool):
        return "true" if raw else "false"
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        if isinstance(raw, float) and not raw.is_integer():
            return str(raw)
        return str(int(raw)) if isinstance(raw, float) else str(raw)
    if isinstance(raw, str):
        return raw.strip()
    return ""


def _present(environ: Mapping[str, str], key: str) -> str:
    if key not in environ:
        return ""
    return str(environ.get(key) or "").strip()


def _first_path(*values: str) -> Path | None:
    for value in values:
        if value:
            return _expand(value)
    return None


def _expand(value: str) -> Path:
    return Path(value).expanduser().resolve()


def _choice(value: str, *, allowed: frozenset[str], label: str) -> str:
    text = value.strip().lower()
    if text not in allowed:
        raise KnowledgeConfigError(f"{label} is not supported")
    return text


def _positive(value: str, *, label: str) -> int:
    number = _integer(value, label=label)
    if number < 1:
        raise KnowledgeConfigError(f"{label} must be a positive integer")
    return number


def _nonnegative(value: str, *, label: str) -> int:
    number = _integer(value, label=label)
    if number < 0:
        raise KnowledgeConfigError(f"{label} must be zero or a positive integer")
    return number


def _integer(value: str, *, label: str) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError) as exc:
        raise KnowledgeConfigError(f"{label} must be an integer") from exc


def _bool_value(value: str, *, label: str) -> bool:
    text = str(value).strip().lower()
    if text in _TRUE:
        return True
    if text in _FALSE:
        return False
    raise KnowledgeConfigError(f"{label} must be true or false")


def _secret(value: str) -> str:
    """Keep a DSN for later backends without checking it by printing it."""

    return value.strip()


def _ollama_url(environ: Mapping[str, str], file_values: Mapping[str, object]) -> str:
    if "AIE_OLLAMA_BASE_URL" in environ:
        return str(environ.get("AIE_OLLAMA_BASE_URL") or "").strip()
    legacy = _present(environ, "OLLAMA_BASE_URL")
    if legacy:
        return legacy
    return _file_text(file_values, "ollama_base_url") or DEFAULT_OLLAMA_URL


def _validate_http_url(value: str, *, label: str) -> None:
    from urllib.parse import urlparse

    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise KnowledgeConfigError(f"{label} must be an http or https URL")
    if parsed.username or parsed.password:
        raise KnowledgeConfigError(f"{label} must not include credentials")
