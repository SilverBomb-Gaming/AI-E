# Adapted from NVlabs/nanolize nano-code2video Blender skeleton (Apache-2.0),
# commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
# Modified 2026-12-28 for AI-E: factory-startup friendly, job-local frames.
import bpy
DUR, FPS, W, H = 8, 30, 1280, 720
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.fps = W, H, FPS
sc.frame_start, sc.frame_end = 1, int(round(DUR * FPS))
sc.render.filepath = "build/f"
sc.render.image_settings.file_format = "PNG"
SHOTS = [(1, sc.frame_end, (6.0, -6.0, 4.0), (0.0, 0.0, 0.5))]
