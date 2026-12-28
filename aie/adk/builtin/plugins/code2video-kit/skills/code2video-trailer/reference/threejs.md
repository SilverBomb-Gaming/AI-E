<!--
Adapted from NVlabs/nanolize nano-code2video references/threejs.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: env spec for capture.cjs, no Unix which, portable probe.
-->

# Three.js / WebGL

Deliver `scene.js`, `scripts/capture.cjs`, optional `audio.py`. Import installed `three` and `playwright-core`. Do not vendor `node_modules`.

Probe: `python scripts/render.py probe`. Browser order: `AIE_BROWSER_PATH`, then PATH (`chromium`, `google-chrome`, `msedge`, `chrome`). Honor `PLAYWRIGHT_BROWSERS_PATH`. ffmpeg comes from `AIE_FFMPEG_PATH`.

`capture.cjs` reads `C2V_W`, `C2V_H`, `C2V_FPS`, `C2V_DUR`. Full render: `node capture.cjs out/silent.mp4`. Preview: `node capture.cjs DIR 1 7 13 19 23`. The server binds `127.0.0.1`. ANGLE defaults to vulkan; set `AIE_ANGLE=d3d11` if headless WebGL fails.

`window.initFilm = async (W,H) => ({ draw(t), gl })`. `draw(t)` depends only on `t`. Set `postQuad.frustumCulled = false` on fullscreen post planes.

Look-dev sheet: preview JPGs, then `python scripts/contact_sheet.py --source DIR/f%02d.jpg --tile 3x2`.
