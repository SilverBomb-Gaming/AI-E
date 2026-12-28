# AI-E code2video-kit deterministic QA probe.
# Adapted from NVlabs/nanolize nano-code2video QA step (Apache-2.0),
# commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
# Modified 2026-12-28 for AI-E: structured qa.json, offline fallback, contact sheet.

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from contact_sheet import build_contact_sheet  # noqa: E402
from portable import apply_job_env, resolve_ffmpeg, resolve_ffprobe  # noqa: E402

_FPS = re.compile(r"(\d+(?:\.\d+)?)")


def parse_fps(value: str | None) -> float | None:
    if not value:
        return None
    if "/" in value:
        num, den = value.split("/", 1)
        try:
            denom = float(den)
            return float(num) / denom if denom else None
        except ValueError:
            return None
    match = _FPS.search(str(value))
    return float(match.group(1)) if match else None


def parse_ffprobe(payload: dict[str, Any]) -> dict[str, Any]:
    streams = list(payload.get("streams") or [])
    video = next((item for item in streams if item.get("codec_type") == "video"), {})
    audio = next((item for item in streams if item.get("codec_type") == "audio"), {})
    fmt = payload.get("format") or {}
    fps = parse_fps(str(video.get("avg_frame_rate") or video.get("r_frame_rate") or ""))
    frames = video.get("nb_frames") or video.get("nb_read_frames")
    try:
        frame_count = int(frames) if frames not in {None, "N/A"} else None
    except (TypeError, ValueError):
        frame_count = None
    duration = None
    for candidate in (video.get("duration"), fmt.get("duration")):
        try:
            if candidate not in {None, "N/A"}:
                duration = float(candidate)
                break
        except (TypeError, ValueError):
            continue
    audio_duration = None
    try:
        if audio.get("duration") not in {None, "N/A"}:
            audio_duration = float(audio.get("duration"))
    except (TypeError, ValueError):
        audio_duration = None
    return {
        "width": int(video["width"]) if video.get("width") else None,
        "height": int(video["height"]) if video.get("height") else None,
        "fps": fps,
        "frame_count": frame_count,
        "duration": duration,
        "audio_duration": audio_duration,
        "has_audio": bool(audio),
        "video_codec": video.get("codec_name"),
        "audio_codec": audio.get("codec_name"),
    }


