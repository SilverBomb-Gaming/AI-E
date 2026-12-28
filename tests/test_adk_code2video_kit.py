from __future__ import annotations

import importlib.util
import json
import os
import stat
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from aie.adk.plugins import PluginRegistry, validate_plugin
from aie.adk.skills import discover_skills, load_skill, load_skill_context, match_skills
from aie.adk.subagents import discover_subagents

REPO = Path(__file__).resolve().parents[1]
KIT = REPO / "aie" / "adk" / "builtin" / "plugins" / "code2video-kit"
SKILL = KIT / "skills" / "code2video-trailer"
SCRIPTS = SKILL / "scripts"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _write_stub(path: Path, body: str) -> Path:
    path.write_text(body, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return path


def test_validate_code2video_kit_and_license_files() -> None:
    manifest = validate_plugin(KIT)
    assert manifest.name == "code2video-kit"
    assert manifest.version == "1.0.0"
    license_text = (KIT / "LICENSE").read_text(encoding="utf-8")
    notice = (KIT / "NOTICE").read_text(encoding="utf-8")
    assert "Apache License" in license_text
    assert "Version 2.0" in license_text
    assert "NVlabs/nanolize" in notice
    assert "2b8b148" in notice
    assert "Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES" in notice
    assert (SKILL / "NOTICE").is_file()
    assert not (KIT / "harness").exists()
    banned_names = []
    for path in KIT.rglob("*"):
        lowered = path.name.lower()
        if "slurm" in lowered or lowered.endswith(".bvh"):
            banned_names.append(path.name)
    assert banned_names == []


def test_adapted_files_carry_modification_notices() -> None:
    adapted = [
        SKILL / "SKILL.md",
        SKILL / "reference" / "blender.md",
        SKILL / "reference" / "threejs.md",
        SKILL / "reference" / "audio.md",
        SCRIPTS / "capture.cjs",
        SCRIPTS / "render.py",
        SKILL / "templates" / "scene_blender.py",
        SKILL / "templates" / "scene_three.js",
    ]
    for path in adapted:
        text = path.read_text(encoding="utf-8")
        assert "Modified 2026-12-28" in text, path.name
        assert "NVlabs/nanolize" in text, path.name


def test_plugin_install_enable_disable_uninstall_and_skill_loader(tmp_path: Path) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    project.mkdir()
    registry = PluginRegistry({"AIE_HOME": str(home)}, home=home)
    installed = registry.install(KIT, enable=True)
    assert installed.enabled
    assets = registry.load_enabled_assets()
    skills = discover_skills(project, {"AIE_HOME": str(home)}, home=home, extra_dirs=assets.skill_dirs)
    skill = next(item for item in skills if item.name == "code2video-trailer")
    assert skill.context == "inline"
    assert skill.fork is False
    assert skill.references
    assert all(item.startswith("reference/") for item in skill.references)
    assert not any(item.startswith("references/") for item in skill.references)
    assert not (Path(skill.directory) / "references").exists()
    context = load_skill_context(skill)
    assert len(context) <= 12_000
    assert "...[truncated]..." not in context
    assert "reference/blender.md" in "".join(skill.references)
    matches = match_skills("make a trailer for a local game promo", skills)
    assert any(item.skill.name == "code2video-trailer" for item in matches)
    agents = discover_subagents(project, {"AIE_HOME": str(home)}, home=home, extra_dirs=assets.agent_dirs)
    assert "trailer-critic" in agents
    assert {item["name"] for item in assets.commands} >= {"render-qa"}
    disabled = registry.disable("code2video-kit")
    assert disabled.enabled is False
    assert registry.load_enabled_assets().skill_dirs == ()
    enabled = registry.enable("code2video-kit")
    assert enabled.enabled is True
    registry.uninstall("code2video-kit")
    assert registry.list_plugins() == ()


def test_plugin_cli_validate_install_cycle(tmp_path: Path) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    home.mkdir()
    project.mkdir()
    env = os.environ.copy()
    env["AIE_HOME"] = str(home)

    def run(*args: str) -> dict:
        completed = subprocess.run(
            [sys.executable, "-m", "aie.adk", "--home", str(home), "--project", str(project), *args],
            cwd=REPO,
            capture_output=True,
            text=True,
            check=False,
            env=env,
        )
        assert completed.returncode == 0, completed.stderr + completed.stdout
        return json.loads(completed.stdout)

    validated = run("plugins", "validate", str(KIT))
    assert validated["manifest"]["name"] == "code2video-kit"
    run("plugins", "install", str(KIT))
    listed = run("skills", "list")
    assert any(item["name"] == "code2video-trailer" for item in listed["skills"])
    run("plugins", "disable", "code2video-kit")
    run("plugins", "enable", "code2video-kit")
    run("plugins", "uninstall", "code2video-kit")


def test_skill_load_from_plugin_tree() -> None:
    skill = load_skill(SKILL / "SKILL.md", source="plugin")
    assert skill is not None
    assert skill.context == "inline"
    context = load_skill_context(skill)
    assert "Detached" in context or "detached" in context
    assert len(context) <= 12_000


def test_portable_env_resolution(tmp_path: Path) -> None:
    portable = _load("c2v_portable", SCRIPTS / "portable.py")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    blender = _write_stub(bin_dir / "blender", "#!/usr/bin/env python3\nprint('blender-stub')\n")
    ffmpeg = _write_stub(bin_dir / "ffmpeg", "#!/usr/bin/env python3\nprint('ffmpeg-stub')\n")
    ffprobe = _write_stub(bin_dir / "ffprobe", "#!/usr/bin/env python3\nprint('ffprobe-stub')\n")
    browser = _write_stub(bin_dir / "chromium", "#!/usr/bin/env python3\nprint('browser-stub')\n")
    home = tmp_path / "aie-home"
    temp = tmp_path / "temp-root"
    blender_cfg = tmp_path / "blender-config"
    playwright = tmp_path / "pw-browsers"
    env = {
        "AIE_HOME": str(home),
        "TEMP": str(temp),
        "TMP": str(temp),
        "BLENDER_USER_CONFIG": str(blender_cfg),
        "BLENDER_USER_SCRIPTS": str(tmp_path / "blender-scripts"),
        "BLENDER_USER_DATAFILES": str(tmp_path / "blender-data"),
        "PLAYWRIGHT_BROWSERS_PATH": str(playwright),
        "AIE_BLENDER_PATH": str(blender),
        "AIE_FFMPEG_PATH": str(ffmpeg),
        "AIE_FFPROBE_PATH": str(ffprobe),
        "AIE_BROWSER_PATH": str(browser),
        "PATH": str(bin_dir),
    }
    probe = portable.probe_tools(env, job_dir=tmp_path / "job")
    assert probe["blender"] == str(blender)
    assert probe["ffmpeg"] == str(ffmpeg)
    assert probe["ffprobe"] == str(ffprobe)
    assert probe["browser"] == str(browser)
    assert probe["playwright_browsers_path"] == str(playwright)
    assert probe["blender_user"]["BLENDER_USER_CONFIG"] == str(blender_cfg)
    assert str(tmp_path / "job" / "scratch") == probe["scratch"]
    path_env = dict(env)
    path_env.pop("AIE_BLENDER_PATH")
    path_env.pop("AIE_FFMPEG_PATH")
    path_env.pop("AIE_FFPROBE_PATH")
    path_env.pop("AIE_BROWSER_PATH")
    assert portable.resolve_blender(path_env) == str(blender)
    assert portable.resolve_ffmpeg(path_env) == str(ffmpeg)
    missing = dict(env)
    missing["AIE_BLENDER_PATH"] = str(tmp_path / "missing-blender")
    assert portable.resolve_blender(missing) is None
    applied = portable.apply_job_env(env, job_dir=tmp_path / "job")
    assert applied["TEMP"] == str(temp)
    assert applied["AIE_FFMPEG_PATH"] == str(ffmpeg)


def test_render_driver_probe_and_stub_blender(tmp_path: Path) -> None:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    marker = tmp_path / "blender-args.txt"
    blender = _write_stub(
        bin_dir / "blender",
        "#!/usr/bin/env python3\n"
        "import pathlib, sys\n"
        f"pathlib.Path({str(marker)!r}).write_text(' '.join(sys.argv), encoding='utf-8')\n"
        "build = pathlib.Path('build')\n"
        "build.mkdir(exist_ok=True)\n"
        "(build / 'f0001.png').write_bytes(b'png')\n",
    )
    ffmpeg = _write_stub(
        bin_dir / "ffmpeg",
        "#!/usr/bin/env python3\n"
        "import pathlib, sys\n"
        "out = pathlib.Path(sys.argv[-1])\n"
        "out.parent.mkdir(parents=True, exist_ok=True)\n"
        "out.write_bytes(b'mp4')\n",
    )
    job = tmp_path / "job"
    job.mkdir()
    (job / "scene.py").write_text("print('scene')\n", encoding="utf-8")
    env = os.environ.copy()
    env["AIE_BLENDER_PATH"] = str(blender)
    env["AIE_FFMPEG_PATH"] = str(ffmpeg)
    env["AIE_HOME"] = str(tmp_path / "home")
    env["TEMP"] = str(tmp_path / "temp")
    probe = subprocess.run(
        [sys.executable, str(SCRIPTS / "render.py"), "probe", "--job-dir", str(job)],
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert probe.returncode == 0, probe.stderr
    payload = json.loads(probe.stdout)
    assert payload["blender"] == str(blender)
    preview = subprocess.run(
        [
            sys.executable,
            str(SCRIPTS / "render.py"),
            "blender",
            "--job-dir",
            str(job),
            "--scene",
            "scene.py",
            "--preview",
            "1",
        ],
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert preview.returncode == 0, preview.stderr
    args = marker.read_text(encoding="utf-8")
    assert "--factory-startup" in args
    assert "--python-exit-code" in args
    assert "-b" in args
    assert (job / "build" / "f0001.png").is_file()


def test_capture_cjs_is_portable() -> None:
    text = (SCRIPTS / "capture.cjs").read_text(encoding="utf-8")
    assert "AIE_BROWSER_PATH" in text
    assert "AIE_FFMPEG_PATH" in text
    assert "C2V_W" in text
    assert "127.0.0.1" in text
    assert "execFileSync('which'" not in text
    assert 'execFileSync("which"' not in text
    assert "/tmp" not in text
    assert "findOnPath" in text


def test_ffprobe_parsing_and_contact_sheet_command() -> None:
    qa = _load("c2v_qa", SCRIPTS / "qa_probe.py")
    sheet = _load("c2v_sheet", SCRIPTS / "contact_sheet.py")
    parsed = qa.parse_ffprobe(
        {
            "streams": [
                {
                    "codec_type": "video",
                    "width": 1280,
                    "height": 720,
                    "avg_frame_rate": "30/1",
                    "nb_frames": "240",
                    "duration": "8.000",
                    "codec_name": "h264",
                },
                {"codec_type": "audio", "duration": "8.000", "codec_name": "aac"},
            ],
            "format": {"duration": "8.000"},
        }
    )
    assert parsed["width"] == 1280
    assert parsed["fps"] == 30
    assert parsed["frame_count"] == 240
    verdict = qa.evaluate(parsed, expect_w=1280, expect_h=720, expect_fps=30, expect_dur=8, expect_frames=240)
    assert verdict["ok"] is True
    command = sheet.contact_sheet_command("ffmpeg", "frames/f%02d.jpg", "sheet.jpg", tile="3x2")
    assert command[0] == "ffmpeg"
    assert "tile=3x2" in " ".join(command)
    assert command[-1] == "sheet.jpg"


def test_qa_offline_fallback_without_video(tmp_path: Path) -> None:
    qa = _load("c2v_qa_offline", SCRIPTS / "qa_probe.py")
    report = qa.run_qa(tmp_path / "missing.mp4", output=tmp_path / "qa.json", env={"PATH": ""})
    assert report["offline"] is True
    assert (tmp_path / "qa.json").is_file()


def test_qa_with_local_ffmpeg_when_present(tmp_path: Path) -> None:
    ffmpeg = shutil_which("ffmpeg")
    ffprobe = shutil_which("ffprobe")
    if not ffmpeg or not ffprobe:
        qa = _load("c2v_qa_skip", SCRIPTS / "qa_probe.py")
        report = qa.run_qa(tmp_path / "missing.mp4", output=tmp_path / "qa.json")
        assert report["offline"] is True
        return
    video = tmp_path / "clip.mp4"
    made = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=320x240:d=1",
            "-f",
            "lavfi",
            "-i",
            "sine=f=440:d=1",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
            str(video),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert made.returncode == 0, made.stderr
    qa = _load("c2v_qa_real", SCRIPTS / "qa_probe.py")
    report = qa.run_qa(
        video,
        output=tmp_path / "qa.json",
        sheet=tmp_path / "qa.jpg",
        expect_w=320,
        expect_h=240,
        expect_dur=1,
    )
    assert report["offline"] is False
    assert report["parsed"]["width"] == 320
    assert (tmp_path / "qa.json").is_file()
    assert (tmp_path / "qa.jpg").is_file()


def shutil_which(name: str) -> str | None:
    from shutil import which

    return which(name)


class _VlmHandler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        assert body.get("messages")
        payload = {"message": {"role": "assistant", "content": "framing looks stable"}}
        data = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format: str, *args) -> None:  # noqa: A003
        return


def test_vlm_critique_loopback_mock_and_fail_closed(tmp_path: Path) -> None:
    vlm = _load("c2v_vlm", SCRIPTS / "vlm_critique.py")
    sheet = tmp_path / "sheet.jpg"
    sheet.write_bytes(b"fake-jpeg")
    server = ThreadingHTTPServer(("127.0.0.1", 0), _VlmHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}"
        payload = vlm.critique_sheet(sheet, output=tmp_path / "critique.json", url=url, model="mock-vlm")
        assert payload["source"] == "ollama"
        assert "framing looks stable" in payload["summary"]
        saved = json.loads((tmp_path / "critique.json").read_text(encoding="utf-8"))
        assert saved["source"] == "ollama"
    finally:
        server.shutdown()
        server.server_close()
    offline = vlm.critique_sheet(
        sheet,
        output=tmp_path / "critique-offline.json",
        url="http://127.0.0.1:9",
        timeout=0.3,
    )
    assert offline["source"] == "mock"
    try:
        vlm.critique_sheet(sheet, output=tmp_path / "bad.json", url="http://example.com:11434")
        raise AssertionError("non-loopback URL must fail closed")
    except vlm.CritiqueError:
        pass
    try:
        vlm.validate_loopback_url("http://8.8.8.8:11434")
        raise AssertionError("non-loopback URL must fail closed")
    except vlm.CritiqueError:
        pass
