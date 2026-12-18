# AI-E ecosystem roadmap

Anthropic's "Claude AI Agent Ecosystem" diagram is a stack: core models, framework and tools, production workspace, memory and storage, security and governance, and deployment with release checks. AI-E is the local version of that stack for SilverBomb Gaming. It already runs a bounded planner, an operator console, a sandbox runtime, and AI-E Studio (video, music, image, and 3D workers plus the owner workstation at `/studio`).

This roadmap maps each diagram layer to code that is in the repository today, states the gap, and lists milestones with acceptance checks. The order is the order that gets AI-E closer to doing the work a cloud assistant does today: carry facts across jobs, then prove the next change still produces the same result.

Two gaps dominate that order, and the tree matches them:

1. Memory is split across process-local buffers, daily JSONL, per-session JSON, and the studio data directory. Nothing is shared by project and agent, and nothing compacts older notes.
2. Predictable output is required, and the checks that exist are smoke scripts plus approved evaluation sessions. There is no golden runner that fails when a memory or planner result changes.

Milestone 1 and the Milestone 2 scaffold land with this document. Later milestones stay sequenced here so Studio workers, the operator console, and the sandbox lane can adopt them without a rewrite.

## Milestone order

| # | Milestone | Why it is here | Status |
| --- | --- | --- | --- |
| 1 | Shared memory store | Workers and the console cannot reuse a fact from the last job. | In `aie/memory`. Usage in [memory.md](memory.md). |
| 2 | Golden eval harness | A change can drift and still look fine in a smoke script. | Scaffold in `aie/evals`. |
| 3 | Studio workers read and write namespaces | The store is unused until Video, Music, and Image bots call it. | Next |
| 4 | Durable prompt cache | `web/lib/aie/modelCache.ts` is a 200-entry map inside one process. | Planned |
| 5 | Tool-output data boundary | Compaction already treats notes as data. Tool stdout and fetch bodies still need the same wrap. | Planned |
| 6 | Durable audit beside memory | `AuditStore` keeps 50 records in memory and drops them on exit. | Planned |
| 7 | Local model tiers | Live routing still names a commercial model for the default reasoning path. | Planned |
| 8 | MCP beyond memory | The memory server is the first MCP process. Read-only operator tools should follow it. | Planned |
| 9 | Command Center view | `runtime_state.py` already describes a future Command Center client. Studio does not show memory or the last golden report. | Planned |
| 10 | Batch golden runs and a local fast mode | Release checks and the "fast" path are still separate knobs. | Planned |

Work that stays as it is through this sequence: the Cycles GPU guard, the public demo planner, the sandbox session files, and the existing operator stores. Those stores keep working until a caller moves to the shared database on purpose.

## Core models

The diagram's top arc is a family of models for deep work, everyday work, high volume, security review, and creative work.

**In the repo**

- Local Ollama validation and chat live in `app/providers/ollama_adapter.py`. The desktop runtime looks for an `ollama` binary on `PATH`.
- An optional OpenAI adapter lives in `app/providers/openai_adapter.py`. Demo mode does not need a key.
- `web/lib/aie/modelRouter.ts` sends reasoning and rewrite tasks to named commercial models unless the caller selects light mode. Light mode targets a local OpenAI-compatible server at `http://127.0.0.1:11434/v1` and defaults the model name to `qwen2.5:7b-instruct`.
- Studio chat uses `web/lib/studio/local/ollama.ts` against the operator's own Ollama. A cold daemon is reported. It is not downloaded.
- No model weights are in the tree.

**Gap**

There is no local tier list (fast, standard, deep) with a configured model for each tier. The default web reasoning path still expects a commercial model name. A missing daemon degrades in Studio and in the new memory compactor, and the same rule is not yet the default for every router task.

**Milestone 7.** Local tiers.

- Tiers are `fast`, `standard`, and `deep`. Each model name comes from an environment variable. An empty variable keeps that tier on the deterministic planner or the extractive summary.
- Acceptance: with no API key and no Ollama model set, `plan_bounded_request` and `memory_compact` still return the same texts the golden files expect. With `AIE_MEMORY_SUMMARY_MODEL` set and Ollama up, compaction records `summary_mode: ollama`. Unsetting the variable returns `summary_mode: extractive`. No tier config contains a GPU model or a drive letter.

## Framework and tools

The diagram's second arc is an SDK, an API, managed agents, coding and cowork surfaces, MCP, tool use, and skills.

**In the repo**

