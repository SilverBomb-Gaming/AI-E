# Optional local tools

Studio can call a few tools that help produce gameplay videos and game assets. They are optional. AI-E does not download them, bundle them, or hard-code a drive letter, a machine name, or a GPU model. A missing tool is reported in **Workers → Optional tools** and that action stays disabled. The rest of Studio keeps working.

Paths come from `studio-tools.json` in the studio data directory, or from environment variables. A non-empty environment variable wins. Auto-detect also checks:

- `$AIE_TOOLS_ROOT/repos/<name>` and `$AIE_TOOLS_ROOT/<name>`
- `~/AI-E-Tools/repos/<name>` and `~/AI-E-Tools/<name>`
- `~/tools/repos/<name>` and `~/tools/<name>`

An example layout on one Windows PC is `E:\AI-E-Tools\repos\...`. That path is an example, not a default. Another PC can use any folder.

Copy [web/studio-tools.example.json](../web/studio-tools.example.json) to the studio data directory as `studio-tools.json` if you want to set paths in a file. Licenses are listed in [THIRD-PARTY-TOOLS.md](THIRD-PARTY-TOOLS.md).

Python tools and Blender skill scripts are started with `PYTHONUTF8=1` so Windows can read the scripts as UTF-8. AI-E sets that on the child process.

## Blender, ffmpeg, and ffprobe

Video, music, and 3D workers start `ffmpeg`, `ffprobe`, and `blender` as separate processes. AI-E does not bundle those programs. The tools panel uses the same order for `ffmpeg` and `blender`.

1. A non-empty path in Workers settings (`ffmpeg path`, `ffprobe path`, `blender path`). `ffprobe` has no field in the panel; it is still read from saved settings when present.
2. `AIE_FFMPEG_PATH`, `AIE_FFPROBE_PATH`, or `AIE_BLENDER_PATH` when that setting is blank.
3. `PATH` (`where` on Windows, `which` elsewhere).

A non-empty setting or environment variable is used on its own. When that path is not a file, detection stops there. Clear the value to use the next source. When both the ffprobe setting and `AIE_FFPROBE_PATH` are blank, `ffprobe` is also taken from the same directory as the ffmpeg that was resolved, under the names `ffprobe` and `ffprobe.exe`.

```bash
AIE_BLENDER_PATH=/path/to/blender
AIE_FFMPEG_PATH=/path/to/ffmpeg
AIE_FFPROBE_PATH=/path/to/ffprobe
```

GPU renders go through the existing GPU guard. The guard's limits are unchanged. Cycles is pinned to CPU unless **Cycles device** is GPU, a GPU guard URL is set, and that guard reports ready. A busy or unread guard keeps Cycles on CPU and does not start a GPU render.

## blender-skills-headless

MIT. Headless Blender skills: the agent writes a bpy scene script, and AI-E runs Blender in the background.

```bash
blender -b -P scene.py
```

