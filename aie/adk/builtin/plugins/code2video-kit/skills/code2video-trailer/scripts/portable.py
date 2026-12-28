# AI-E code2video-kit portable tool resolution.
# Part of the Apache-2.0 adaptation of NVlabs/nanolize nano-code2video
# (commit 2b8b148, Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES).
# Modified 2026-12-28 for AI-E: env-based executable and scratch lookup.

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from typing import Mapping

_BLENDER_USER_KEYS = (
    "BLENDER_USER_CONFIG",
    "BLENDER_USER_SCRIPTS",
    "BLENDER_USER_DATAFILES",
)


def _env(env: Mapping[str, str] | None) -> Mapping[str, str]:
    return os.environ if env is None else env


def _present(env: Mapping[str, str], key: str) -> str:
    return str(env.get(key) or "").strip()


def resolve_executable(
    env_key: str,
    names: tuple[str, ...],
    *,
    env: Mapping[str, str] | None = None,
) -> str | None:
    """Return an explicit env path, else the first PATH match.

    A non-empty env path is used on its own. When that path is not a file,
    lookup stops and returns None.
    """

    mapping = _env(env)
    explicit = _present(mapping, env_key)
    if explicit:
        path = Path(explicit).expanduser()
        return str(path) if path.is_file() else None
    search_path = _present(mapping, "PATH") or None
    for name in names:
        found = shutil.which(name, path=search_path)
        if found:
            return found
    return None


def resolve_blender(env: Mapping[str, str] | None = None) -> str | None:
    return resolve_executable("AIE_BLENDER_PATH", ("blender", "blender.exe"), env=env)


def resolve_ffmpeg(env: Mapping[str, str] | None = None) -> str | None:
    return resolve_executable("AIE_FFMPEG_PATH", ("ffmpeg", "ffmpeg.exe"), env=env)


def resolve_ffprobe(env: Mapping[str, str] | None = None) -> str | None:
    mapping = _env(env)
    explicit = resolve_executable("AIE_FFPROBE_PATH", ("ffprobe", "ffprobe.exe"), env=env)
    if explicit or _present(mapping, "AIE_FFPROBE_PATH"):
        return explicit
    ffmpeg = resolve_ffmpeg(mapping)
    if ffmpeg:
        sibling = Path(ffmpeg).with_name("ffprobe.exe" if os.name == "nt" else "ffprobe")
        if sibling.is_file():
            return str(sibling)
        found = shutil.which("ffprobe", path=_present(mapping, "PATH") or None)
        if found:
            return found
    return resolve_executable("AIE_FFPROBE_PATH", ("ffprobe", "ffprobe.exe"), env=env)


def resolve_browser(env: Mapping[str, str] | None = None) -> str | None:
    return resolve_executable(
        "AIE_BROWSER_PATH",
        ("chromium", "google-chrome", "msedge", "chrome", "chromium.exe", "chrome.exe", "msedge.exe"),
        env=env,
    )


def resolve_node(env: Mapping[str, str] | None = None) -> str | None:
    return resolve_executable("AIE_NODE_PATH", ("node", "node.exe"), env=env)


def scratch_dir(
    job_dir: str | Path | None = None,
    *,
    env: Mapping[str, str] | None = None,
) -> Path:
    mapping = _env(env)
    explicit = _present(mapping, "AIE_C2V_SCRATCH")
    if explicit:
        return Path(explicit).expanduser()
    if job_dir:
        return Path(job_dir).expanduser() / "scratch"
    for key in ("TEMP", "TMP", "TMPDIR"):
        value = _present(mapping, key)
        if value:
            return Path(value).expanduser() / "aie-code2video"
    home = _present(mapping, "AIE_HOME")
    if home:
        return Path(home).expanduser() / "code2video-scratch"
    return Path(tempfile.gettempdir()) / "aie-code2video"


def blender_user_env(env: Mapping[str, str] | None = None) -> dict[str, str]:
    mapping = dict(_env(env))
    home = _present(mapping, "AIE_HOME")
    defaults = {}
    if home:
        root = Path(home).expanduser() / "blender-user"
        defaults = {
            "BLENDER_USER_CONFIG": str(root / "config"),
            "BLENDER_USER_SCRIPTS": str(root / "scripts"),
            "BLENDER_USER_DATAFILES": str(root / "datafiles"),
        }
    out = {}
    for key in _BLENDER_USER_KEYS:
        current = _present(mapping, key)
        if current:
            out[key] = current
        elif key in defaults:
            out[key] = defaults[key]
    return out


def playwright_browsers_path(env: Mapping[str, str] | None = None) -> str:
    return _present(_env(env), "PLAYWRIGHT_BROWSERS_PATH")


def apply_job_env(
    base: Mapping[str, str] | None = None,
    *,
    job_dir: str | Path | None = None,
) -> dict[str, str]:
    mapping = dict(os.environ if base is None else base)
    mapping.update(blender_user_env(mapping))
    scratch = scratch_dir(job_dir, env=mapping)
    mapping.setdefault("TEMP", str(scratch))
    mapping.setdefault("TMP", str(scratch))
    browsers = playwright_browsers_path(mapping)
    if browsers:
        mapping["PLAYWRIGHT_BROWSERS_PATH"] = browsers
    blender = resolve_blender(mapping)
    ffmpeg = resolve_ffmpeg(mapping)
    ffprobe = resolve_ffprobe(mapping)
    browser = resolve_browser(mapping)
    if blender:
        mapping["AIE_BLENDER_PATH"] = blender
    if ffmpeg:
        mapping["AIE_FFMPEG_PATH"] = ffmpeg
    if ffprobe:
        mapping["AIE_FFPROBE_PATH"] = ffprobe
    if browser:
        mapping["AIE_BROWSER_PATH"] = browser
    mapping["PYTHONUTF8"] = mapping.get("PYTHONUTF8") or "1"
    return mapping


def probe_tools(env: Mapping[str, str] | None = None, *, job_dir: str | Path | None = None) -> dict[str, object]:
    mapping = apply_job_env(env, job_dir=job_dir)
    scratch = scratch_dir(job_dir, env=mapping)
    return {
        "blender": resolve_blender(mapping),
        "ffmpeg": resolve_ffmpeg(mapping),
        "ffprobe": resolve_ffprobe(mapping),
        "browser": resolve_browser(mapping),
        "node": resolve_node(mapping),
        "scratch": str(scratch),
        "aie_home": _present(mapping, "AIE_HOME"),
        "temp": _present(mapping, "TEMP") or _present(mapping, "TMP"),
        "blender_user": blender_user_env(mapping),
        "playwright_browsers_path": playwright_browsers_path(mapping),
        "invoke_only": ["blender", "ffmpeg", "ffprobe"],
    }
