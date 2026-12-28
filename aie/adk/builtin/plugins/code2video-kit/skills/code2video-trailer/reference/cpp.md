<!--
Adapted from NVlabs/nanolize nano-code2video references/cpp.md (Apache-2.0), commit 2b8b148.
Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: portable compiler/ffmpeg invocation.
-->

# C++17 frames

Compile `render.cpp` with the installed C++ compiler. Write `build/audio.wav` first if needed, then stream rgb24 to ffmpeg resolved from `AIE_FFMPEG_PATH`. Match `N_FRAMES` to `DUR*FPS`. Use the detached job runner for the encode.
