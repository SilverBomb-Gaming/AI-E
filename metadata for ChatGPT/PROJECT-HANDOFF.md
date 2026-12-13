# AI-E handoff

This note is for a later ChatGPT session. The user-facing docs are the source of truth. Start with `README.md`, `docs/local-tools.md`, and `docs/stand-in-video.md`.

## Product

AI-E Studio (`web/`) is a local Next.js workstation. Public chat uses a bounded planner and does not execute engine work. Studio workers call ffmpeg, ffprobe, and Blender as external processes. Optional tools are registered in `web/lib/studio/tools/`.

Binary paths, for ffmpeg, ffprobe, and blender:

1. Workers setting
2. `AIE_FFMPEG_PATH`, `AIE_FFPROBE_PATH`, or `AIE_BLENDER_PATH`
3. `PATH`

Ollama is probed at `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`) with an 8 second timeout and one retry on a cold socket reset. The Studio model is `settings.ollamaModel` (`auto` means the first model Ollama lists).

Cycles GPU renders go through `admitCyclesDevice` in `web/lib/studio/tools/gpu.ts`. An empty guard URL, a busy guard, or an unread guard keeps Cycles on CPU. A busy guard does not start the render. Do not raise guard limits.

## Stand-in preview

Added in the stand-in video branch. Video Autopilot takes a prompt and returns a plan, a script, and, when Blender is installed, an mp4.

Code lives in `web/lib/studio/standin/`.

- `schema.ts` validates the JSON shot plan.
- `script.ts` accepts only `import standin_lib as s` plus helper calls, then rewrites the file from those calls.
- `library.ts` is the trusted bpy helper. It is written into the job folder. The model does not edit it.
- `pipeline.ts` calls Ollama, retries each step at most three times with the validator error, then runs Blender.
- `golden.ts` holds two example prompts and the plans tests expect.
- API: `POST /api/studio/stand-in` and `GET /api/studio/stand-in`. Files: `GET /api/studio/stand-in/file`.
- UI: `web/components/studio/StandinPanel.tsx` inside the video workspace.

The design is clean-room. Do not import or copy Tencent CodeV. Blender stays an external GPL process. Do not commit model weights.

Default seed is 1729. Default preview is Workbench, 640×360. `AIE_STANDIN_CYCLES` is `CPU` unless the plan asks for Cycles and the guard admits GPU. Output is `outputs/standin/<job>/preview.mp4` under the studio data directory. The video worker can take that file later.

Tests are `web/lib/studio/standin/standin.test.ts`. They mock Ollama and the Blender process. CI does not need either installed.

## Checks

From `web/`: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.