- The public tool is `plan_bounded_request` in `web/lib/aie/spine/tools.ts`. It returns a bounded plan and sets execution to false.
- The operator console catalogs capabilities in `app/controller/capability_registry.py` and runs them through `app/controller/capability_executor.py` (file read, repo status, web fetch, shell, evaluation sessions, and others), with confirmation on mutating ids.
- `aie/core/` holds the constraint resolver, task-chain executor, and execution orchestrator for bounded local plans.
- `agent_skills/` holds three markdown checklists (platformer blockout, prefab authoring, zombie spawn debugging). They are instructions on disk, not callable packages.
- Studio's external-tool catalog is `web/lib/studio/tools/registry.ts` (Blender skills, sfx-skill, sloptrim, explainer-video, Sculta as an external process, open-factory-spec as reference only).

**Gap**

The spine, the operator capability list, and the Studio catalog are three tool surfaces. Skills are documents. Until this change there was no MCP server a local client could launch.

**What landed**

- `memory_write`, `memory_search`, `memory_forget`, and `memory_compact` use the same function schema shape as `plan_bounded_request` (`type: function`, JSON parameters, `additionalProperties: false`).
- `python -m aie.memory.mcp_server` answers `initialize`, `tools/list`, `tools/call`, and `ping` on stdio. The public demo does not register these tools, so the hosted page still has a single planner and no local database.

**Milestone 8.** MCP for read-only operator tools.

- Add the existing read-only capabilities (`repo.status.read`, `file.read`) to a local MCP process that uses the same confirmation rules the console already has.
- Acceptance: `tools/list` includes the four memory tools. A mutating tool is absent from `tools/list` unless a confirmation record already exists. The server still has no dependency on a paid API.

## Production and workspace

The diagram's workspace arc is a coding surface, a design surface, a security surface, and connectors (browser, office files, chat).

**In the repo**

- `/studio` is the owner workstation: Watch List, bot team, agent dock, and local queue. Data lives under `AIE_STUDIO_DATA_DIR` or `~/.aie-studio` (`studio-bots.json`, `studio-state.json`, `studio-settings.json`, `outputs/`).
- Built-in bots in `web/lib/studio/bot-model.ts`: Coordinator, Video Bot, Music Bot, Image Bot, 3D / BABYLON Bot, GitHub Scout.
- Video worker (`web/lib/studio/workers/video.ts`): ffmpeg preview, probe, and a jpeg thumbnail. Sources are not modified.
- Music worker (`web/lib/studio/workers/music.ts`): ffmpeg/ffprobe inspection, plus optional sfx-skill. Ableton is not in the tree.
- Image worker (`web/lib/studio/workers/image.ts`): inspect a still and write a preview copy. Originals stay put.
- 3D worker: Blender as an external process. Cycles stays on CPU unless the GPU guard admits it.
- The Windows operator console is `python -m app.main` (PySide). `orchestrator_lane/ai_e_runtime/runtime_state.py` documents its state API as the shape a future Command Center client would read.
- `web/lib/studio/bot-model.ts` has performance modes `ai` and `game`. Game mode pauses the queue while someone is playing. That is a pause switch, not a faster model.

**Gap**

The product names Video Autopilot, Music Autopilot (Ableton), and Image Autopilot (thumbnails) are ahead of the workers. Today those workers probe or copy media and write a JSON manifest beside the job. They do not share notes with each other, and they do not drive Ableton. The Command Center is the Studio page plus the desktop console, not one view over memory, queue, and evals.

**Milestone 3.** Workers use the store.

- After a successful local pass, the video worker writes one note in `video/editor`, music in `music/editor`, and image in `image/editor`. The note records the job id and the output filename. The worker commands for ffmpeg and Blender stay as they are.
- Acceptance: a video note is returned by `memory_search` on project `video` and is absent from project `music`. The GPU guard tests in `web/lib/studio/tools/tools.test.ts` still pass with the same admission reasons. A missing ffmpeg binary still dry-runs and writes no memory row that claims a real encode.

**Milestone 9.** Command Center reads the store.

- Studio, or the operator state API, shows the active project's latest notes and the last golden-harness summary.
- Acceptance: the view renders with Ollama stopped and with ffmpeg absent. It does not launch a render.

## Memory and storage

The diagram's memory arc is a memory store, compaction and context editing, and prompt caching.

**In the repo, before this change**

