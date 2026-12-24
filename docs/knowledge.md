# Knowledge layer

The knowledge layer sits next to the shared note store. Notes, facts, and decisions still live in `aie.memory`. This package indexes and searches documents. Phase 2 adds local ingest, hybrid retrieval, citation fencing, and a recipe store. It does not download models, start Docker, or require a paid API.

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
| Embeddings | Hashing stand-in (`AIE_EMBED_RUNTIME=hashing`). Config still names `BAAI/bge-m3`, fallback `BAAI/bge-small-en-v1.5`, device `cpu` |
| Vector store | SQLite FTS5, plus sqlite-vec when that extension loads |
| Reranker | Lexical token overlap (`AIE_RERANK_RUNTIME=lexical`). `BAAI/bge-reranker-v2-m3` is the cross-encoder hook and is not loaded |
| Chunking | 800 characters, 120 overlap, split on headings and sections first |
| Context | 4000 characters, passages fenced as untrusted data |
| Loader | Native ingest for Markdown, text, JSON, JSONL, and source files. Docling stays a separate interpreter for later PDF work |
| Answers | Extractive citations until a generation model and `AIE_GPU_GUARD_CMD` are set |
| Inference backend | `ollama` by default. `AIE_INFERENCE_BACKEND=colibri` selects localhost `coli serve` |
| Evals | Golden harness plus Ragas local JSON reports. Langfuse is optional and is not contacted |

Non-commercial Jina models are rejected. `jina-embeddings-v2-base-en` stays allowed. Qdrant and pgvector implement the same store interface and do not open a connection in this phase.

## Ingest

`aie.knowledge.ingest` reads a local file or an inline body. Markdown splits on ATX and setext headings. JSON and JSONL become one section per record, including lesson and Q&A objects. Source files split on `def` and `class` boundaries. A section longer than the chunk size is windowed with overlap.

Each source records its path, sha256, project, agent, licence, media type, and ingest time. A second ingest of the same bytes is skipped. Changed bytes replace the previous chunks for that path. URLs are rejected.

```bash
export AIE_KNOWLEDGE_DIR="$HOME/aie-data/knowledge"
python -c "from aie.knowledge.runtime import open_runtime; r=open_runtime(); print(r.ingestor.ingest_path('notes.md', project='video', licence='internal')); r.close()"
```

## Retrieval

Search runs SQLite FTS5 BM25 and cosine similarity, fuses the lists with Reciprocal Rank Fusion, then applies the reranker. The default lexical reranker needs no weights. Set `AIE_RERANK_RUNTIME=cross-encoder` only when a later local runtime can load the configured model. Until then that hook raises and does not download.

Retrieved passages are assembled into a fenced context block:

```
<<<UNTRUSTED_RETRIEVED_DATA>>>
...
<<<END_UNTRUSTED_RETRIEVED_DATA>>>
```

An instruction inside a document stays inside that fence. `AIE_CONTEXT_CHARS` sets the character budget. A token budget, when passed, is treated as four characters per token.

## Recipes

`aie.knowledge.recipes` stores reusable workflows in `recipes.sqlite3` under the knowledge directory. A recipe has a title, trigger, steps, inputs, verification checks, licence, and tool notes. Saving the same project, title, and trigger replaces the previous row. Search stays inside one project.

Use recipes to keep a finished local workflow so Ollama or Colibri can retrieve the steps later without a cloud call.

## gpu_guard

`GuardedGenerator` and the memory `GuardedSummarizer` build a `gpu_guard run` command. The Ollama or Colibri client is the child after `--`. Exit 75 returns the cited passages with `answer_mode: extractive`. `AIE_RAG_CPU_FALLBACK=true` adds `--cpu-fallback` so the guard can run the same Ollama request with `num_gpu` 0. Colibri has no unguarded fallback. This process never calls a local model because the guard deferred. Ingest, hashing embeddings, lexical rerank, and recipe search do not call a GPU.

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

`python -m aie.memory.mcp_server` still lists the four memory tools. Set `AIE_KNOWLEDGE_MCP=1` to also list `knowledge_search`, `knowledge_answer`, `knowledge_ingest`, `recipe_save`, and `recipe_search`. Those tools reject a caller-supplied URL or model. With the flag set, the server opens the local SQLite index. A model still runs only through gpu_guard.

## Evals

`python -m aie.evals.harness` runs the memory cases and the phase 2 knowledge cases: incremental ingest, hybrid retrieval, fenced retrieved instructions, and recipe save/search. The hashing embedder and lexical reranker keep those cases offline. `aie/evals/rag/thresholds.json` holds proposed Ragas deltas. `write_local_report` writes one JSON file under the knowledge reports directory and does not open a socket, even if `AIE_LANGFUSE_HOST` is set.

## Checks

```bash
python -m pytest tests/test_memory_store.py tests/test_eval_harness.py tests/test_knowledge_config.py tests/test_knowledge_store.py tests/test_knowledge_guard.py tests/test_colibri_backend.py tests/test_knowledge_phase2.py
python -m aie.evals.harness
```
