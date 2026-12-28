<!--
Added 2026-12-28 for AI-E as a portable path guide for the adapted nano-code2video skill.
Upstream: NVlabs/nanolize (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E.
-->

# Portable paths

No drive letter is assumed. Point these at writable folders you control:

| Variable | Role |
| --- | --- |
| `AIE_HOME` | ADK home, jobs, optional Blender user dirs |
| `TEMP` / `TMP` | Process temp. Prefer a job `scratch/` folder |
| `AIE_BLENDER_PATH` | Blender binary. Else PATH |
| `AIE_FFMPEG_PATH` / `AIE_FFPROBE_PATH` | ffmpeg tools. Else PATH |
| `AIE_BROWSER_PATH` | Chromium/Chrome/Edge for capture.cjs |
| `BLENDER_USER_CONFIG` / `SCRIPTS` / `DATAFILES` | Keep Blender user files off the OS profile |
| `PLAYWRIGHT_BROWSERS_PATH` | Playwright browser cache |
| `AIE_JOBS_DIR` | Override `$AIE_HOME/jobs` |

`scripts/portable.py` uses `shutil.which`. `capture.cjs` walks PATH and does not call Unix `which`. Scratch never uses a hardcoded temp root.
