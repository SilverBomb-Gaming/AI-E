"""Detached background jobs for long local commands.

``run_command`` still defaults to a 15 second timeout. Renders and other
long processes start here instead: a wrapper is launched detached, stdout
and stderr go to ``job.log``, and the exit code is written to
``done.marker``. Callers poll status without blocking the ADK turn.

Job files live under ``$AIE_HOME/jobs/<id>/`` or ``AIE_JOBS_DIR``. Nothing
here assumes a drive letter, a machine name, or a Unix-only temp path.
"""

from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from .errors import AdkError
from .hooks import DESTRUCTIVE_PATTERNS
from .paths import jobs_dir, resolve_aie_home

STATUSES = ("queued", "running", "completed", "failed", "cancelled")
DONE_MARKER = "done.marker"
LOG_NAME = "job.log"
META_NAME = "meta.json"
CANCEL_NAME = "cancel.flag"
_JOB_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


@dataclass(frozen=True)
class JobRecord:
    job_id: str
    command: str
    cwd: str
    pid: int
    status: str
    exit_code: int | None
    log_path: str
    done_marker: str
    job_dir: str
    started_at: float
    finished_at: float | None = None
    child_pid: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "command": self.command,
            "cwd": self.cwd,
            "pid": self.pid,
            "child_pid": self.child_pid,
            "status": self.status,
            "exit_code": self.exit_code,
            "log_path": self.log_path,
            "done_marker": self.done_marker,
            "job_dir": self.job_dir,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "done": self.status in {"completed", "failed", "cancelled"},
        }


def enforce_job_command(command: str, env: Mapping[str, str] | None = None) -> None:
    """Reject destructive commands and blocked-root writes before launch."""

    text = str(command or "").strip()
    if not text:
        raise AdkError("command is required")
    for pattern in DESTRUCTIVE_PATTERNS:
        if pattern.search(text):
            raise AdkError(f"blocked destructive command: {text}")
    environ = os.environ if env is None else env
    haystack = text.replace("\\", "/")
    for key in ("AIE_BLOCKED_ROOTS", "AIE_PROTECTED_DRIVES", "AIE_PROTECTED_PATHS"):
        raw = str(environ.get(key) or "").strip()
        if not raw:
            continue
        for part in raw.split(os.pathsep):
            root = part.strip()
            if not root:
                continue
            resolved = str(Path(root).expanduser())
            posix = Path(root).expanduser().as_posix()
            if root in text or resolved in text or posix in haystack:
                raise AdkError(f"blocked command targeting blocked root: {root}")


def start_job(
    command: str,
    *,
    cwd: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
    job_id: str | None = None,
) -> JobRecord:
    enforce_job_command(command, env)
    workdir = Path(cwd).expanduser().resolve() if cwd else Path.cwd().resolve()
    if not workdir.is_dir():
        raise AdkError(f"job cwd is not a directory: {workdir}")
    root = jobs_dir(env, home=home)
    root.mkdir(parents=True, exist_ok=True)
    ident = str(job_id or f"job_{uuid.uuid4().hex[:12]}")
    if not _JOB_ID.match(ident):
        raise AdkError("job id must be letters, digits, dot, underscore, or hyphen")
    job_path = root / ident
    if job_path.exists():
        raise AdkError(f"job already exists: {ident}")
    job_path.mkdir(parents=True, exist_ok=False)
    log_path = job_path / LOG_NAME
    marker = job_path / DONE_MARKER
    started = time.time()
    meta = {
        "job_id": ident,
        "command": str(command),
        "cwd": str(workdir),
        "pid": 0,
        "child_pid": None,
        "status": "queued",
        "exit_code": None,
        "log_path": str(log_path),
        "done_marker": str(marker),
        "job_dir": str(job_path),
        "started_at": started,
        "finished_at": None,
    }
    _write_json(job_path / META_NAME, meta)
    log_path.write_text("", encoding="utf-8")
    worker_env = os.environ.copy()
    if env:
        worker_env.update({str(key): str(value) for key, value in env.items()})
    worker_env["AIE_HOME"] = str(resolve_aie_home(env, home=home))
    worker_env["AIE_JOB_DIR"] = str(job_path)
    repo_root = str(Path(__file__).resolve().parents[2])
    existing_path = str(worker_env.get("PYTHONPATH") or "")
    worker_env["PYTHONPATH"] = repo_root if not existing_path else repo_root + os.pathsep + existing_path
    popen_kwargs: dict[str, Any] = {
        "cwd": str(workdir),
        "env": worker_env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": os.name != "nt",
    }
    if os.name == "nt":
        flags = 0
        flags |= getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        flags |= getattr(subprocess, "DETACHED_PROCESS", 0)
        flags |= getattr(subprocess, "CREATE_NO_WINDOW", 0)
        popen_kwargs["creationflags"] = flags
    else:
        popen_kwargs["start_new_session"] = True
    proc = subprocess.Popen(
        [sys.executable, "-m", "aie.adk.jobs", "worker", "--job-dir", str(job_path)],
        **popen_kwargs,
    )
    meta["pid"] = int(proc.pid)
    meta["status"] = "running"
    _write_json(job_path / META_NAME, meta)
    return job_status(ident, env=env, home=home)


