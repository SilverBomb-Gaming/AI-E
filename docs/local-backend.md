# Local studio backend

`/studio` keeps its Pro Studio layout and adds a portable local backend: a bot roster, team chat, and a single-job production runner. Nothing in this layer hardcodes a drive letter, a machine name, or a GPU model. Local tools run only as programs the user installed.

## Where state lives

Resolution order:

1. `AIE_STUDIO_DATA_DIR` when it is set
2. `~/.aie-studio` when that directory can be created and written
3. a repo-local `.aie-studio` directory
4. the system temp directory on hosted previews where home and the repo are not writable

Files:

| File | Contents |
| --- | --- |
| `studio-bots.json` | Bot roster |
| `studio-state.json` | Per-bot threads, Team Chat, FIFO jobs, watch-list outputs, processed-file fingerprints, settings |
| `inbox/<module>/` | Default watch folders, stored as relative paths |
| `outputs/<module>/` | Worker previews and manifests |

Original media stays where the user put it. Workers write only under `outputs/`.

## Demo and hosted previews

`AIE_STUDIO_FORCE_DEMO=1`, `AIE_FORCE_DEMO=1`, or `VERCEL=1` turns on demo behavior:

- Bot replies are deterministic. Ollama is not called.
- ffmpeg, ffprobe, and Blender are not launched.
- Workers still record a dry-run manifest and can place a pending Watch List item so the workstation stays usable.

The public spine `POST /api/chat` is unchanged unless the body includes `studio.botId`.

## Bot teams

`GET /api/studio/bots` seeds six built-in bots the first time it runs: AI-E Coordinator, Video Bot, Music Bot, Image Bot, 3D / BABYLON Bot, and GitHub Scout.

Each bot stores `id`, `name`, `role`, `module` (`coordinator | video | music | image | 3d | research | custom`), `systemPrompt`, `model` (`auto` or an Ollama model name), `allowedWatchFolderIds`, `enabled`, `status` (`idle | working | waiting | paused | error`), and `builtIn`.

`POST /api/studio/bots` creates a custom bot. `PUT /api/studio/bots/[id]` edits any bot, including built-ins. `DELETE /api/studio/bots/[id]` deletes custom bots and returns 409 for built-ins.

The Bot Team section in the sidebar and the mobile nav drawer has **+ New Bot** and **Manage Bot**. The builder edits name, role, system prompt, model, module, enabled, and allowed watch folders.

## Team chat and delegation

Per-bot transcripts and the shared Team Chat feed live in `studio-state.json`.

- `POST /api/chat` with `studio.botId` speaks as that bot.
- `GET /api/studio/team-chat` and `POST /api/studio/team-chat` read and post the shared feed.

When AI-E Coordinator or Team Chat receives a request such as “run video pass on …”, “queue a thumbnail …”, or the **Delegate Job** action, the coordinator:

1. Picks the enabled specialist for that module (built-in preferred, otherwise a custom bot with the same module or a named custom bot).
2. Writes a `handoff` entry on Team Chat.
3. Sets the specialist to `waiting` (or `paused` in Game Mode).
4. Enqueues a FIFO job.

While the job runs the specialist is `working`. When it finishes the specialist returns to `idle`, or `error` if the worker failed.

If Ollama is running and demo mode is off, each bot calls `POST {base}/api/chat` with its own `systemPrompt`. `model: "auto"` uses Settings’ Ollama model, then the first model Ollama reports. The base URL is Settings, then `OLLAMA_BASE_URL`, then `http://127.0.0.1:11434`. If Ollama is down, or demo mode is on, the reply is deterministic and does not claim that a file changed.

## Workers

Adapters live in `web/lib/studio/workers/` and implement `StudioWorkerAdapter`: `id`, `module`, `label`, `checkAvailability()`, `execute(job, context)`.

| Adapter | Local tool | What a real pass does |
| --- | --- | --- |
| `video` | `ffmpeg` / `ffprobe` on `PATH` or a configured path | Probe duration and size, write an 8-second preview and a thumbnail under `outputs/video/` |
| `image` | Node file tools; optional `ffmpeg` when a still is wider than 1280 | Read header metadata and copy a preview under `outputs/image/` |
| `music` | `ffmpeg` / `ffprobe` | Probe audio metadata into `outputs/music/` |
| `3d` | `blender --version`, and a background inspect for `.blend` files | Write an inspect note under `outputs/3d/` without saving the scene |
| `research`, `custom` | none | Write a local note |

`GET /api/studio/workers` reports ffmpeg, Blender, Ollama, and GPU. A missing ffmpeg result says `ffmpeg not detected` and the video adapter dry-runs instead of failing the queue. AI-E does not bundle ffmpeg, Blender, Ollama, or model weights.

GPU name comes from `nvidia-smi` when that tool exists. Otherwise the label is `Local GPU`.

## Constant Production

`GET /api/studio/production` returns settings, the FIFO queue, and Watch List outputs. `POST /api/studio/production` accepts:

| `action` | Effect |
| --- | --- |
| `set` | Toggle `constantProduction` and `performanceMode` (`ai` or `game`) |
| `settings` | Save Ollama model, GPU guard URL, binary paths, and watch-folder paths |
| `scan` | Enqueue new files from enabled watch folders |
| `enqueue-test` | Queue a worker test for a module |
| `pump` | Run the next queued job when production is on and mode is AI |

The runner is single-concurrency: one heavy job at a time. Files are deduped by resolved path, mtime, and size. A changed file can be queued again. Completed outputs are appended to the Watch List as `pending` so Approve and Revise still apply.

**Game Mode** stops new jobs immediately. The status pill and the queue toggle read `GAME MODE • PAUSED`. The queue is kept. Switching back to **AI Mode** resumes the FIFO.

If `gpuGuardUrl` is set, the runner performs a read-only GET before a heavy job. A JSON body with `"busy": true` or `"status": "busy"` leaves the job queued and tries again later. An unreachable guard does not block the machine.

The queue header shows **Auto-Run** or **Paused**, plus **Workers**. Every autopilot workspace can queue a worker test. Watch-folder paths default to `inbox/video`, `inbox/image`, `inbox/music`, and `inbox/3d` inside the data directory. Absolute paths are allowed only when the user types them; the app does not ship any.

## Checks

From `web/`:

```bash
npm test
npx tsc --noEmit
npx eslint . --max-warnings=0
```
