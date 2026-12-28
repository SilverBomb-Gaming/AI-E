# AI-E code2video-kit contact sheet helper.
# Adapted from NVlabs/nanolize nano-code2video look-dev loop (Apache-2.0),
# commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
# Modified 2026-12-28 for AI-E: ffmpeg resolved from env, no hardcoded scratch.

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

from portable import apply_job_env, resolve_ffmpeg, scratch_dir  # noqa: E402


def contact_sheet_command(
    ffmpeg: str,
    source: str,
    output: str,
    *,
    tile: str = "3x2",
    frames: str = "",
    width: int = 480,
) -> list[str]:
    vf = f"scale={width}:-2,tile={tile}"
    command = [ffmpeg, "-v", "error", "-y"]
    if frames:
        command.extend(["-i", source, "-vf", f"select='{frames}',{vf}", "-vsync", "vfr"])
    elif "%0" in source or source.endswith(".jpg") or source.endswith(".png"):
        command.extend(["-framerate", "1", "-i", source, "-vf", vf])
    else:
        command.extend(["-i", source, "-vf", vf])
    command.extend(["-frames:v", "1", "-q:v", "2", output])
    return command


def build_contact_sheet(
    source: str | Path,
    output: str | Path,
    *,
    tile: str = "3x2",
    frames: str = "",
    env: dict[str, str] | None = None,
    dry_run: bool = False,
) -> dict[str, object]:
    mapping = apply_job_env(env or os.environ)
    ffmpeg = resolve_ffmpeg(mapping)
    command = contact_sheet_command(ffmpeg or "ffmpeg", str(source), str(output), tile=tile, frames=frames)
    payload: dict[str, object] = {"ok": False, "command": command, "output": str(output), "ffmpeg": ffmpeg}
    if dry_run or not ffmpeg:
        payload["ok"] = True
        payload["offline"] = not bool(ffmpeg)
        payload["skipped"] = not bool(ffmpeg)
        return payload
    Path(output).parent.mkdir(parents=True, exist_ok=True)
    completed = subprocess.run(command, capture_output=True, text=True, check=False, env=mapping)
    payload["ok"] = completed.returncode == 0 and Path(output).is_file()
    payload["returncode"] = completed.returncode
    payload["stderr"] = (completed.stderr or "")[:2000]
    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build a tiled contact sheet with ffmpeg")
    parser.add_argument("--source", required=True)
    parser.add_argument("--output", default="")
    parser.add_argument("--tile", default="3x2")
    parser.add_argument("--frames", default="")
    parser.add_argument("--job-dir", default="")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    scratch = scratch_dir(args.job_dir or None)
    output = args.output or str(scratch / "sheet.jpg")
    result = build_contact_sheet(
        args.source,
        output,
        tile=args.tile,
        frames=args.frames,
        dry_run=args.dry_run,
    )
    json.dump(result, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
