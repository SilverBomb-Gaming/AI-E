---
name: code2video-trailer
description: Make a local procedural video, game trailer, cutscene-style promo, motion graphic or 3D scene render with Blender, Three.js or ffmpeg, with contact-sheet look-dev and ffprobe QA.
context: inline
metadata:
  layer: skills
  license: Apache-2.0 adapted from NVlabs/nanolize nano-code2video
  local_only: true
---

<!--
Adapted from NVlabs/nanolize nano-code2video SKILL.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: ADK skill layout, portable driver, detached jobs, local QA.
-->

# Code2Video trailer / 3D scene

Stay local. Blender and ffmpeg are invoke-only. Read **one** stack file under `reference/`, plus `reference/audio.md` when the piece has sound. Keep outputs in the job folder.

## 0. Preflight
`python scripts/render.py probe --job-dir JOB`
Resolve `AIE_BLENDER_PATH`, `AIE_FFMPEG_PATH`, `AIE_FFPROBE_PATH`, `AIE_BROWSER_PATH`, `AIE_HOME`, `TEMP`, `BLENDER_USER_*`, `PLAYWRIGHT_BROWSERS_PATH`. See `reference/windows.md`.

## 1. Plan
Fix `W,H,FPS,DUR` (`SR=44100` if audio). Write one `SHOTS` table. Fix seeds. Copy a template from `templates/` when it fits.

## 2. Pick one stack
Blender 3D, Three.js/WebGL, Python 2D, moderngl, C++ frames, or ffmpeg edit of captured footage. Do not load unrelated stacks.

## 3. Author
One scene file and the portable driver. Shared helpers. Exact frame and sample counts. No muxer truncation flags.

## 4. Look-dev (1-2 passes)
Render 6-8 keyframes. `python scripts/contact_sheet.py --source ... --output JOB/sheet.jpg`. Optional `python scripts/vlm_critique.py --sheet JOB/sheet.jpg` writes `critique.json` from a loopback vision model, or a mock fallback.

## 5. Full render
`run_command` times out at 15s. Start a detached job:
`python -m aie.adk jobs start --command-line "python scripts/render.py blender --job-dir JOB"`
Poll `jobs status` / `jobs poll` until `done.marker` exists. Tail `jobs logs`.

## 6. Final QA
`python scripts/qa_probe.py --video JOB/out/final.mp4 --sheet JOB/qa.jpg` writes `qa.json` (resolution, FPS, frames, A/V duration, audio peak/RMS). Credit third-party assets.