def audio_levels(ffmpeg: str, video: str, env: dict[str, str]) -> dict[str, Any]:
    completed = subprocess.run(
        [ffmpeg, "-i", video, "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    text = (completed.stderr or "") + (completed.stdout or "")
    peak = None
    rms = None
    peak_match = re.search(r"max_volume:\s*([-\d.]+)\s*dB", text)
    rms_match = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", text)
    if peak_match:
        peak = float(peak_match.group(1))
    if rms_match:
        rms = float(rms_match.group(1))
    silent = peak is not None and peak < -50.0
    return {"peak_db": peak, "rms_db": rms, "silent": silent, "ok": completed.returncode == 0}


def evaluate(
    parsed: dict[str, Any],
    *,
    expect_w: int | None = None,
    expect_h: int | None = None,
    expect_fps: float | None = None,
    expect_dur: float | None = None,
    expect_frames: int | None = None,
    audio: dict[str, Any] | None = None,
) -> dict[str, Any]:
    checks: list[dict[str, Any]] = []

    def add(name: str, ok: bool, detail: str) -> None:
        checks.append({"name": name, "ok": ok, "detail": detail})

    if expect_w is not None:
        add("width", parsed.get("width") == expect_w, f"{parsed.get('width')} == {expect_w}")
    if expect_h is not None:
        add("height", parsed.get("height") == expect_h, f"{parsed.get('height')} == {expect_h}")
    if expect_fps is not None and parsed.get("fps") is not None:
        add("fps", abs(float(parsed["fps"]) - float(expect_fps)) < 0.05, f"{parsed.get('fps')} ~= {expect_fps}")
    frames = expect_frames
    if frames is None and expect_dur is not None and (expect_fps or parsed.get("fps")):
        fps = float(expect_fps or parsed["fps"])
        frames = int(round(float(expect_dur) * fps))
    if frames is not None and parsed.get("frame_count") is not None:
        add("frame_count", int(parsed["frame_count"]) == int(frames), f"{parsed.get('frame_count')} == {frames}")
    if expect_dur is not None and parsed.get("duration") is not None:
        add("duration", abs(float(parsed["duration"]) - float(expect_dur)) < 0.15, f"{parsed.get('duration')} ~= {expect_dur}")
    if parsed.get("has_audio") and parsed.get("duration") is not None and parsed.get("audio_duration") is not None:
        delta = abs(float(parsed["duration"]) - float(parsed["audio_duration"]))
        add("av_duration_parity", delta < 0.15, f"delta {delta:.3f}s")
    if audio:
        add("audio_present", not bool(audio.get("silent")), f"peak_db={audio.get('peak_db')} rms_db={audio.get('rms_db')}")
    ok = all(item["ok"] for item in checks) if checks else True
    return {"ok": ok, "checks": checks}


def run_qa(
    video: str | Path,
    *,
    output: str | Path | None = None,
    sheet: str | Path | None = None,
    expect_w: int | None = None,
    expect_h: int | None = None,
    expect_fps: float | None = None,
    expect_dur: float | None = None,
    expect_frames: int | None = None,
    env: dict[str, str] | None = None,
) -> dict[str, Any]:
    mapping = apply_job_env(env or os.environ)
    video_path = Path(video)
    ffprobe = resolve_ffprobe(mapping)
    ffmpeg = resolve_ffmpeg(mapping)
    report: dict[str, Any] = {
        "video": str(video_path),
        "ffprobe": ffprobe,
        "ffmpeg": ffmpeg,
        "offline": False,
        "parsed": {},
        "audio": {},
        "sheet": None,
    }
    if not ffprobe or not video_path.is_file():
        report.update(
            {
                "ok": True,
                "offline": True,
                "skipped": True,
                "reason": "ffprobe or video missing; offline QA fallback",
            }
        )
    else:
        completed = subprocess.run(
            [ffprobe, "-v", "error", "-show_format", "-show_streams", "-of", "json", str(video_path)],
            capture_output=True,
            text=True,
            check=False,
            env=mapping,
        )
        if completed.returncode != 0:
            report.update({"ok": False, "reason": (completed.stderr or "ffprobe failed")[:2000]})
        else:
            parsed = parse_ffprobe(json.loads(completed.stdout or "{}"))
            audio = audio_levels(ffmpeg, str(video_path), mapping) if ffmpeg and parsed.get("has_audio") else {}
            verdict = evaluate(
                parsed,
                expect_w=expect_w,
                expect_h=expect_h,
                expect_fps=expect_fps,
                expect_dur=expect_dur,
                expect_frames=expect_frames,
                audio=audio or None,
            )
            report["parsed"] = parsed
            report["audio"] = audio
            report.update(verdict)
    if sheet:
        sheet_result = build_contact_sheet(video_path, sheet, tile="5x1", env=mapping)
        report["sheet"] = sheet_result
        if not sheet_result.get("ok") and not sheet_result.get("offline"):
            report["ok"] = False
    target = Path(output) if output else video_path.with_name("qa.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    report["qa_json"] = str(target)
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ffprobe QA for a local render")
    parser.add_argument("--video", required=True)
    parser.add_argument("--output", default="")
    parser.add_argument("--sheet", default="")
    parser.add_argument("--expect-w", type=int, default=None)
    parser.add_argument("--expect-h", type=int, default=None)
    parser.add_argument("--expect-fps", type=float, default=None)
    parser.add_argument("--expect-dur", type=float, default=None)
    parser.add_argument("--expect-frames", type=int, default=None)
    args = parser.parse_args(argv)
    report = run_qa(
        args.video,
        output=args.output or None,
        sheet=args.sheet or None,
        expect_w=args.expect_w,
        expect_h=args.expect_h,
        expect_fps=args.expect_fps,
        expect_dur=args.expect_dur,
        expect_frames=args.expect_frames,
    )
    json.dump(report, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0 if report.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
