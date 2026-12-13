# Changelog for ChatGPT

## Stand-in preview

Studio Video Autopilot can make a local blocking mp4 from a text prompt.

- Ollama writes a JSON shot plan. The plan is validated before any script is accepted.
- The script may only call stand-in helpers (`seed`, `stage`, `character`, `prop`, `move`, `camera`, `shot`, `render`). Other imports, `bpy`, file access, and network access are rejected.
- Each step retries at most three times and sends the validator error back to the model. If the script still does not match, the validated plan is compiled into the same helpers.
- Blender runs as `blender -b --factory-startup -P scene.py`. It is not bundled.
- Renders stay on CPU unless Cycles was requested and the existing GPU guard admits GPU. A busy guard does not start Blender.
- Missing Ollama or Blender degrades with a message. A missing Blender still saves the plan and script.
- Model choice is the request, then `AIE_STANDIN_MODEL`, then the Studio Ollama model.
- UI and API: Video Autopilot panel, `POST /api/studio/stand-in`.
- Docs: `docs/stand-in-video.md`.

No scheduled tasks, production services, or unrelated workers were changed for this feature.
