# Stand-in preview

Studio can turn a short prompt into a rough blocking video on this machine. A local Ollama model writes a shot plan, then a Blender script that only calls AI-E's stand-in helpers. Blender renders that script in the background to an mp4. The preview is a proxy scene: simple characters, props, motion, and a camera move. It is meant to feed later video work, not to replace a finished shot.

This is a clean-room feature. It does not include Tencent CodeV, and it does not copy that project's source.

## What you need

Both tools are optional. Studio keeps working when either one is missing.

- [Ollama](https://ollama.com/), already used by Studio, running on this machine with a model you pulled yourself. AI-E does not download or redistribute model weights.
- [Blender](https://www.blender.org/), installed by you. Blender is GPL. AI-E starts it as a separate program and does not bundle its code.

Blender is found the same way as the other workers:

1. The blender path in Workers settings.
2. `AIE_BLENDER_PATH` when that setting is blank.
3. `PATH`.

```bash
AIE_BLENDER_PATH=/path/to/blender
OLLAMA_BASE_URL=http://127.0.0.1:11434
AIE_STANDIN_MODEL=qwen2.5:7b-instruct
```

`AIE_STANDIN_MODEL` is optional. When it is unset, Studio uses the Ollama model already chosen in Workers. When that value is `auto`, Studio uses the first model Ollama reports.

## Make a preview

Open Studio, go to **Video Autopilot**, and use **Stand-in preview**. The prompt box starts with `two characters kick a ball, camera orbits left`. Choose **Make stand-in preview**.

The panel shows:

- the shot plan
- the generated `scene.py`
- the mp4, when Blender wrote one

You can also call the API:

```bash
curl -s -X POST http://127.0.0.1:3000/api/studio/stand-in \
  -H 'content-type: application/json' \
  -d '{"prompt":"two characters kick a ball, camera orbits left","seed":1729}'
```

`GET /api/studio/stand-in` reports whether Ollama and Blender are available. The preview file is `GET /api/studio/stand-in/file?job=<id>&name=preview.mp4`. The same folder holds `plan.json`, `scene.py`, `standin_lib.py`, and `prompt.txt` under the studio data directory at `outputs/standin/<job>/`.

Point a video watch folder at that directory, or pass `preview.mp4` to the video worker, when you want the preview to continue through the normal video path.

## What the model is allowed to write

The run has two steps, and each step retries at most three times with the validator's error sent back to the model.

1. The model returns one JSON shot plan. Studio checks the fields, ranges, actor names, and camera. The seed you send is required.
2. The model returns Python that starts with `import standin_lib as s` and then calls helpers: `seed`, `stage`, `character`, `prop`, `move`, `camera`, `shot`, and `render`. The calls have to match the plan. Studio rewrites the file from those calls. A reply that imports other modules, calls `bpy`, opens files, or uses the network is rejected.

If the script still does not match after the retries, Studio compiles the validated plan into the same helpers and says so in the summary. `render` can only write `preview.mp4` inside the job folder.

The default seed is `1729`. Ollama is called with that seed and temperature 0.

## Render settings

Previews default to Workbench at 640×360. Eevee stays off the Cycles GPU path. Cycles stays on CPU unless **Cycles device** is GPU, a GPU guard URL is set, and that guard reports ready. A busy guard does not start Blender. Guard limits are unchanged.

The command is:

```bash
blender -b --factory-startup -P scene.py
```

`--factory-startup` keeps the run off your personal startup files. `PYTHONUTF8=1` is set on the child process. The helper reads `AIE_STANDIN_DIR` and `AIE_STANDIN_CYCLES` (`CPU` or `GPU`) and will not write outside the job folder.

Demo mode (`AIE_STUDIO_FORCE_DEMO=1`, or a Vercel deploy) saves the plan and script and does not launch Blender.

## When something is missing

- Ollama is down: the request finishes with a short message and does not start Blender.
- Ollama has no selected model: set one in Workers or set `AIE_STANDIN_MODEL`.
- Blender is missing: the plan and script are still saved, and the summary says the preview was not rendered.
- The plan never validates: nothing is written to the job folder.
