<!--
Adapted from NVlabs/nanolize nano-code2video references/moderngl.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: portable ffmpeg pipe notes.
-->

# moderngl / GLSL

One `scene.frag` with `#define SCENE` passes. Create a standalone context, draw a fullscreen quad, pipe `fbo.read(components=3)` to ffmpeg. Flip with `vflip` when the framebuffer origin needs it. Resolve ffmpeg from `AIE_FFMPEG_PATH`. Keep one shader, no debug uniforms.
