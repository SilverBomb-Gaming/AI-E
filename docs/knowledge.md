# Knowledge layer

The knowledge layer sits next to the shared note store. Notes, facts, and decisions still live in `aie.memory`. This package searches documents. Phase 1 is the config, the swappable interfaces, and the gpu_guard path for model calls. It does not download models, start Docker, or build an index of manuals.

## Paths

Set one data root and everything else hangs off it. `AIE_MEMORY_DIR`, `AIE_KNOWLEDGE_DIR`, and `AIE_MODEL_CACHE_DIR` still win when they are set. Relative paths resolve from the working directory. The code does not contain a drive letter.

```bash
export AIE_DATA_ROOT="$HOME/aie-data"
export AIE_KNOWLEDGE_CONFIG="$HOME/aie-data/knowledge.toml"
```

`docs/knowledge.example.toml` shows one workstation layout. Copy it and point `AIE_KNOWLEDGE_CONFIG` at the copy. Loading the package does not create directories and does not change `HF_HOME`. Call `cache_environment` before a later phase downloads weights. That map sets `HF_HOME`, `HUGGINGFACE_HUB_CACHE`, `SENTENCE_TRANSFORMERS_HOME`, and `FASTEMBED_CACHE_PATH`.

## Defaults

| Setting | Default |
| --- | --- |
| Embeddings | `BAAI/bge-m3`, fallback `BAAI/bge-small-en-v1.5`, device `cpu` |
| Vector store | SQLite FTS5, plus sqlite-vec when that extension loads |
| Reranker | `BAAI/bge-reranker-v2-m3` (weights are not loaded in this phase) |
| Loader | Docling, as a separate interpreter, not imported |
| Answers | Extractive citations until a generation model and `AIE_GPU_GUARD_CMD` are set |
| Inference backend | `ollama` by default. `AIE_INFERENCE_BACKEND=colibri` selects localhost `coli serve` |
| Evals | Ragas, local JSON reports. Langfuse is optional and is not contacted |

Non-commercial Jina models are rejected. `jina-embeddings-v2-base-en` stays allowed. Qdrant and pgvector implement the same store interface and do not open a connection in this phase.

## gpu_guard

`GuardedGenerator` and the memory `GuardedSummarizer` build a `gpu_guard run` command. The Ollama or Colibri client is the child after `--`. Exit 75 returns the cited passages with `answer_mode: extractive`. `AIE_RAG_CPU_FALLBACK=true` adds `--cpu-fallback` so the guard can run the same Ollama request with `num_gpu` 0. Colibri has no unguarded fallback. This process never calls a local model because the guard deferred.

Memory compaction uses that summarizer when `AIE_MEMORY_SUMMARY_MODEL` is set. With the variable unset, compaction stays extractive and the golden cases do not change. `memory_search` stays keyword search.

## Local inference backends

Ollama is the default. Colibri (`coli serve`) is a swappable localhost backend for GLM-5.2. AI-E does not vendor Colibri, download GLM-5.2 weights, or start `coli serve`. The operator starts the server, then selects it:

```bash
export AIE_INFERENCE_BACKEND="colibri"
export AIE_COLIBRI_BASE_URL="http://127.0.0.1:8000/v1"
export AIE_COLIBRI_MODEL="glm-5.2-colibri"
export AIE_COLIBRI_BIN="coli"
export AIE_COLIBRI_MODEL_DIR="$HOME/aie-data/colibri/models"
export AIE_COLIBRI_CACHE_DIR="$HOME/aie-data/colibri/cache"
export AIE_GPU_GUARD_CMD="gpu_guard"
```

The Colibri URL must be loopback (`127.0.0.1`, `localhost`, or `::1`). A remote host is rejected. Knowledge answers and memory compaction both send the Colibri child through `gpu_guard`. A missing guard, exit 75, or a failed call keeps cited passages or the extractive summary.

## MCP

`python -m aie.memory.mcp_server` still lists the four memory tools. Set `AIE_KNOWLEDGE_MCP=1` to also list `knowledge_search` and `knowledge_answer`. In this phase those tools reject a caller-supplied URL or model and return an empty local result unless a retriever is attached in process. They do not call a model on their own.

## Evals

`python -m aie.evals.harness` is unchanged. `aie/evals/rag/thresholds.json` holds proposed Ragas deltas. `write_local_report` writes one JSON file under the knowledge reports directory and does not open a socket, even if `AIE_LANGFUSE_HOST` is set.

## Checks

```bash
python -m pytest tests/test_memory_store.py tests/test_eval_harness.py tests/test_knowledge_config.py tests/test_knowledge_store.py tests/test_knowledge_guard.py tests/test_colibri_backend.py
python -m aie.evals.harness
```
