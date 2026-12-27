# AI-E

AI-E turns a messy game-development request into a **bounded, reviewable plan**. It is built to refuse fake completeness: unsupported engines, scene mutation, and autonomous "just ship it" asks are blocked in the open instead of guessed through.

This repository now has a **hosted live demo** you can run in a browser: bounded planning, session memory, hybrid knowledge search, and a mock Agent Development Kit loop. That is the demoable product surface. The Windows operator console, Unity sandbox runtime, and local Studio workstation still exist locally; they are not what the public Vercel page claims to be.

![AI-E public spine after running the planner tool](docs/screenshots/demo-chat.png)

## What the public demo does

The homepage is one live demo of the current architecture. The planner tab is a chat UI backed by `plan_bounded_request`. Memory, Knowledge, and Agent kit run portable session demos of the same contracts with no GPU and no paid API.

That tool is a local Constraint Router slice. It:

- parses a request for engine, platform, and feature
- applies safety rules (no scene mutation, no prefab editing, no build automation, no autonomous execution)
- returns a status, planned steps, missing inputs, and blocks
- **never executes engine work** (`executed: false` on every result)

Demo mode is the default. It works with no API keys. If `OPENAI_API_KEY` is set, the same local planner is still the tool that runs; the model is only used to decide when to call it.

### Recruiter click path

1. Open the deployed site (or `http://127.0.0.1:3000` locally).
2. Click **Plan a Unity third-person controller for a PC prototype**.
3. Confirm a tool card appears for `plan_bounded_request` with status `supported_ready` and `Executed engine work: no`.
4. Click **Make a Godot inventory system** and confirm an honest `unsupported_target` result.
5. Click **Autonomously edit Unity scenes and ship the build** and confirm a `blocked_unsafe` result.

On the hosted Vercel site, older routes such as `/analyze`, `/result`, `/upgrade`, and `/studio` redirect to the live demo. Those local surfaces still run from `npm run dev` on a workstation.

## AI-E Studio

`/studio` is the local Pro Studio Workstation: Watch List review, the bot team, a persistent agent dock, and the local render queue. It is a workstation tool, not part of the hosted Vercel demo. It shares one token set in `web/design-system/` so themes can change without rewriting components. Guide Me, Take Over, and Background are available from the dock. With no API key, chat and Command use the same local `plan_bounded_request` tool as the public planner.

