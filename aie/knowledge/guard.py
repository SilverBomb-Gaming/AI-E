"""The only command builder for model calls.

``gpu_guard run`` is the parent process. The Ollama or Colibri client is a
child after ``--``. This module does not open a socket.
"""

from __future__ import annotations

import os
import shlex
import subprocess
from dataclasses import dataclass
from typing import Callable, Mapping, Sequence

from .config import (
    DEFAULT_JOB_TYPE,
    KnowledgeConfigError,
    colibri_base_url,
    colibri_model_id,
    config_path_from_env,
    inference_backend,
    ollama_base_url,
    read_config_file,
)
from .models import KnowledgeError

EXIT_DEFERRED = 75
_JOB_TYPES = frozenset({"nvenc_render", "nvdec_analysis", "gpu_analysis"})
_TRUE = frozenset({"1", "true", "yes", "on"})
_FALSE = frozenset({"0", "false", "no", "off"})

Runner = Callable[[Sequence[str]], "GuardResult"]


class GuardNotConfigured(KnowledgeError):
    """A model call was requested without ``AIE_GPU_GUARD_CMD``."""


@dataclass(frozen=True)
class GuardResult:
    returncode: int
    stdout: str
    stderr: str

    @property
    def deferred(self) -> bool:
        return self.returncode == EXIT_DEFERRED


@dataclass(frozen=True)
class GuardSettings:
    command: str
    job_type: str
    vram_mb: int
    est_min: int
    no_wait: bool
    cpu_fallback: bool
    ollama_base_url: str
    inference_backend: str = "ollama"
    colibri_base_url: str = "http://127.0.0.1:8000/v1"
    colibri_model: str = "glm-5.2-colibri"


def load_guard_settings(env: Mapping[str, str] | None = None) -> GuardSettings:
    """Read guard settings. An excluded embed model in the same file is ignored."""

    environ = os.environ if env is None else env
    values: Mapping[str, object] = {}
    if str(environ.get("AIE_KNOWLEDGE_CONFIG") or "").strip():
        values = read_config_file(config_path_from_env(environ))
    job_type = _pick(environ, values, "AIE_GPU_GUARD_JOB_TYPE", "gpu_guard_job_type", DEFAULT_JOB_TYPE).lower()
    if job_type not in _JOB_TYPES:
        raise KnowledgeConfigError("gpu_guard job type is not supported")
    return GuardSettings(
        command=_pick(environ, values, "AIE_GPU_GUARD_CMD", "gpu_guard_cmd", ""),
        job_type=job_type,
        vram_mb=_nonnegative(_pick(environ, values, "AIE_GPU_GUARD_VRAM_MB", "gpu_guard_vram_mb", "0"), label="vram_mb"),
        est_min=_positive(_pick(environ, values, "AIE_GPU_GUARD_EST_MIN", "gpu_guard_est_min", "1"), label="est_min"),
        no_wait=_bool(_pick(environ, values, "AIE_GPU_GUARD_NO_WAIT", "gpu_guard_no_wait", "true"), label="no_wait"),
        cpu_fallback=_bool(_pick(environ, values, "AIE_RAG_CPU_FALLBACK", "cpu_fallback", "false"), label="cpu fallback"),
        ollama_base_url=ollama_base_url(environ, values).rstrip("/"),
        inference_backend=inference_backend(environ, values),
        colibri_base_url=colibri_base_url(environ, values),
        colibri_model=colibri_model_id(environ, values),
    )


def build_guard_argv(
    settings: GuardSettings,
    *,
    child: Sequence[str],
    fallback_child: Sequence[str] | None,
    name: str,
) -> list[str]:
    """Return ``gpu_guard run ... -- <child>``. The fallback stays inside the guard."""

    command = settings.command.strip()
    if not command:
        raise GuardNotConfigured("gpu_guard command is not configured")
    argv = shlex.split(command, posix=(os.name != "nt"))
    argv.extend(
        [
            "run",
            "--job-type",
            settings.job_type,
            "--vram-mb",
            str(settings.vram_mb),
            "--est-min",
            str(settings.est_min),
            "--name",
            name,
        ]
    )
    if settings.no_wait:
        argv.append("--no-wait")
    if settings.cpu_fallback and fallback_child:
        argv.extend(["--cpu-fallback", shlex.join(list(fallback_child))])
    argv.append("--")
    argv.extend(child)
    return argv


def run_guarded(argv: Sequence[str], *, runner: Runner) -> GuardResult:
    try:
        return runner(list(argv))
    except OSError as exc:
        return GuardResult(127, "", exc.__class__.__name__)


def subprocess_runner(*, timeout: float) -> Runner:
    def run(argv: Sequence[str]) -> GuardResult:
        try:
            completed = subprocess.run(
                list(argv),
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except subprocess.TimeoutExpired:
            return GuardResult(124, "", "timeout")
        return GuardResult(completed.returncode, completed.stdout or "", completed.stderr or "")

    return run


def _pick(
    environ: Mapping[str, str],
    values: Mapping[str, object],
    env_key: str,
    file_key: str,
    default: str,
) -> str:
    if env_key in environ:
        return str(environ.get(env_key) or "").strip()
    raw = values.get(file_key)
    if isinstance(raw, bool):
        return "true" if raw else "false"
    if isinstance(raw, int) and not isinstance(raw, bool):
        return str(raw)
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return default


def _bool(value: str, *, label: str) -> bool:
    text = value.strip().lower()
    if text in _TRUE:
        return True
    if text in _FALSE:
        return False
    raise KnowledgeConfigError(f"{label} must be true or false")


def _positive(value: str, *, label: str) -> int:
    number = _integer(value, label=label)
    if number < 1:
        raise KnowledgeConfigError(f"{label} must be a positive integer")
    return number


def _nonnegative(value: str, *, label: str) -> int:
    number = _integer(value, label=label)
    if number < 0:
        raise KnowledgeConfigError(f"{label} must be zero or a positive integer")
    return number


def _integer(value: str, *, label: str) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError) as exc:
        raise KnowledgeConfigError(f"{label} must be an integer") from exc