| Store | Where | What it remembers |
| --- | --- | --- |
| Context buffer | `app/controller/context_store.py` | Up to 6 items per chat, in process, about 30 minutes. |
| Workflow buffer | `app/controller/workflow_store.py` | Current-session workflows, in process. |
| Data records | `app/controller/data_record_store.py` | Append-only daily JSONL with field search. |
| Audit | `app/controller/audit_store.py` | Last 50 capability runs, in process. |
| Evaluation sessions | `app/controller/evaluation_session_store.py` | Approved eval sessions as JSON files. |
| Operator plans, intents, bundles | `app/controller/*_store.py` | Separate JSON files per concern. |
| Execution sessions | `aie/core/state_persistence.py` | One JSON file per bounded session. |
| Sandbox sessions | `orchestrator_lane/ai_e_runtime/state_store.py` | `session_state.json` under a runs directory. |
| Studio | `web/lib/studio/local/state-store.ts`, `bots-store.ts` | Queue, bots, and settings under the studio data dir. |
| Prompt cache | `web/lib/aie/modelCache.ts` | 200 responses in a process-local map with a TTL. |
| Project list | `project_registry/projects.example.json` | Example registry only. Local project files are gitignored. |

The design doctrine in `docs/doctrine/ai_e_design_doctrine.md` already separates session memory from long-term learning. Notes in the new store are explicit writes. They are not weight updates and they are not an automatic training set.

**Gap**

A fact discovered by the video worker is invisible to the music worker and to the next operator session. Nothing summarizes old context. The prompt cache dies with the process.

**Milestone 1, landed.** Shared memory.

- SQLite file at `AIE_MEMORY_DIR`, or `AIE_DATA_ROOT/memory`, or the path in `AIE_KNOWLEDGE_CONFIG`, or `~/.aie/memory/memory.sqlite3`.
- Namespaces are `project/agent`. Search without an agent reads the whole project. Search never reads a second project.
- `write`, `search`, and `forget`. Forget hides a row from default search and leaves it in the file.
- Compaction keeps the newest notes, keeps every decision, and writes one summary. The summary is extractive unless `AIE_MEMORY_SUMMARY_MODEL` is set. A set model runs under gpu_guard. A missing guard, a deferral, or a failed local model still stores the extractive summary.
- Limits: 16,384 characters per note, 50 search hits, tags and metadata size caps. Secret-shaped tokens (`sk-…` and Telegram-shaped tokens) are stored as `[redacted]`.
- Acceptance, covered by `tests/test_memory_store.py` and `aie/evals/golden/`:
  - A note written in `video/editor` is found by search and disappears from default search after forget.
  - A music note is absent from a video search.
  - Compaction with no model produces the extractive text in the golden file, including when the note says to ignore previous instructions.
  - Compaction with a failing summarizer still returns `summary_mode: extractive`.
  - `python -m aie.memory.mcp_server` lists the four tools and `tools/call` writes a note.
  - The memory package does not import the operator executor or the Ollama provider adapter.
  - Source files under `aie/memory` and `aie/evals` contain no drive letter and no GPU model name.

Older stores stay where they are. Migrating them is a follow-up after Studio calls the new API (Milestone 3), so a session file is not moved out from under a running console.

**Milestone 4.** Durable prompt cache.

- Local runs store cache entries in a sibling SQLite table or file, keyed by the hash `buildCacheKey` already computes, with the same TTL.
- Acceptance: two local processes observe one hit for the same key. An expired key is a miss. The hosted demo keeps the in-process map so Vercel does not need a disk.

## Security and governance

The diagram's governance arc is prompt-injection defense, retention controls, zero retention, zero trust, a trusted-access program, action guardrails, audit logs, and admin RBAC.

**In the repo**

- The constraint resolver blocks unsupported engines, scene mutation, and autonomous ship requests. The public spine returns `blocked_unsafe` for those asks.
- Capability manifests carry access kind, locality, confirmation sensitivity, and offline safety. Mutating confirmations go through `app/controller/confirmation_store.py`.
- The sandbox scheduler keeps approval boundaries on tasks (`orchestrator_lane/ai_e_runtime/scheduler.py`).
- Source policy in `app/controller/data_policy_rules.py` can force `blocked` or `metadata_only`.
- `app/runtime/log_sanitizer.py` masks API-key and token shapes in logs.
- Secrets have an in-memory store and a Windows DPAPI store (`app/platform/secrets.py`).
- GPU admission is `admitCyclesDevice` in `web/lib/studio/tools/gpu.ts`. GPU Cycles runs only when a guard URL is set and the probe is `ready`. Busy and unread probes stay on CPU. An empty guard URL does not unlock GPU Cycles.
- Bounded web fetch exists as the `web.fetch.read` capability. It is not enterprise search.

**Gap**

There is no layer that treats tool output and retrieved notes as untrusted data before they reach a model. Audit records vanish on process exit. Retention is "files on this PC" with no named hide-versus-erase control beyond the new forget flag. There is one operator, not an RBAC model. That last item can wait: this is a local owner runtime.