def job_status(
    job_id: str,
    *,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
) -> JobRecord:
    job_path = _job_path(job_id, env=env, home=home)
    meta = _read_json(job_path / META_NAME)
    marker = job_path / DONE_MARKER
    cancel_flag = job_path / CANCEL_NAME
    pid = int(meta.get("pid") or 0)
    child_pid = meta.get("child_pid")
    child_pid_i = int(child_pid) if child_pid else None
    status = str(meta.get("status") or "queued")
    exit_code = meta.get("exit_code")
    finished_at = meta.get("finished_at")
    if marker.is_file():
        done = _read_json(marker)
        exit_code = int(done.get("exit_code") if done.get("exit_code") is not None else 1)
        finished_at = float(done.get("finished_at") or time.time())
        if cancel_flag.is_file() or str(done.get("status") or "") == "cancelled":
            status = "cancelled"
        elif exit_code == 0:
            status = "completed"
        else:
            status = "failed"
        meta["status"] = status
        meta["exit_code"] = exit_code
        meta["finished_at"] = finished_at
        _write_json(job_path / META_NAME, meta)
    elif cancel_flag.is_file() and not _pid_alive(pid):
        status = "cancelled"
        exit_code = int(exit_code) if exit_code is not None else -1
        finished_at = float(finished_at or time.time())
        meta["status"] = status
        meta["exit_code"] = exit_code
        meta["finished_at"] = finished_at
        _write_json(job_path / META_NAME, meta)
        if not marker.is_file():
            _write_json(
                marker,
                {"exit_code": exit_code, "status": "cancelled", "finished_at": finished_at},
            )
    elif pid and _pid_alive(pid):
        status = "running"
    elif status in {"queued", "running"}:
        status = "failed"
        exit_code = int(exit_code) if exit_code is not None else 1
        finished_at = float(finished_at or time.time())
        meta["status"] = status
        meta["exit_code"] = exit_code
        meta["finished_at"] = finished_at
        _write_json(job_path / META_NAME, meta)
    return JobRecord(
        job_id=str(meta.get("job_id") or job_id),
        command=str(meta.get("command") or ""),
        cwd=str(meta.get("cwd") or ""),
        pid=pid,
        status=status,
        exit_code=None if exit_code is None else int(exit_code),
        log_path=str(meta.get("log_path") or (job_path / LOG_NAME)),
        done_marker=str(meta.get("done_marker") or marker),
        job_dir=str(job_path),
        started_at=float(meta.get("started_at") or 0),
        finished_at=None if finished_at is None else float(finished_at),
        child_pid=child_pid_i,
    )


def job_logs(
    job_id: str,
    *,
    tail: int = 80,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
) -> dict[str, Any]:
    record = job_status(job_id, env=env, home=home)
    path = Path(record.log_path)
    text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
    lines = text.splitlines()
    limit = max(1, int(tail or 80))
    clipped = lines[-limit:]
    return {
        "ok": True,
        "job_id": record.job_id,
        "status": record.status,
        "log_path": record.log_path,
        "tail": clipped,
        "text": "\n".join(clipped),
        "lines": len(lines),
    }


def cancel_job(
    job_id: str,
    *,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
) -> JobRecord:
    record = job_status(job_id, env=env, home=home)
    job_path = Path(record.job_dir)
    (job_path / CANCEL_NAME).write_text("cancel\n", encoding="utf-8")
    if record.status in {"completed", "failed", "cancelled"}:
        return job_status(job_id, env=env, home=home)
    _terminate_pid(record.pid)
    if record.child_pid:
        _terminate_pid(record.child_pid)
    deadline = time.time() + 3.0
    while time.time() < deadline:
        current = job_status(job_id, env=env, home=home)
        if current.status in {"completed", "failed", "cancelled"} or not _pid_alive(record.pid):
            break
        time.sleep(0.05)
    if not (job_path / DONE_MARKER).is_file():
        finished = time.time()
        _write_json(
            job_path / DONE_MARKER,
            {"exit_code": -1, "status": "cancelled", "finished_at": finished},
        )
    meta = _read_json(job_path / META_NAME)
    meta["status"] = "cancelled"
    meta["exit_code"] = -1
    meta["finished_at"] = time.time()
    _write_json(job_path / META_NAME, meta)
    return job_status(job_id, env=env, home=home)


