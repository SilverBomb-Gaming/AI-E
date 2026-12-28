# code2video-kit

`code2video-kit` is a Layer 5 ADK plugin for local procedural video: trailers, motion graphics, Blender scenes, Three.js captures, and ffmpeg assemblies. It adapts the Apache-2.0 standalone `nano-code2video` skill from [NVlabs/nanolize](https://github.com/NVlabs/nanolize) at commit `2b8b148`. The cluster harness, Slurm scripts, and CMU mocap BVH assets are not included.

Blender and ffmpeg stay invoke-only. The plugin never bundles those programs.

See also [AGENT_DEVELOPMENT_KIT.md](AGENT_DEVELOPMENT_KIT.md).

## Architecture

```
code2video-kit plugin
  skills/code2video-trailer/     Layer 2 skill, context: inline
    SKILL.md
    reference/                   singular folder; auto-attached, kept under 12,000 chars
    scripts/                     portable driver, capture, QA (listed, not inlined)
    templates/
  agents/trailer-critic.json     readonly critic over qa.json + critique.json
  hooks/hooks.json               start_job destructive block, blocked roots
  commands/render-qa.json
  LICENSE                        Apache-2.0
  NOTICE                         NVIDIA / nanolize attribution
```

Long renders do not use the 15 second `run_command` default. They start through the ADK detached job runner in `aie.adk.jobs`:

| Action | CLI | Tool |
| --- | --- | --- |
| Start | `python -m aie.adk jobs start --command-line "..."` | `start_job` |
| Status | `python -m aie.adk jobs status --id JOB` | `job_status` |
| Logs | `python -m aie.adk jobs logs --id JOB` | `job_logs` |
| Poll done marker | `python -m aie.adk jobs poll --id JOB --timeout 120` | poll helper |
| Cancel | `python -m aie.adk jobs cancel --id JOB` | `cancel_job` |

Each job writes `$AIE_HOME/jobs/<id>/job.log`, `meta.json`, and `done.marker` with the exit code. `AIE_JOBS_DIR` overrides the jobs folder. PreToolUse hooks still run: destructive commands and `AIE_BLOCKED_ROOTS` are rejected before the process starts.

The render driver is `skills/code2video-trailer/scripts/render.py`. It replaces bash `render.sh`. `capture.cjs` is the portable Three.js frame driver.

QA is deterministic first:

1. `scripts/qa_probe.py` runs ffprobe for resolution, FPS, frame count, A/V duration parity, and audio peak/RMS, then writes `qa.json`.
2. `scripts/contact_sheet.py` builds one tiled JPEG with ffmpeg.
3. `scripts/vlm_critique.py` optionally posts the sheet to a loopback Ollama vision model at `http://127.0.0.1:11434` and writes `critique.json`. If no local model answers, it writes a mock critique so a human can review the sheet. Non-loopback URLs fail closed.

When ffprobe or ffmpeg is missing, QA returns an offline fallback instead of calling the network.

## Environment and portability

No source file in this plugin hardcodes a drive letter, a machine name, or a GPU model. Resolve tools and scratch space with environment variables:

| Variable | Role |
| --- | --- |
| `AIE_HOME` | ADK home, jobs, optional Blender user folders |
| `AIE_JOBS_DIR` | Override the detached-job directory |
| `TEMP` / `TMP` | Process temp. Prefer `JOB/scratch` |
| `AIE_C2V_SCRATCH` | Explicit scratch folder |
| `AIE_BLENDER_PATH` | Blender binary. Else `PATH` via `shutil.which` |
| `AIE_FFMPEG_PATH` | ffmpeg binary. Else `PATH` |
| `AIE_FFPROBE_PATH` | ffprobe binary. Else sibling of ffmpeg, else `PATH` |
| `AIE_BROWSER_PATH` | Chromium, Chrome, or Edge for `capture.cjs` |
| `AIE_NODE_PATH` | Node binary. Else `PATH` |
| `BLENDER_USER_CONFIG` | Blender user config. Defaults under `$AIE_HOME/blender-user/config` when `AIE_HOME` is set |
| `BLENDER_USER_SCRIPTS` | Blender user scripts |
| `BLENDER_USER_DATAFILES` | Blender user datafiles |
| `PLAYWRIGHT_BROWSERS_PATH` | Playwright browser cache |
| `AIE_ANGLE` | `capture.cjs` ANGLE backend. Default `vulkan` |
| `AIE_C2V_VLM_URL` | Loopback vision URL. Default `http://127.0.0.1:11434` |
| `AIE_C2V_VLM_MODEL` | Local vision model name |
| `C2V_W` `C2V_H` `C2V_FPS` `C2V_DUR` | `capture.cjs` frame spec |

A non-empty `AIE_*_PATH` value is used on its own. If that path is not a file, lookup stops. Clear the variable to fall back to `PATH`.

`capture.cjs` walks `PATH` and does not call the Unix `which` command. The capture server binds `127.0.0.1`.

## License attribution

- Upstream: `NVlabs/nanolize` `nano-code2video/skill/`, commit `2b8b148`
- Copyright: `Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES`
- License: Apache-2.0. The plugin ships `LICENSE` and `NOTICE`
- Adapted files carry a modification notice
- Blender is GPL-2.0-or-later and is invoked as a separate process
- ffmpeg is LGPL or GPL depending on the build and is invoked as a separate process
- `playwright-core` and Three.js stay installed environment packages. They are not vendored

Do not copy the nanolize harness or CMU mocap BVH files into a job.

## Install

```bash
python -m aie.adk plugins validate aie/adk/builtin/plugins/code2video-kit
python -m aie.adk plugins install aie/adk/builtin/plugins/code2video-kit
python -m aie.adk plugins list
python -m aie.adk skills match --query "make a trailer for a local game promo"
```

Disable or uninstall with `plugins disable code2video-kit` and `plugins uninstall code2video-kit`.

## Hands-on QA checklist

Run these on a local checkout. Use a throwaway data folder.

1. Point ADK home at a writable folder you control.
   - `export AIE_HOME="$PWD/.tmp-adk-home"` (PowerShell: `$env:AIE_HOME = "$PWD\.tmp-adk-home"`)
   - `python -m aie.adk status` prints that home.
2. Validate and install the plugin.
   - `python -m aie.adk plugins validate aie/adk/builtin/plugins/code2video-kit`
   - `python -m aie.adk plugins install aie/adk/builtin/plugins/code2video-kit`
   - Confirm `$AIE_HOME/plugins/installed/code2video-kit/LICENSE` and `NOTICE` exist.
3. Skill discovery and matching.
   - After enable, `python -m aie.adk skills list` includes `code2video-trailer`.
   - `python -m aie.adk skills match --query "make a trailer for a local game promo"` returns that skill.
   - After `plugins disable code2video-kit`, the skill is gone from the enabled plugin set.
4. Skill loader rules.
   - The skill directory contains `reference/`, not `references/`.
   - Frontmatter has `context: inline`.
   - Loaded skill context stays at or under 12,000 characters.
5. Probe portable tools.
   - `python aie/adk/builtin/plugins/code2video-kit/skills/code2video-trailer/scripts/render.py probe --job-dir .tmp-c2v-job`
   - The JSON lists blender, ffmpeg, ffprobe, browser, scratch, and Blender user env. Missing tools are `null`.
6. Detached job runner.
   - `python -m aie.adk jobs start --command-line "python -c \"import time; time.sleep(2); print('ok')\""`
   - `jobs status` shows `running`, then `jobs poll` shows `completed` and exit code `0`.
   - `jobs logs` contains `ok`.
   - Start a longer sleep and `jobs cancel`. Status becomes `cancelled`.
   - `jobs start --command-line "rm -rf wipe-me"` is blocked.
7. Cross-platform driver with stub binaries if Blender is not installed.
   - Set `AIE_BLENDER_PATH`, `AIE_FFMPEG_PATH`, `TEMP`, `BLENDER_USER_CONFIG`, and `PLAYWRIGHT_BROWSERS_PATH` to folders under the throwaway home.
   - Probe again and confirm those values, not a hardcoded OS temp root.
8. Optional Blender keyframe, only when Blender is installed.
   - Copy `templates/scene_blender.py` to a job `scene.py`.
   - `python .../scripts/render.py blender --job-dir JOB --scene scene.py --preview 1`
   - A PNG appears under `JOB/build`. The command uses `-b --factory-startup --python-exit-code 1`.
9. QA without a paid API.
   - `python .../scripts/qa_probe.py --video JOB/out/final.mp4 --output JOB/qa.json --sheet JOB/qa.jpg`
   - If ffmpeg is missing, `qa.json` reports the offline fallback.
   - If a short local mp4 exists, `qa.json` records width, height, FPS, and duration checks.
10. Optional loopback vision critique.
    - `python .../scripts/vlm_critique.py --sheet JOB/qa.jpg --output JOB/critique.json`
    - With no local vision model, `critique.json` has `"source": "mock"`.
    - `--url http://example.com:11434` fails closed and does not write a remote request.
11. Plugin lifecycle close-out.
    - `plugins disable`, `enable`, and `uninstall code2video-kit`.
12. Automated checks.
    - `python -m pytest tests/test_adk_jobs.py tests/test_adk_code2video_kit.py tests/test_adk_plugins.py tests/test_adk_portability.py`
    - `python -m aie.evals.harness`
    - `python -m unittest discover -s tests -q`

## Checks

```bash
python -m pytest tests/test_adk_jobs.py tests/test_adk_code2video_kit.py
python -m aie.adk plugins validate aie/adk/builtin/plugins/code2video-kit
python -m aie.adk jobs list
```
