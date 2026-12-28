from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from aie.adk.errors import AdkError, HookBlocked
from aie.adk.hooks import default_engine
from aie.adk.jobs import cancel_job, enforce_job_command, job_logs, job_status, poll_job, start_job
from aie.adk.permissions import get_profile
from aie.adk.tools import ToolRuntime

REPO = Path(__file__).resolve().parents[1]


def _env(tmp_path: Path) -> dict[str, str]:
    home = tmp_path / "home"
    home.mkdir(exist_ok=True)
    return {"AIE_HOME": str(home)}


def test_job_lifecycle_log_marker_and_exit_code(tmp_path: Path) -> None:
    env = _env(tmp_path)
    project = tmp_path / "project"
    project.mkdir()
    command = f'{sys.executable} -c "import time; time.sleep(0.4); print(\'job-ok\')"'
    started = time.monotonic()
    record = start_job(command, cwd=project, env=env, home=tmp_path / "home")
    elapsed = time.monotonic() - started
    assert elapsed < 2.0
    assert record.pid > 0
    assert record.status in {"queued", "running"}
    done = poll_job(record.job_id, timeout=8, interval=0.1, env=env, home=tmp_path / "home")
    assert done.status == "completed"
    assert done.exit_code == 0
    assert Path(done.done_marker).is_file()
    marker = json.loads(Path(done.done_marker).read_text(encoding="utf-8"))
    assert marker["exit_code"] == 0
    logs = job_logs(record.job_id, env=env, home=tmp_path / "home")
    assert "job-ok" in logs["text"]
    failed = start_job(
        f'{sys.executable} -c "raise SystemExit(7)"',
        cwd=project,
        env=env,
        home=tmp_path / "home",
    )
    failed_done = poll_job(failed.job_id, timeout=8, interval=0.1, env=env, home=tmp_path / "home")
    assert failed_done.status == "failed"
    assert failed_done.exit_code == 7


def test_job_cancel_and_cleanup(tmp_path: Path) -> None:
    env = _env(tmp_path)
    project = tmp_path / "project"
    project.mkdir()
    record = start_job(
        f'{sys.executable} -c "import time; time.sleep(30)"',
        cwd=project,
        env=env,
        home=tmp_path / "home",
    )
    time.sleep(0.2)
    cancelled = cancel_job(record.job_id, env=env, home=tmp_path / "home")
    assert cancelled.status == "cancelled"
    assert Path(cancelled.done_marker).is_file()
    status = job_status(record.job_id, env=env, home=tmp_path / "home")
    assert status.status == "cancelled"


def test_destructive_job_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(AdkError, match="destructive"):
        enforce_job_command("rm -rf wipe-me")
    env = _env(tmp_path)
    with pytest.raises(AdkError, match="destructive"):
        start_job("rm -rf wipe-me", cwd=tmp_path, env=env, home=tmp_path / "home")


def test_blocked_root_job_is_rejected(tmp_path: Path, monkeypatch) -> None:
    blocked = tmp_path / "blocked-root"
    blocked.mkdir()
    monkeypatch.setenv("AIE_BLOCKED_ROOTS", str(blocked))
    with pytest.raises(AdkError, match="blocked"):
        enforce_job_command(f"python -c \"print(1)\" {blocked}")


def test_toolruntime_job_hooks_and_status(tmp_path: Path, monkeypatch) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    home.mkdir()
    project.mkdir()
    monkeypatch.setenv("AIE_HOME", str(home))
    runtime = ToolRuntime(
        project=project,
        profile=get_profile("standard"),
        hooks=default_engine(project, {"AIE_HOME": str(home)}, home=home),
        session_id="ses",
    )
    with pytest.raises(HookBlocked, match="destructive"):
        runtime.execute("start_job", {"command": "rm -rf wipe-me"})
    started = runtime.execute(
        "start_job",
        {"command": f'{sys.executable} -c "print(\'tool-job\')"'},
    )
    assert started["ok"] is True
    job_id = started["job_id"]
    deadline = time.time() + 8
    status = {}
    while time.time() < deadline:
        status = runtime.execute("job_status", {"job_id": job_id})
        if status.get("done"):
            break
        time.sleep(0.1)
    assert status.get("status") == "completed"
    logs = runtime.execute("job_logs", {"job_id": job_id, "tail": "20"})
    assert "tool-job" in logs.get("text", "")
    readonly = ToolRuntime(
        project=project,
        profile=get_profile("readonly"),
        hooks=default_engine(project, {"AIE_HOME": str(home)}, home=home),
        session_id="ses-ro",
    )
    denied = readonly.execute("start_job", {"command": "python -c \"print(1)\""})
    assert denied["ok"] is False


def test_jobs_cli_start_poll_and_block(tmp_path: Path) -> None:
    home = tmp_path / "home"
    project = tmp_path / "project"
    home.mkdir()
    project.mkdir()
    env = os.environ.copy()
    env["AIE_HOME"] = str(home)
    start = subprocess.run(
        [
            sys.executable,
            "-m",
            "aie.adk",
            "--home",
            str(home),
            "--project",
            str(project),
            "jobs",
            "start",
            "--command-line",
            f'{sys.executable} -c "print(\'cli-job\')"',
        ],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert start.returncode == 0, start.stderr
    payload = json.loads(start.stdout)
    job_id = payload["job"]["job_id"]
    poll = subprocess.run(
        [
            sys.executable,
            "-m",
            "aie.adk",
            "--home",
            str(home),
            "--project",
            str(project),
            "jobs",
            "poll",
            "--id",
            job_id,
            "--timeout",
            "8",
        ],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert poll.returncode == 0, poll.stderr
    body = json.loads(poll.stdout)
    assert body["job"]["status"] == "completed"
    blocked = subprocess.run(
        [
            sys.executable,
            "-m",
            "aie.adk",
            "--home",
            str(home),
            "--project",
            str(project),
            "jobs",
            "start",
            "--command-line",
            "rm -rf wipe-me",
        ],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    blocked_body = json.loads(blocked.stdout)
    assert blocked_body["ok"] is False
    assert blocked_body.get("blocked") is True
