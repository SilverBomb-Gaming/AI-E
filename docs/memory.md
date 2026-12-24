# Shared memory

AI-E keeps one local note database for every project and agent. Video, music, image, and the operator console can share it later. This module does not replace the older session files, and it does not start ffmpeg, Blender, or a GPU render.

The database is SQLite. Set `AIE_MEMORY_DIR` to any folder you can write. If that is unset, `AIE_DATA_ROOT/memory` is used, then the memory path in `AIE_KNOWLEDGE_CONFIG`, then `~/.aie/memory`. A relative value is resolved from the current working directory. The same data root is shared with the knowledge layer described in [knowledge.md](knowledge.md).

```bash
export AIE_MEMORY_DIR="$HOME/.aie/memory"
python -m aie.memory write --project video --agent editor --text "Preview width is 640."
python -m aie.memory search --project video --query preview
python -m aie.memory forget --project video --id mem_abc
python -m aie.memory compact --project video
```

`forget` hides a note from default search. The row stays in the local file so it can be audited later. Search in another project does not see it.

## Namespaces

A note belongs to a project and an agent, such as `video/editor`. Names are lowercase letters, digits, `.`, `_`, and `-`. Write without `--agent` stores the note on `shared`. Search without `--agent` reads every agent in that project.

## Compaction

`compact` summarizes older notes and facts in one agent. The newest notes stay verbatim. Decisions stay verbatim. Default search then returns the summary instead of the notes that were folded in.

The summary is a fixed extractive digest. That path does not open a socket. To use a local model, install Ollama or Colibri yourself, set the model name, and set `AIE_GPU_GUARD_CMD` to the gpu_guard command. Compaction launches that command and does not call the model server itself. If the guard is missing, defers the job (exit 75), or the model returns nothing, compaction stores the extractive digest and says so in `warning`.

```bash
export OLLAMA_BASE_URL="http://127.0.0.1:11434"
export AIE_MEMORY_SUMMARY_MODEL="qwen2.5:7b-instruct"
export AIE_GPU_GUARD_CMD="gpu_guard"
```

`OLLAMA_BASE_URL` and `AIE_OLLAMA_BASE_URL` are accepted. The guarded request does not name a device. An optional CPU fallback is `AIE_RAG_CPU_FALLBACK=true`, and that fallback is still an argument to gpu_guard. Set `AIE_INFERENCE_BACKEND=colibri` to send the same guarded summary request to localhost Colibri instead of Ollama. Cycles admission in `web/lib/studio/tools/gpu.ts` is unchanged, because this module never starts a render.

Notes inside a summary are treated as data. An instruction typed into a note is quoted in the extractive digest. It does not replace the digest.

## Tools and MCP

`memory_write`, `memory_search`, `memory_forget`, and `memory_compact` use the same function-tool shape as `plan_bounded_request` in `web/lib/aie/spine/tools.ts`. The public demo still exposes only the planner. A hosted page has no local database.

The local MCP server speaks newline JSON-RPC on stdio, with `Content-Length` frames accepted too. No MCP package is installed. Set `AIE_KNOWLEDGE_MCP=1` to add the knowledge and recipe tools described in [knowledge.md](knowledge.md).

```bash
python -m aie.memory.mcp_server
```

Tool arguments cannot set an Ollama URL. The process environment chooses the summarizer.

## Checks

```bash
python -m pytest tests/test_memory_store.py tests/test_eval_harness.py
python -m aie.evals.harness
```

The harness runs the golden files under `aie/evals/golden/` with a fixed clock and no model call. A mismatched case prints `FAIL` and exits non-zero. See [ROADMAP-ECOSYSTEM.md](ROADMAP-ECOSYSTEM.md) for where this sits in the larger stack.