AI-E finds `blender` and `ffmpeg` with the order in [Blender, ffmpeg, and ffprobe](#blender-ffmpeg-and-ffprobe). It does not run `find_blender.sh` or `stitch.sh` (those files are bash-only). Frame sequences are stitched with `ffmpeg` directly.

Example folder: `E:\AI-E-Tools\repos\blender-skills-headless`

```bash
AIE_BLENDER_SKILLS=/path/to/blender-skills-headless
```

The 3D worker uses this when a job asks for a headless render, or when the scene input is a `.py` script and the tool is installed. The Workers panel action is **Headless render** on the 3D workspace.

The scene template in the skill pack selects GPU Cycles. AI-E wraps the script and pins Cycles to CPU before and after it runs. GPU Cycles is used only when the guard admits it. The wrapper does not name a GPU vendor or model.

## blender-agent-skills

MIT. Prompt skills (`SKILL.md`) and a `scene_audit.py` helper. The upstream pack has eight skills under `skills/` and the helper at `shared/blender-scripts/scene_audit.py`. Its installer can also copy those skills into `~/.agents/skills` or `~/.claude/skills`, and puts `scene_audit.py` in `3d-art-director/resources/`. AI-E counts every `SKILL.md` it finds. A directory named `installed-skills` is checked only after the repository directory.

A configured directory is used when it exists:

1. `AIE_BLENDER_AGENT_SKILLS`, when set. A non-empty value overrides `blenderAgentSkills` in `studio-tools.json`.
2. `blenderAgentSkills` from `studio-tools.json`, when the environment variable is unset.

When neither path is a directory, auto-detect uses the first directory that exists. For each of `$AIE_TOOLS_ROOT`, `~/AI-E-Tools`, and `~/tools`, in that order, it checks:

- `<root>/repos/blender-agent-skills`
- `<root>/blender-agent-skills`
- `<root>/repos/blender-agent-skills/installed-skills`
- `<root>/blender-agent-skills/installed-skills`

A clone at `<root>/repos/blender-agent-skills` is chosen before `installed-skills`. The walk then looks inside that directory, so skills in `skills/` or in a child `installed-skills/` folder are still counted. Auto-detect searches those tool roots. Point `AIE_BLENDER_AGENT_SKILLS` at `~/.agents/skills` or `~/.claude/skills` when the skills live only in the installer destination.

The walk skips symlinks and directories named `gallery`, `node_modules`, `.git`, `__pycache__`, `.venv`, `dist`, `.next`, or `out`. It does not list a directory more than six levels below the chosen root, and it stops after 800 files. The tool is reported when at least one `SKILL.md` remains. `scene_audit.py` is the first file of that name outside the skipped directories. Artwork under `gallery/` is skipped and is not copied into AI-E.

```bash
AIE_BLENDER_AGENT_SKILLS=/path/to/blender-agent-skills
```

Example, not a default: `$AIE_TOOLS_ROOT/repos/blender-agent-skills`.

The 3D worker starts Blender as an external process. The command AI-E runs is a wrapper around the discovered helper:

```bash
blender -b --factory-startup scene.blend -P scene-audit.py
```

The wrapper reads `scene_audit.py` as UTF-8, pins Cycles to CPU, and the child process gets `PYTHONUTF8=1`. The Workers panel action is **Audit scene**.

## sfx-skill

MIT. Procedural sound effects for the music worker. Health check:

```bash
python skills/sound-effects/scripts/sfx.py doctor
```

Render:

```bash
python skills/sound-effects/scripts/sfx.py render project.json --output dir
```

`python` is the interpreter you choose: `AIE_SFX_PYTHON`, then a `.venv` inside the skill folder, then `AIE_TOOL_PYTHON`, then `python3` or `python` on `PATH`.

```bash
AIE_SFX_SKILL=/path/to/sfx-skill
AIE_SFX_PYTHON=/path/to/sfx-skill/.venv/bin/python
```

On Windows the venv interpreter is usually `.venv\Scripts\python.exe`. The Workers panel action is **Render sound effect**.

## sloptrim

Apache-2.0. Scores AI-style filler in a title, description, or script. It is a writing check, not an authorship verdict.

```bash
python scripts/detect.py file.txt
```

```bash
AIE_SLOPTRIM=/path/to/sloptrim
```

A score such as `45 (mixed)` or `15 (clean)` is shown in the tool result. **Score copy** is available from Workers on every workspace. Nothing is rewritten automatically.

## explainer-video

MIT. Template videos for the video worker. Call the CLI, not `core/render/render-video.mjs` (that entrypoint does not render on Windows):

```bash
node bin/cli.mjs render <template> --duration N --fps N --out file.mp4
```

The machine also needs `ffmpeg` and Chrome or `playwright-core`, which are part of that tool's own setup. AI-E does not install them.

`--voice` uses an online voice service. It is off unless you set `AIE_EXPLAINER_VOICE=1` or turn on **Enable explainer --voice** in Workers. Leave it off for a local-only render.

```bash
AIE_EXPLAINER_VIDEO=/path/to/explainer-video
AIE_TOOL_NODE=/path/to/node
```

The Workers panel action is **Render explainer** on the video workspace. Duration is limited to 1–120 seconds and frame rate to 1–60.

## Sculta

GPL-3.0-or-later. Hard-surface props. Install `sculta-3d` in a folder that is **not** this repository, then point at that prefix. AI-E only runs:

```bash
node <prefix>/node_modules/sculta-3d/bin/sculta.mjs eval --strict --out file.glb script.sculta
```

```bash
AIE_SCULTA_PREFIX=/path/to/folder
```

Do not copy Sculta's source into AI-E. The Workers panel action is **Build prop**. The script must be your scene file, not `sculta.mjs`.

## open-factory-spec

MIT. Reference only. There is no code dependency and AI-E never starts a process from it.

```bash
AIE_OPEN_FACTORY_SPEC=/path/to/open-factory-spec
```

If you want the Studio bot team to line up with that spec, the mapping is documentary:

| Studio bot | Open Factory shape |
| --- | --- |
| AI-E Coordinator | Foreman worker (`workerRole: foreman`) that routes work |
| Video, Music, Image, 3D, GitHub Scout | Specialist workers, one folder each: `workers/<name>/worker.md` |
| Bot system prompt | The markdown body under the worker frontmatter |
| GPU guard and Game Mode pause | A governance gate. They are not schedules, and they are not changed by this spec |

`factory.yaml` would name the team. AI-E keeps using `studio-bots.json` and does not read or write a factory definition.

## Stand-in preview

Video Autopilot can build a rough blocking mp4 from a text prompt. Ollama writes a JSON shot plan, then a script that only calls AI-E's stand-in helpers. Blender runs as an external process:

```bash
blender -b --factory-startup -P scene.py
```

Blender's path is the same order as the workers: Workers setting, then `AIE_BLENDER_PATH`, then `PATH`. The model is `AIE_STANDIN_MODEL`, or the Studio Ollama model when that variable is unset. A missing Ollama or Blender is reported and the rest of Studio keeps working. Cycles stays on CPU unless the GPU guard admits it. Details, the helper list, and the API are in [stand-in-video.md](stand-in-video.md).

## What Studio shows

`GET /api/studio/workers` includes `localTools`. `GET /api/studio/tools` returns the saved paths and the same health list. `POST /api/studio/tools` with `action: "save"` writes `studio-tools.json`. `action: "invoke"` runs one tool, and `action: "health"` runs that tool's check (`doctor`, `--version`, or `cli.mjs list`).

A busy GPU guard skips the start and leaves the tool process unlaunched. Demo mode records the command and does not launch it.
