<!--
Adapted from NVlabs/nanolize nano-code2video references/python2d.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: portable font lookup, ffmpeg from env.
-->

# Python 2D

Deliver `render.py` using numpy and PIL/cairo. Pipe rgb24 frames to ffmpeg from `AIE_FFMPEG_PATH` or PATH.

Load fonts from `AIE_FONT_PATH` when set, else a font next to the job, else PIL default. Do not hardcode an OS font directory.

```python
W, H, FPS, DUR = 1280, 720, 30, 8
N_FRAMES = int(round(DUR * FPS))
SHOTS = [(0, 4, draw_title), (4, 8, draw_end)]
```

Print one stderr progress line every 180 frames. Long encodes use the detached job runner.
