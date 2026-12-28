# AI-E code2video-kit cross-platform render driver.
# Adapted from NVlabs/nanolize nano-code2video (Apache-2.0), commit 2b8b148.
# Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
# Modified 2026-12-28 for AI-E: Python driver instead of bash render.sh,
# env-based tool lookup, invoke-only Blender/ffmpeg, job-local scratch.

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from portable import (  # noqa: E402
    apply_job_env,
    probe_tools,
    resolve_blender,
    resolve_ffmpeg,
    resolve_node,
    scratch_dir,
)


def _run(command: list[str], *, cwd: Path, env: dict[str, str]) -> None:
    completed = subprocess.run(command, cwd=str(cwd), env=env, check=False)
    if completed.returncode != 0:
        raise SystemExit(completed.returncode)


def cmd_probe(args: argparse.Namespace) -> int:
    payload = probe_tools(os.environ, job_dir=args.job_dir or None)
    json.dump(payload, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0


def cmd_blender(args: argparse.Namespace) -> int:
    job = Path(args.job_dir).expanduser().resolve()
    job.mkdir(parents=True, exist_ok=True)
    env = apply_job_env(os.environ, job_dir=job)
    scratch = scratch_dir(job, env=env)
    scratch.mkdir(parents=True, exist_ok=True)
    (job / "out").mkdir(parents=True, exist_ok=True)
    blender = resolve_blender(env)
    ffmpeg = resolve_ffmpeg(env)
    if not blender:
        sys.stderr.write("blender not found; set AIE_BLENDER_PATH or PATH\n")
        return 2
    if not ffmpeg:
        sys.stderr.write("ffmpeg not found; set AIE_FFMPEG_PATH or PATH\n")
        return 2
    scene = Path(args.scene).expanduser()
    if not scene.is_file():
        scene = job / args.scene
    if not scene.is_file():
        sys.stderr.write(f"scene not found: {args.scene}\n")
        return 2
    blender_cmd = [
        blender,
        "-b",
        "--factory-startup",
        "--python-exit-code",
        "1",
        "-P",
        str(scene),
    ]
    frames = [item.strip() for item in str(args.preview or "").split(",") if item.strip()]
    if frames:
        for frame in frames:
            blender_cmd.extend(["-f", frame])
    else:
        blender_cmd.append("-a")
    _run(blender_cmd, cwd=job, env=env)
    pattern = str(job / "build" / "f%04d.png")
    output = Path(args.output) if args.output else (job / "out" / "final.mp4")
    mux = [
        ffmpeg,
        "-y",
        "-framerate",
        str(args.fps),
        "-i",
        pattern,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        str(output),
    ]
    audio = job / "build" / "audio.wav"
    if audio.is_file() and not frames:
        mux = [
            ffmpeg,
            "-y",
            "-framerate",
            str(args.fps),
            "-i",
            pattern,
            "-i",
            str(audio),
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(output),
        ]
    if frames:
        return 0
    _run(mux, cwd=job, env=env)
    return 0


def cmd_threejs(args: argparse.Namespace) -> int:
    job = Path(args.job_dir).expanduser().resolve()
    job.mkdir(parents=True, exist_ok=True)
    env = apply_job_env(os.environ, job_dir=job)
    env["C2V_W"] = str(args.width)
    env["C2V_H"] = str(args.height)
    env["C2V_FPS"] = str(args.fps)
    env["C2V_DUR"] = str(args.duration)
    node = resolve_node(env)
    if not node:
        sys.stderr.write("node not found; set AIE_NODE_PATH or PATH\n")
        return 2
    capture = Path(args.capture).expanduser() if args.capture else (HERE / "capture.cjs")
    if not capture.is_file():
        capture = job / "capture.cjs"
    output = Path(args.output) if args.output else (job / "out" / "silent.mp4")
    output.parent.mkdir(parents=True, exist_ok=True)
    command = [node, str(capture), str(output)]
    frames = [item.strip() for item in str(args.preview or "").split(",") if item.strip()]
    if frames:
        preview_dir = scratch_dir(job, env=env) / "preview"
        preview_dir.mkdir(parents=True, exist_ok=True)
        command = [node, str(capture), str(preview_dir), *frames]
    _run(command, cwd=job, env=env)
    return 0


def cmd_mux(args: argparse.Namespace) -> int:
    job = Path(args.job_dir).expanduser().resolve()
    env = apply_job_env(os.environ, job_dir=job)
    ffmpeg = resolve_ffmpeg(env)
    if not ffmpeg:
        sys.stderr.write("ffmpeg not found; set AIE_FFMPEG_PATH or PATH\n")
        return 2
    video = Path(args.video)
    audio = Path(args.audio)
    output = Path(args.output) if args.output else (job / "out" / "final.mp4")
    output.parent.mkdir(parents=True, exist_ok=True)
    _run(
        [
            ffmpeg,
            "-v",
            "error",
            "-y",
            "-i",
            str(video),
            "-i",
            str(audio),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(output),
        ],
        cwd=job,
        env=env,
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Portable code2video render driver")
    sub = parser.add_subparsers(dest="action", required=True)
    probe = sub.add_parser("probe")
    probe.add_argument("--job-dir", default="")
    blender = sub.add_parser("blender")
    blender.add_argument("--job-dir", required=True)
    blender.add_argument("--scene", default="scene.py")
    blender.add_argument("--fps", default="30")
    blender.add_argument("--preview", default="")
    blender.add_argument("--output", default="")
    three = sub.add_parser("threejs")
    three.add_argument("--job-dir", required=True)
    three.add_argument("--capture", default="")
    three.add_argument("--width", default="1280")
    three.add_argument("--height", default="720")
    three.add_argument("--fps", default="30")
    three.add_argument("--duration", default="8")
    three.add_argument("--preview", default="")
    three.add_argument("--output", default="")
    mux = sub.add_parser("mux")
    mux.add_argument("--job-dir", required=True)
    mux.add_argument("--video", required=True)
    mux.add_argument("--audio", required=True)
    mux.add_argument("--output", default="")
    args = parser.parse_args(argv)
    if args.action == "probe":
        return cmd_probe(args)
    if args.action == "blender":
        return cmd_blender(args)
    if args.action == "threejs":
        return cmd_threejs(args)
    if args.action == "mux":
        return cmd_mux(args)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
