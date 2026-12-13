# AI-E handoff

This note is for a later Grok session. Read `README.md`, `docs/local-tools.md`, and `docs/stand-in-video.md` before changing Studio.

## Where the local studio lives

- App: `web/` (Next.js). Studio page: `web/app/studio/page.tsx`.
- Workers: `web/lib/studio/workers/`. Blender and ffmpeg resolve through `resolveBinary` (Workers setting, then `AIE_*_PATH`, then `PATH`).
- Optional tools: `web/lib/studio/tools/`.
- Ollama: `web/lib/studio/ollama.ts`. Probe timeout is 8s, with one retry when the first socket resets.
- GPU: `web/lib/studio/tools/gpu.ts` and `web/lib/studio/gpu-guard.ts`. Do not bypass admission or raise limits.

## Stand-in preview

`web/lib/studio/standin/` generates a rough 3D blocking video locally.

Flow: prompt → Ollama JSON plan → schema check → Ollama helper-call script → sandbox parse → Blender external process → `preview.mp4`.

The model composes known helpers. The bytes Blender runs are rewritten from the parsed calls. The helper library in `library.ts` is ours; it uses `bpy` only when Blender executes it. Do not vendor Blender, and do not copy CodeV.

Retries are bounded by `STANDIN_MAX_ATTEMPTS` (3). Seed defaults to 1729. Cycles GPU requires `AIE_CYCLES_DEVICE=GPU` (or the tools config), a guard URL, and a ready guard. Otherwise the child gets `AIE_STANDIN_CYCLES=CPU`.

UI is the stand-in panel on Video Autopilot. It spans the workspace grid and stacks with the other panels below 1024px. API routes are `web/app/api/studio/stand-in/route.ts` and `web/app/api/studio/stand-in/file/route.ts`.

Tests mock fetch and the process runner. Do not require Ollama or Blender in CI.

## Checks

From `web/`: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.
