<!--
Adapted from NVlabs/nanolize nano-code2video references/blender.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: Python driver, factory-startup, invoke-only Blender.
-->

# Blender (`bpy`)

Deliver `scene.py` and optional `audio.py`. Drive the render with `scripts/render.py`, not bash.

```text
python scripts/render.py blender --job-dir JOB --scene scene.py
python scripts/render.py blender --job-dir JOB --scene scene.py --preview 30,150
```

The driver calls `blender -b --factory-startup --python-exit-code 1 -P scene.py`. Look-dev replaces `-a` with `-f N`. `scene.py` writes `build/f####.png`. ffmpeg muxes `out/final.mp4`. Resolve Blender with `AIE_BLENDER_PATH`, then PATH. Point `BLENDER_USER_CONFIG`, `BLENDER_USER_SCRIPTS`, and `BLENDER_USER_DATAFILES` at the job or `AIE_HOME`.

```python
import bpy
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.fps = 1280, 720, 30
sc.frame_start, sc.frame_end = 1, int(round(DUR * 30))
SHOTS = [(f0, f1, cam_pos, cam_target), ...]
PROPS = [(x, y, z, scale), ...]
```

Keep Cycles on CPU unless the existing GPU guard admits a GPU render. Long `-a` renders go through `python -m aie.adk jobs start`.
