# Optional local tools

Studio can call a few tools that help produce gameplay videos and game assets. They are optional. AI-E does not download them, bundle them, or hard-code a drive letter, a machine name, or a GPU model. A missing tool is reported in **Workers → Optional tools** and that action stays disabled. The rest of Studio keeps working.

Paths come from `studio-tools.json` in the studio data directory, or from environment variables. A non-empty environment variable wins. Auto-detect also checks:

- `$AIE_TOOLS_ROOT/repos/<name>` and `$AIE_TOOLS_ROOT/<name>`
- `~/AI-E-Tools/repos/<name>` and `~/AI-E-Tools/<name>`
- `~/tools/repos/<name>` and `~/tools/<name>`

An example layout on one Windows PC is `E:\AI-E-Tools\repos\...`. That path is an example, not a default. Another PC can use any folder.

Copy [web/studio-tools.example.json](../web/studio-tools.example.json) to the studio data directory as `studio-tools.json` if you want to set paths in a file. Licenses are listed in [THIRD-PARTY-TOOLS.md](THIRD-PARTY-TOOLS.md).

Python tools and Blender skill scripts are started with `PYTHONUTF8=1` so Windows can read the scripts as UTF-8. AI-E sets that on the child process.

GPU renders go through the existing GPU guard. The guard's limits are unchanged. Cycles is pinned to CPU unless **Cycles device** is GPU, a GPU guard URL is set, and that guard reports ready. A busy or unread guard keeps Cycles on CPU and does not start a GPU render.

## blender-skills-headless

MIT. Headless Blender skills: the agent writes a bpy scene script, and AI-E runs Blender in the background.

```bash
blender -b -P scene.py
```

AI-E discovers `blender` and `ffmpeg` itself. It does not run `find_blender.sh` or `stitch.sh` (those files are bash-only). Frame sequences are stitched with `ffmpeg` directly.

Example folder: `E:\AI-E-Tools\repos\blender-skills-headless`

```bash
AIE_BLENDER_SKILLS=/path/to/blender-skills-headless
```

The 3D worker uses this when a job asks for a headless render, or when the scene input is a `.py` script and the tool is installed. The Workers panel action is **Headless render** on the 3D workspace.

The scene template in the skill pack selects GPU Cycles. AI-E wraps the script and pins Cycles to CPU before and after it runs. GPU Cycles is used only when the guard admits it. The wrapper does not name a GPU vendor or model.

## blender-agent-skills

MIT. Eight `SKILL.md` prompt skills plus helpers such as `scene_audit.py`. The 3D worker can audit a `.blend` when the helper is found outside `gallery/`. Artwork under `gallery/` is ignored and is not copied into AI-E.

Example folder: `E:\AI-E-Tools\repos\blender-agent-skills\installed-skills`

```bash
AIE_BLENDER_AGENT_SKILLS=/path/to/blender-agent-skills/installed-skills
```

Invocation:

```bash
blender -b --factory-startup scene.blend -P scene_audit.py
```

AI-E still wraps that helper so Cycles stays on CPU. The Workers panel action is **Audit scene**.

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

## What Studio shows

`GET /api/studio/workers` includes `localTools`. `GET /api/studio/tools` returns the saved paths and the same health list. `POST /api/studio/tools` with `action: "save"` writes `studio-tools.json`. `action: "invoke"` runs one tool, and `action: "health"` runs that tool's check (`doctor`, `--version`, or `cli.mjs list`).

A busy GPU guard skips the start and leaves the tool process unlaunched. Demo mode records the command and does not launch it.
