# AI-E Studio local backend

`/studio` is a local-first workstation. On your own PC it reads the GPU, talks to Ollama, scans the watch folders you configure, and stores review decisions and the job queue on disk. On a hosted preview such as Vercel, the same UI stays up in **Demo** mode and keeps the built-in captures and queue.

The public site at `/` is unchanged.

## Run it

From `web/`:

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:3000/studio`. The top bar shows **Local** when this process is running on a machine, and **Demo** when `VERCEL` is set or `AIE_STUDIO_FORCE_DEMO=1`.

Settings live in a JSON file created on first use:

1. `AIE_STUDIO_DATA_DIR`, if you set it
2. otherwise `~/.aie-studio`
3. otherwise a `.aie-studio` directory in the current working directory
4. otherwise the system temp directory

Nothing in the studio assumes a drive letter, a machine name, or a particular GPU.

## Settings

Open **Studio settings** from the top bar.

- **Watch folders.** Each entry has a label, a path (`~/Videos` or any absolute path), and a module: `video`, `music`, `image`, or `3d`. The scan is read-only, skips hidden names and symlinks, and stops two directories down. Supported files are `.mp4`, `.webm`, `.mov`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.wav`, `.mp3`, and `.glb`.
- **Ollama.** Default base URL is `http://127.0.0.1:11434` (or `OLLAMA_BASE_URL` / `AIE_STUDIO_OLLAMA_URL` the first time the file is created). The model you pick is saved. If you leave it blank, Studio uses the first model reported by `/api/tags`. **Test Ollama and GPU** saves, then checks both. Worker status and the local runtime probe `/api/tags` for up to 8 seconds. A cold response from a running Ollama is often slower than 2 seconds, and the first socket can reset, so a socket failure is tried once more inside that same call. Connection refused still returns immediately.
- **GPU.** Studio runs `nvidia-smi` with a 1500ms timeout and shows the adapter name and utilization it returns. If that command is missing, the meter says **CPU Only**. Demo mode says **Demo GPU**. An optional GPU guard URL is checked with a read-only GET (the origin alone is requested at `/health`). It never sends a job or signals another process.
- **Modules.** Disable video, music, image, or 3D to skip those watch folders.
- **Remote access.** Off by default, so the page on this PC needs no token. Turn it on to require a bearer token for any host that is not loopback. Set `AIE_STUDIO_API_TOKEN` yourself, or let Studio write `studio-api-token` in the data directory (mode `0600` where the platform allows it). Paste that token into **Browser unlock token** on a remote browser so media requests can send the cookie. Loopback requests stay open so the PC UI keeps working. Put the port only on a tailnet or a tunnel you control. The Host header is a convenience for localhost, not a firewall.

`GET /api/studio/health` returns `{ ok, service, runtime, auth }` for a connection check.

## What the API stores

| Route | Role |
| --- | --- |
| `GET` / `PUT /api/studio/settings` | `studio-settings.json` |
| `GET /api/studio/system` | GPU, Ollama, and guard probe |
| `GET /api/studio/snapshot` | One payload for the workstation |
| `POST /api/studio/mode` | `ai` or `game` in `studio-state.json` |
| `GET /api/studio/watchlist` | Configured media, or the demo captures |
| `POST /api/studio/watchlist/decision` | `approved` or `revise` (revise also queues a redo) |
| `GET /api/studio/media?id=` | Streams one allowlisted file, with range requests |
| `GET` / `POST /api/studio/jobs` | Persisted queue |
| `POST /api/studio/session` | Sets an HttpOnly cookie when the bearer token matches |
| `POST /api/chat` | Ollama when the body includes `studio.botId` and a local model answers; otherwise the existing deterministic reply |

Game mode marks queued and running studio jobs `paused` and sets the status pill to `GAME MODE • PAUSED`. It does not signal, kill, or rewrite any process outside this queue. Switching back to AI mode resumes those jobs to the status they had. A running job shows `RUNNING` in the queue and updates the top pill.

Approve and Revise are written to `studio-state.json`, so a reload keeps them. With no watch folders, or on a hosted preview, Watch List stays on the demo captures.

Chat context sent to Ollama is the short studio system prompt plus the recent turns. It does not include folder listings or tokens.

## Remote access

**Tailscale.** Install Tailscale on this PC and on the device you want to use. Run `npm run dev` (or `npm run build && npm start`) and open `http://<tailscale-ip>:3000/studio`. With remote access enabled, unlock the browser with the local token or send `Authorization: Bearer <token>`.

**Cloudflare Tunnel.** Point a tunnel at `http://127.0.0.1:3000`. Use the same bearer token. Prefer a private hostname. Studio does not open an extra public relay of its own.

## Tests

From `web/`:

```bash
npm test
npx tsc --noEmit
npx eslint . --max-warnings=0
```

The suite covers GPU and Ollama parsing, missing-command fallback, settings validation, watch scanning, media path checks, persisted Approve / Revise, game-mode pause, and the bearer token.

## Bot teams and Constant Production

The bot roster is `studio-bots.json` in the same data directory. Built-in bots can be edited. Custom bots can be created, edited, and deleted from **+ New Bot** and **Manage Bot**.

Team Chat and the single-concurrency production queue are stored in `studio-production.json`, separate from the review queue in `studio-state.json`.

- `GET` / `POST /api/studio/bots` and `PUT` / `DELETE /api/studio/bots/[id]`
- `GET` / `POST /api/studio/team-chat`
- `GET /api/studio/workers` reports ffmpeg, Blender, Ollama, the GPU, and optional local tools
- `GET` / `POST /api/studio/tools` reads tool health, saves `studio-tools.json`, and invokes one detected tool
- `POST /api/studio/production` toggles Constant Production, scans watch folders, and runs one queued job at a time

Coordinator and Team Chat messages that ask to run, queue, or review a video, thumbnail, music cue, image, or 3D scene enqueue a real job and post a handoff. Workers call user-installed `ffmpeg`, `ffprobe`, and `blender` as child processes, write previews under `outputs/`, and do not modify source files. Each binary is taken from the Workers setting, then `AIE_FFMPEG_PATH`, `AIE_FFPROBE_PATH`, or `AIE_BLENDER_PATH`, then `PATH`. Missing tools are reported in Worker Status and the job dry-runs. See [local-tools.md](local-tools.md).

Constant Production is **Auto-Run** or **Paused** in the job queue. Game Mode pauses new production jobs and the review queue, and keeps both queues. Completed worker outputs appear on the Watch List as pending review.

## Optional local tools

Workers can also call tools you install yourself: headless Blender skills, a Blender scene audit, procedural sound effects, explainer-video templates, Sculta props, and a sloptrim copy check. Open **Workers** and expand **Optional tools**. A tool that is not installed stays off with a short reason. Paths are environment variables or `studio-tools.json`. Nothing in that list assumes a drive letter or a GPU model.

Cycles renders stay on CPU unless you ask for GPU and the existing GPU guard URL reports ready. The guard is not bypassed and its limits are not raised. Sculta is GPL-3.0-or-later and is only started as an external process. Setup for each tool, including example Windows folders, is in [local-tools.md](local-tools.md). Licenses are in [THIRD-PARTY-TOOLS.md](THIRD-PARTY-TOOLS.md).
