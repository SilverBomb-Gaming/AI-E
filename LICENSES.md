# Licenses

Code that ships in this repository stays on permissive terms. GPL and AGPL programs run only as separate processes and are not imported or copied in. Model weights are not vendored.

## Shared memory and golden checks

`aie/memory` and `aie/evals` add no third-party packages.

| Piece | License | How AI-E uses it |
| --- | --- | --- |
| SQLite, via Python `sqlite3` | Public domain | Local database file under `AIE_MEMORY_DIR`, `AIE_DATA_ROOT/memory`, or `~/.aie/memory`. FTS5 `bm25()` is part of that library. |
| Ollama | MIT | Optional external server on the operator's machine. Not imported and not vendored. HTTP runs only inside a child process launched by gpu_guard, and only when a summary or answer model is set. |
| Colibri (`https://github.com/JustVugg/colibri`) | Apache-2.0 | Optional external process (`coli serve`). Not imported and not vendored. The OpenAI-compatible localhost client runs only as a gpu_guard child when `AIE_INFERENCE_BACKEND=colibri`. |
| GLM-5.2 (`zai-org/GLM-5.2`) | MIT | Optional model weights for Colibri. Not downloaded and not vendored. |
| gpu_guard | Internal SilverBomb code | External process (`gpu_guard run`). AI-E does not import it. Exit 75 means the call was deferred. |
| MCP | Specification only | `python -m aie.memory.mcp_server` speaks JSON-RPC itself. The `mcp` package is not installed. |

Promptfoo is MIT and is not a dependency. The golden runner in `aie/evals` is the in-repo check.

## Knowledge layer (phase 1 and phase 2)

Phase 2 adds in-process ingest, hashing embeddings, lexical rerank, citation fencing, and a recipe store. None of the libraries below are imported. Model weights are not vendored. GPL and AGPL tools, if one is adopted later, run as an external process or container and are not linked into AI-E. Non-commercial models are excluded: `jinaai/jina-embeddings-v3`, `jinaai/jina-embeddings-v5-text-small`, and `jinaai/jina-reranker-v2-base-multilingual` (CC-BY-NC-4.0). `jinaai/jina-embeddings-v4` is unverified and is excluded until its licence is checked. `jinaai/jina-embeddings-v2-base-en` is Apache-2.0 and is allowed if configured.

| Piece | Licence | How phase 2 treats it |
| --- | --- | --- |
| Python `hashlib`, `json`, and `sqlite3` | PSF and public domain | Native Markdown, text, JSON, JSONL, and source ingest. Recipe and chunk indexes stay in local SQLite files. |
| Docling and pypdfium2 | MIT, and BSD-3-Clause / Apache-2.0 for the PDF backend | Separate loader interpreter. Not imported. |
| Unstructured | Apache-2.0 | Alternate loader, same external-process rule. |
| BGE `bge-m3`, `bge-small-en-v1.5`, `bge-reranker-v2-m3` | MIT or Apache-2.0 weights | Config defaults and the cross-encoder hook. Weights are not downloaded. |
| FastEmbed and ONNX Runtime | Apache-2.0 and MIT | Optional later embedding runtime. Not imported. Default runtime is the hashing stand-in. |
| sqlite-vec | MIT OR Apache-2.0 | Loaded into the knowledge SQLite file when installed. Search still works without it. |
| Qdrant and qdrant-client | Apache-2.0 | Later HTTP backend. Not contacted and not imported. |
| pgvector | PostgreSQL licence | Later external database. The Python client is not imported (psycopg is LGPL-3.0-only and is not a dependency). |
| Ragas | Apache-2.0 | Chosen eval library. The golden harness and local JSON reports do not import Ragas. |
| Langfuse | MIT core; `ee/` is a separate enterprise licence | Optional later trace store over HTTP. Not contacted. Do not copy `ee/` code. |
| PyMuPDF | AGPL-3.0 or commercial | Not used. Docling's PDF backend is pypdfium2. |

Checked 2026-12-16 against upstream licence files, PyPI metadata, or Hugging Face model cards. Pin and re-check before any install. See [docs/knowledge.md](docs/knowledge.md).

## Tools already documented

Optional local tools, including Sculta (GPL-3.0-or-later, external process only), are listed in [docs/THIRD-PARTY-TOOLS.md](docs/THIRD-PARTY-TOOLS.md).

## code2video-kit

The builtin plugin `aie/adk/builtin/plugins/code2video-kit` adapts the standalone `nano-code2video` skill from `NVlabs/nanolize` at commit `2b8b148`. That skill is Apache-2.0, `Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES`. The plugin ships the Apache-2.0 `LICENSE` text, a `NOTICE` file, and modification notices on adapted files. The nanolize Slurm harness and CMU mocap BVH assets are not included.

| Piece | License | How AI-E uses it |
| --- | --- | --- |
| NVlabs/nanolize nano-code2video skill | Apache-2.0 | Adapted into the code2video-kit plugin with attribution. |
| Blender | GPL-2.0-or-later | Invoke-only external process. Not bundled. |
| ffmpeg / ffprobe | LGPL or GPL, depending on the build | Invoke-only external process. Not bundled. |
| playwright-core | Apache-2.0 | Optional installed package for the Three.js capture path. Not vendored. |
| Three.js | MIT | Optional installed package. Not vendored. |
| Ollama vision models | Model license varies | Optional loopback critique on `127.0.0.1`. Weights are not downloaded or vendored. |
