from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def test_python_m_aie_dispatches_to_adk(tmp_path: Path) -> None:
    (tmp_path / "home").mkdir()
    (tmp_path / "project").mkdir()
    completed = subprocess.run(
        [
            sys.executable,
            "-m",
            "aie",
            "adk",
            "--home",
            str(tmp_path / "home"),
            "--project",
            str(tmp_path / "project"),
            "status",
        ],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0, completed.stderr
    payload = json.loads(completed.stdout)
    assert payload["ok"] is True
    assert payload["backend"]["name"] == "mock"


def test_adk_cli_backends_and_memory_config(tmp_path: Path) -> None:
    completed = subprocess.run(
        [sys.executable, "-m", "aie.adk", "--home", str(tmp_path / "home"), "backends"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0, completed.stderr
    payload = json.loads(completed.stdout)
    assert payload["backend"]["name"] == "mock"
    memory = subprocess.run(
        [sys.executable, "-m", "aie.adk", "mcp", "memory-config"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
    )
    assert memory.returncode == 0, memory.stderr
    body = json.loads(memory.stdout)
    command = body["server"]["command"]
    assert command[-1] == "aie.memory.mcp_server"


def test_operator_cli_adk_flag_keeps_existing_parser(tmp_path: Path) -> None:
    help_run = subprocess.run(
        [sys.executable, "-m", "app.cli.chat", "--help"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
    )
    assert help_run.returncode == 0, help_run.stderr
    assert "--debug" in help_run.stdout
    assert "--chat-id" in help_run.stdout
    env = dict(**{key: value for key, value in __import__("os").environ.items()})
    env["AIE_HOME"] = str(tmp_path / "home")
    completed = subprocess.run(
        [sys.executable, "-m", "app.cli.chat", "--adk", "--adk-prompt", "hello from operator cli"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    assert completed.returncode == 0, completed.stderr
    payload = json.loads(completed.stdout)
    assert payload["ok"] is True
    assert "Mock ADK reply" in payload["reply"]
