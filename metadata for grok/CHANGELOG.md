# Changelog

## Stand-in preview

Local blocking videos from a text prompt, using Ollama and an external Blender process.

- Validated JSON shot plan before script generation.
- Script sandbox: only `standin_lib` helper calls. No file or network access in the generated script. `render` writes `preview.mp4` in the job folder.
- At most three attempts per step, with the validator error fed back. A failed script falls back to compiling the plan.
- CPU by default (Workbench, Eevee, or Cycles CPU). Cycles GPU uses the existing guard and does not start when the guard is busy.
- Graceful messages when Ollama or Blender is missing.
- Studio surface: Video Autopilot, `POST /api/studio/stand-in`, `GET /api/studio/stand-in/file`.
- Docs: `docs/stand-in-video.md`.

Scheduled tasks, services, and production config were left unchanged.
