<!--
Added 2026-12-28 for AI-E. Uses the nano-code2video ffmpeg mux/QA ideas (Apache-2.0),
commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
Modified 2026-12-28 for AI-E: gameplay assembly notes, portable ffmpeg lookup.
-->

# ffmpeg edit

Assemble captured gameplay, title cards, and a music bed with ffmpeg from `AIE_FFMPEG_PATH`. Keep 16:9 and 9:16 as explicit literals. Mux with `python scripts/render.py mux`. Run `scripts/qa_probe.py` on the result. Do not bundle ffmpeg.