def poll_job(
    job_id: str,
    *,
    timeout: float | None = None,
    interval: float = 0.2,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
) -> JobRecord:
    deadline = None if timeout is None else time.time() + max(0.0, float(timeout))
    while True:
        record = job_status(job_id, env=env, home=home)
        if record.status in {"completed", "failed", "cancelled"}:
            return record
        if deadline is not None and time.time() >= deadline:
            return record
        time.sleep(max(0.05, float(interval)))


def list_jobs(
    *,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
) -> tuple[JobRecord, ...]:
    root = jobs_dir(env, home=home)
    if not root.is_dir():
        return ()
    records = []
    for child in sorted(root.iterdir()):
        if (child / META_NAME).is_file():
            records.append(job_status(child.name, env=env, home=home))
    return tuple(records)


def run_worker(job_dir: str | Path) -> int:
    job_path = Path(job_dir).expanduser().resolve()
    meta = _read_json(job_path / META_NAME)
    command = str(meta.get("command") or "")
    cwd = str(meta.get("cwd") or job_path)
    log_path = Path(str(meta.get("log_path") or (job_path / LOG_NAME)))
    marker = Path(str(meta.get("done_marker") or (job_path / DONE_MARKER)))
    cancel_flag = job_path / CANCEL_NAME
    log_path.parent.mkdir(parents=True, exist_ok=True)
    exit_code = 1
    child_pid = None
    try:
        with log_path.open("a", encoding="utf-8", errors="replace") as log:
            log.write(f"job start {meta.get('job_id')}\n")
            log.flush()
            proc = subprocess.Popen(
                command,
                cwd=cwd,
                shell=True,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            child_pid = int(proc.pid)
            meta["child_pid"] = child_pid
            meta["status"] = "running"
            _write_json(job_path / META_NAME, meta)
            while True:
                code = proc.poll()
                if code is not None:
                    exit_code = int(code)
                    break
                if cancel_flag.is_file():
                    _terminate_pid(child_pid)
                    try:
                        proc.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                    exit_code = -1
                    break
                time.sleep(0.05)
            log.write(f"job exit {exit_code}\n")
    except Exception as exc:
        exit_code = 1
        with log_path.open("a", encoding="utf-8", errors="replace") as log:
            log.write(f"job error {exc}\n")
    finished = time.time()
    status = "cancelled" if cancel_flag.is_file() else ("completed" if exit_code == 0 else "failed")
    _write_json(marker, {"exit_code": exit_code, "status": status, "finished_at": finished, "child_pid": child_pid})
    meta["status"] = status
    meta["exit_code"] = exit_code
    meta["finished_at"] = finished
    meta["child_pid"] = child_pid
    _write_json(job_path / META_NAME, meta)
    return 0 if status == "completed" else 1


def _job_path(job_id: str, *, env: Mapping[str, str] | None, home: Path | None) -> Path:
    ident = str(job_id or "").strip()
    if not _JOB_ID.match(ident):
        raise AdkError(f"invalid job id: {job_id}")
    path = jobs_dir(env, home=home) / ident
    if not (path / META_NAME).is_file():
        raise AdkError(f"unknown job: {ident}")
    return path


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        completed = subprocess.run(
            ["tasklist", "/FI", f"PID eq {pid}"],
            capture_output=True,
            text=True,
            check=False,
        )
        return str(pid) in (completed.stdout or "")
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def _terminate_pid(pid: int) -> None:
    if pid <= 0:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"],
            capture_output=True,
            text=True,
            check=False,
        )
        return
    try:
        os.killpg(pid, signal.SIGTERM)
    except OSError:
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            return
    deadline = time.time() + 1.5
    while time.time() < deadline and _pid_alive(pid):
        time.sleep(0.05)
    if _pid_alive(pid):
        try:
            os.killpg(pid, signal.SIGKILL)
        except OSError:
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                return


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise AdkError(f"job file is not an object: {path}")
    return payload


def _write_json(path: Path, payload: Mapping[str, Any]) -> None:
    path.write_text(json.dumps(dict(payload), indent=2, sort_keys=True) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) >= 3 and args[0] == "worker" and args[1] == "--job-dir":
        return run_worker(args[2])
    sys.stderr.write("usage: python -m aie.adk.jobs worker --job-dir DIR\n")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