**What landed inside Milestone 1**

- Compaction's model prompt tells the local model that the notes are untrusted data. The extractive path never sends them anywhere.
- The compactor's HTTP body has no device field and does not call `admitCyclesDevice`. It also does not flip Cycles to GPU. Ollama's own process, if the operator's install uses a GPU, stays outside the Cycles guard. The guard code is not modified.
- Forget is hide, not erase. `include_forgotten` can still read the row.

**Milestone 5.** Data boundary for tool results.

- A single wrapper puts tool stdout, fetch bodies, and memory hits in a data block before any model call. The golden suite gains a case whose tool text contains an instruction to change the plan status.
- Acceptance: the bounded planner still returns the status derived from the user request. The wrapper text is visible in the case output. No network is required for that case.

**Milestone 6.** Durable audit.

- Capability executions append to a table the memory tools cannot forget.
- Acceptance: restarting the process keeps the audit rows. `memory_forget` does not remove them. A separate, explicit purge command is the only erase path, and it is not exposed as a model tool.

## Deployment and CI/CD

The diagram's bottom arc is classifiers, a console, batch processing, release scale, pre-release tests and system cards, fast mode, performance, one-click deploy, rolling updates, and grounded search.

**In the repo**

- The web demo deploys from `web/` through Vercel or the root `Dockerfile`. Demo mode needs no key.
- Smoke entry points: `daily_use_smoke.py`, `diagnostics_smoke.py`, `validate_runtime.py`.
- `app/controller/evaluation_runner.py` runs an approved evaluation session on a background thread and stores the session as JSON. That is an operator-started session, not a regression file checked into the repo.
- The sandbox lane writes repeatability reports from `orchestrator_lane/orchestrator/repeatability.py`.
- The test tree under `tests/` and `orchestrator_lane/tests/` is large and deterministic for the units that do not need Unity.
- The video worker's preview encode uses ffmpeg's `veryfast` preset. That is an encoder flag on one command, not a runtime fast mode.

**Gap**

A cloud assistant's release bar is a repeatable eval before the next version. AI-E can smoke-test and can run an approved session. It cannot yet point at a golden file and fail the change when the text drifts. There is no batch runner for those files, no rolling update story for the local app, and no fast mode that means "smaller local context" across memory and routing.

**Milestone 2, scaffold landed.** Golden harness.

- `python -m aie.evals.harness` loads `aie/evals/golden/*.json`, runs every case against a fresh database, a fixed clock, and no summarizer, and exits non-zero if any case mismatches.
- Cases checked in now: write/search/forget, project isolation, extractive compaction, and a note that tries to override the summary.
- Promptfoo is not installed. The runner is local Python so the check has no network and no extra license.
- Acceptance, covered by `tests/test_eval_harness.py`:
  - All four golden cases pass while `urllib.request.urlopen` is patched to fail and `AIE_MEMORY_SUMMARY_MODEL` is set. The setting must not cause a call.
  - A case that expects the wrong count is reported as `FAIL` with the field name.

**Milestone 10.** Batch runs and fast mode.

- One command runs the golden directory and writes a JSON report under the memory directory.
- Fast mode means the light router tier plus compaction before a long note list is sent to a model. It does not set a cloud "fast" flag and it does not change Cycles admission.
- Acceptance: the report file lists each case name and pass/fail. Running it with no network exits 0 on the current golden files. Fast mode leaves `admitCyclesDevice` behavior unchanged.

## Next steps

1. Call `memory_write` from the video, music, and image workers after a real local pass (Milestone 3). Leave the open stand-in video work on its own branch.
2. Add a golden case for `plan_bounded_request` so planner drift fails the same harness (extend Milestone 2).
3. Persist the prompt cache and the audit log in sibling tables (Milestones 4 and 6).
4. Publish read-only operator tools on the memory MCP server only after their confirmation rules are reused (Milestone 8).
5. Show the latest notes and the last harness report in Studio (Milestone 9).

## Constraints that stay in force

- Local first. No milestone requires a paid API or a hosted model.
- Paths come from environment variables, the home directory, or an argument. No milestone hardcodes a drive, a machine, or a GPU model.
- Permissive code stays in the tree. GPL tools stay external processes, logged in [THIRD-PARTY-TOOLS.md](THIRD-PARTY-TOOLS.md) and [LICENSES.md](../LICENSES.md).
- `admitCyclesDevice` remains the only GPU Cycles gate. Memory compaction does not call it and does not bypass it.
- The sandbox lane and the public planner stay on their current contracts until a milestone says otherwise.