Open [http://127.0.0.1:3000/studio](http://127.0.0.1:3000/studio) after `npm run dev` in `web/`. Tokens, themes, and how to add a workspace or bot are documented in [docs/design-system.md](docs/design-system.md).

Optional local tools (headless Blender skills, procedural sound effects, explainer templates, Sculta props, and a copy-quality check) are detected from config and `PATH`. They are not bundled. Setup and the example Windows folders are in [docs/local-tools.md](docs/local-tools.md). Licenses are in [docs/THIRD-PARTY-TOOLS.md](docs/THIRD-PARTY-TOOLS.md).

**Video Autopilot** can also make a local stand-in preview: Ollama writes a shot plan, a constrained helper script stages proxy characters and a camera move, and Blender renders an mp4. Setup is in [docs/stand-in-video.md](docs/stand-in-video.md).

## Run locally

Requires Node.js 20+.

```bash
cd web
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

Optional checks:

```bash
npm test
npm run lint
npm run build
```

### Environment variables

Copy `web/.env.example` to `web/.env.local`. Nothing in that file is required for demo mode.

| Variable | Required | What it does |
| --- | --- | --- |
| `OPENAI_API_KEY` | No | If set, chat may use a live model to call the planner tool. If unset, demo mode uses the local planner directly. |
| `AIE_FORCE_DEMO` | No | Set to `1` to keep demo mode even when a key is present. |
| `AIE_REASONING_MODEL` | No | Model name for live chat. Defaults to `gpt-4o-mini`. |
| `AIE_ANALYSIS_BACKEND_URL` | No | Optional hosted backend for the older `/analyze` route only. |
| `AIE_STUDIO_DATA_DIR` | No | Portable directory for studio bots, team chat, and worker outputs. Defaults to `~/.aie-studio`. |
| `AIE_STUDIO_FORCE_DEMO` | No | Set to `1` so studio bots stay deterministic and do not launch local ffmpeg or Blender. |
| `OLLAMA_BASE_URL` | No | Base URL for a user-installed Ollama. Defaults to `http://127.0.0.1:11434`. |
| `AIE_BLENDER_PATH` | No | Blender executable for the 3D worker when the Workers blender path is blank. Then `PATH`. |
| `AIE_FFMPEG_PATH` | No | ffmpeg executable for the video and music workers when the Workers ffmpeg path is blank. Then `PATH`. |
| `AIE_FFPROBE_PATH` | No | ffprobe executable when the saved ffprobe path is blank. Otherwise the ffmpeg directory, then `PATH`. |
| `AIE_STANDIN_MODEL` | No | Ollama model for stand-in previews. When unset, Studio uses the Workers Ollama model. |

Do not commit `.env.local` or any secret key.

## Deploy

The public app is the Next.js project in `web/`.

### Vercel (recommended)

1. Import `SilverBomb-Gaming/AI-E`.
2. Set **Root Directory** to `web`.
3. Deploy with no env vars for demo mode, or add `OPENAI_API_KEY` for live chat.
4. After the first successful deploy, update the GitHub repo homepage from the old 404 URL (`https://ai-e-ten.vercel.app`) to the new Vercel URL.

Vercel Root Directory = `web`; Install/Build = defaults (`npm ci` / `next build`). `web/vercel.json` sets the framework to Next.js. There is no repository-root `vercel.json`.

This PR cannot finish the Vercel production deploy or rewrite GitHub homepage metadata without Vercel project access.

### Docker

```bash
docker build -t aie-web -f Dockerfile .
docker run --rm -p 3000:3000 aie-web
```

Or, from `web/`:

```bash
docker build -t aie-web .
docker run --rm -p 3000:3000 aie-web
```

## Architecture (plain language)

```
Browser chat
    -> /api/chat
        -> demo path (no key): local planner tool
        -> live path (optional key): model may call the same tool
    -> plan_bounded_request
        -> parse intent
        -> apply constraint rules
        -> return a review-gated plan (never executes Unity)

Hosted demo tabs also call /api/demo/memory, /api/demo/knowledge, and /api/demo/adk.
Those routes keep session state in the browser and run portable TypeScript demos of memory, retrieval, and the mock ADK loop.

Local /studio and /analyze still exist for workstation use.
On Vercel they redirect to the live demo.
aie/ and app/ remain the local planner / operator / sandbox stack.
```

The hosted demo stays portable. It reuses the existing `web/` Next.js app instead of inventing a parallel frontend.

## Agent Development Kit

The local ADK lives in `aie/adk`: always-loaded `AIE.md` constitution, on-demand skills, deterministic hooks, isolated subagents, plugins, an MCP client bridge, and agent teams. It is offline by default. Slice 2 adds live loopback Ollama and OpenAI-compatible/Colibri backends, main CLI wiring, the memory MCP hook bridge, and the `workflow-kit` plugin. Usage, the audit matrix, and the QA checklist are in [docs/AGENT_DEVELOPMENT_KIT.md](docs/AGENT_DEVELOPMENT_KIT.md).

```bash
python -m aie.adk status
python -m aie.adk run --prompt "hello"
python -m aie adk status
```

## Honest scope

**Shipped here**

- Hosted live demo: planner, session memory, knowledge retrieval, and mock ADK
- One working public tool: `plan_bounded_request`
- Demo mode with no private keys
- Optional live LLM path
- Local AI-E Studio workstation at `/studio` when running `web/` on a workstation
- Deploy config for Vercel and Docker

**Not shipped here, and not claimed by the demo**

- Windows OpenClaw operator console (`python -m app.main`)
- Telegram command loop
- Unity / Babylon sandbox mutation
- Overnight autonomy, scheduling, or repo-wide agents

The older operator-console writeup is preserved at [docs/operator-console-status.md](docs/operator-console-status.md). Local desktop setup still expects Windows + Python 3.11 if you are running that stack, not the public web demo.

## Layout

- `web/` — public Next.js app (this demo)
- `web/lib/aie/spine/` — chat loop, demo/live mode, planner tool
- `aie/` — local Constraint Router and execution-policy code
- `app/` — Windows operator console
- `orchestrator_lane/` — local sandbox orchestration
