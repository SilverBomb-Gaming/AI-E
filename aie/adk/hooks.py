"""Layer 3: deterministic lifecycle hooks.

Event fires, matchers check, then a built-in Python guardrail or a local
command runs. Hooks are not a model. Results are allow, block, or annotate.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from .errors import AdkError
from .paths import builtin_root, hooks_config_paths, resolve_aie_home, resolve_project_dir

EVENTS = ("PreToolUse", "PostToolUse", "SessionStart", "Stop", "SubagentStop")
DECISIONS = ("allow", "block", "annotate")
DEFAULT_TIMEOUT = 5.0

DESTRUCTIVE_PATTERNS = (
    re.compile(r"\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b"),
    re.compile(r"\brm\s+-rf\b"),
    re.compile(r"\brmdir\s+/s\b", re.IGNORECASE),
    re.compile(r"\bdel\s+/[fs]\b", re.IGNORECASE),
    re.compile(r"\bformat\s+[A-Za-z]:", re.IGNORECASE),
    re.compile(r"\bmkfs(\.|$|\s)"),
    re.compile(r"\bdd\s+if="),
    re.compile(r":\(\)\s*\{\s*:\|:&\s*\};:"),
)


@dataclass(frozen=True)
class HookRule:
    id: str
    event: str
    matcher: dict[str, Any]
    action: dict[str, Any]
    enabled: bool = True
    timeout: float = DEFAULT_TIMEOUT
    source: str = "config"

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "event": self.event,
            "matcher": dict(self.matcher),
            "action": dict(self.action),
            "enabled": self.enabled,
            "timeout": self.timeout,
            "source": self.source,
        }


@dataclass
class HookEvent:
    name: str
    tool: str = ""
    command: str = ""
    path: str = ""
    arguments: dict[str, Any] = field(default_factory=dict)
    result: Any = None
    session_id: str = ""
    extra: dict[str, Any] = field(default_factory=dict)

    def to_payload(self) -> dict[str, Any]:
        return {
            "event": self.name,
            "tool": self.tool,
            "command": self.command,
            "path": self.path,
            "arguments": self.arguments,
            "result": self.result,
            "session_id": self.session_id,
            "extra": self.extra,
        }


@dataclass(frozen=True)
class HookOutcome:
    hook_id: str
    decision: str
    message: str = ""
    annotations: tuple[str, ...] = ()
    elapsed_ms: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "hook_id": self.hook_id,
            "decision": self.decision,
            "message": self.message,
            "annotations": list(self.annotations),
            "elapsed_ms": self.elapsed_ms,
        }


@dataclass(frozen=True)
class HookDecision:
    decision: str
    outcomes: tuple[HookOutcome, ...]
    annotations: tuple[str, ...]

    @property
    def blocked(self) -> bool:
        return self.decision == "block"

    def to_dict(self) -> dict[str, Any]:
        return {
            "decision": self.decision,
            "blocked": self.blocked,
            "annotations": list(self.annotations),
            "outcomes": [item.to_dict() for item in self.outcomes],
        }


BuiltinFn = Callable[[HookEvent, Mapping[str, Any]], HookOutcome]


class HookEngine:
    def __init__(
        self,
        rules: Sequence[HookRule],
        *,
        project: Path,
        home: Path,
        builtins: Mapping[str, BuiltinFn] | None = None,
    ) -> None:
        self.rules = tuple(rules)
        self.project = project
        self.home = home
        self.builtins = dict(builtins or BUILTIN_GUARDRAILS)

    def fire(self, event: HookEvent) -> HookDecision:
        if event.name not in EVENTS:
            raise AdkError(f"unknown hook event: {event.name}")
        outcomes: list[HookOutcome] = []
        annotations: list[str] = []
        blocked = False
        for rule in self.rules:
            if not rule.enabled or rule.event != event.name:
                continue
            if not matcher_matches(rule.matcher, event):
                continue
            outcome = self._run_rule(rule, event)
            outcomes.append(outcome)
            annotations.extend(outcome.annotations)
            if outcome.message and outcome.decision == "annotate":
                annotations.append(outcome.message)
            if outcome.decision == "block":
                blocked = True
                break
        decision = "block" if blocked else ("annotate" if annotations else "allow")
        return HookDecision(decision=decision, outcomes=tuple(outcomes), annotations=tuple(annotations))

    def _run_rule(self, rule: HookRule, event: HookEvent) -> HookOutcome:
        started = time.monotonic()
        action_type = str(rule.action.get("type") or "builtin")
        try:
            if action_type == "builtin":
                name = str(rule.action.get("name") or "")
                handler = self.builtins.get(name)
                if handler is None:
                    outcome = HookOutcome(rule.id, "block", f"unknown builtin hook: {name}")
                else:
                    action = dict(rule.action)
                    action.setdefault("home", str(self.home))
                    action.setdefault("project", str(self.project))
                    outcome = handler(event, action)
                    outcome = HookOutcome(
                        rule.id,
                        outcome.decision,
                        outcome.message,
                        outcome.annotations,
                    )
            elif action_type == "command":
                outcome = _run_command_hook(rule, event, project=self.project)
            else:
                outcome = HookOutcome(rule.id, "block", f"unknown hook action type: {action_type}")
        except subprocess.TimeoutExpired:
            outcome = HookOutcome(rule.id, "block", f"hook timed out after {rule.timeout}s")
        except Exception as exc:  # deterministic fail-closed
            outcome = HookOutcome(rule.id, "block", f"hook failed: {exc}")
        elapsed = int((time.monotonic() - started) * 1000)
        return HookOutcome(outcome.hook_id, outcome.decision, outcome.message, outcome.annotations, elapsed)


def matcher_matches(matcher: Mapping[str, Any] | None, event: HookEvent) -> bool:
    rules = dict(matcher or {})
    if not rules or rules.get("wildcard") in {True, "*", "true"}:
        tool_pattern = str(rules.get("tool") or "*")
    else:
        tool_pattern = str(rules.get("tool") or "*")
    if event.tool and not _glob(tool_pattern, event.tool):
        if not (event.tool.startswith("mcp__") and _glob(tool_pattern, "mcp__*")):
            return False
    if not event.tool and tool_pattern not in {"*", ""}:
        if event.name in {"PreToolUse", "PostToolUse"}:
            return False
    command_pattern = str(rules.get("command_pattern") or rules.get("command") or "")
    if command_pattern:
        haystack = event.command or str(event.arguments.get("command") or "")
        if not re.search(command_pattern, haystack):
            return False
    path_pattern = str(rules.get("path_pattern") or rules.get("path") or "")
    if path_pattern:
        haystack = event.path or str(event.arguments.get("path") or "")
        if not _glob(path_pattern, haystack) and not re.search(path_pattern, haystack):
            return False
    return True


def load_hooks(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra_files: Sequence[Path] = (),
    include_builtin: bool = True,
) -> tuple[HookRule, ...]:
    rules: list[HookRule] = []
    if include_builtin:
        builtin_file = builtin_root() / "hooks" / "hooks.json"
        rules.extend(_read_hook_file(builtin_file, source="builtin"))
    for path, source in (
        *[(item, "global" if index == 0 else "project") for index, item in enumerate(hooks_config_paths(project, env, home=home))],
        *[(item, "plugin") for item in extra_files],
    ):
        rules.extend(_read_hook_file(path, source=source))
    return tuple(rules)


def default_engine(
    project: str | Path | None = None,
    env: Mapping[str, str] | None = None,
    *,
    home: Path | None = None,
    extra_files: Sequence[Path] = (),
) -> HookEngine:
    project_dir = resolve_project_dir(project)
    adk_home = resolve_aie_home(env, home=home)
    return HookEngine(
        load_hooks(project_dir, env, home=home, extra_files=extra_files),
        project=project_dir,
        home=adk_home,
    )


def builtin_block_destructive(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    command = event.command or str(event.arguments.get("command") or "")
    extra = action.get("patterns")
    patterns = list(DESTRUCTIVE_PATTERNS)
    if isinstance(extra, list):
        patterns.extend(re.compile(str(item)) for item in extra)
    for pattern in patterns:
        if pattern.search(command):
            return HookOutcome(
                "block_destructive",
                "block",
                f"blocked destructive command: {command}",
            )
    return HookOutcome("block_destructive", "allow")


def builtin_protect_paths(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    path_text = event.path or str(event.arguments.get("path") or "")
    if not path_text:
        return HookOutcome("protect_paths", "allow")
    protected = _protected_paths(action)
    if not protected:
        return HookOutcome("protect_paths", "allow")
    try:
        target = Path(path_text).expanduser()
        if not target.is_absolute():
            target = Path.cwd() / target
        resolved = target.resolve()
    except OSError:
        return HookOutcome("protect_paths", "block", f"could not resolve path: {path_text}")
    write_tools = {"write_file", "edit_file", "delete_file"}
    if event.tool and event.tool not in write_tools and not event.tool.startswith("mcp__"):
        if event.tool != "run_command":
            return HookOutcome("protect_paths", "allow")
    for root in protected:
        if _is_relative_to(resolved, root):
            return HookOutcome("protect_paths", "block", f"blocked write to protected path: {resolved}")
    if event.tool == "run_command":
        command = event.command or str(event.arguments.get("command") or "")
        for root in protected:
            if str(root) in command or root.as_posix() in command.replace("\\", "/"):
                return HookOutcome("protect_paths", "block", f"blocked command targeting protected path: {root}")
    return HookOutcome("protect_paths", "allow")


def builtin_auto_lint(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    path_text = event.path or str(event.arguments.get("path") or "")
    if not path_text.endswith(".py"):
        return HookOutcome("auto_lint", "allow")
    path = Path(path_text)
    if not path.is_file():
        return HookOutcome("auto_lint", "annotate", f"auto-lint skipped; file missing: {path_text}")
    timeout = float(action.get("timeout") or DEFAULT_TIMEOUT)
    completed = subprocess.run(
        [sys.executable, "-m", "py_compile", str(path)],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    if completed.returncode == 0:
        return HookOutcome("auto_lint", "annotate", f"auto-lint passed: {path.name}", (f"lint-ok:{path.name}",))
    detail = (completed.stderr or completed.stdout or "py_compile failed").strip()
    return HookOutcome("auto_lint", "annotate", f"auto-lint failed: {detail}", (f"lint-fail:{path.name}",))


def builtin_protect_blocked_roots(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    """Block writes and deletes under env-configured roots. No drive letter is hardcoded."""

    path_text = event.path or str(event.arguments.get("path") or "")
    command = event.command or str(event.arguments.get("command") or "")
    roots = _blocked_roots(action)
    if not roots:
        return HookOutcome("protect_blocked_roots", "allow")
    write_tools = {"write_file", "edit_file", "delete_file", "run_command"}
    if event.tool and event.tool not in write_tools and not str(event.tool).startswith("mcp__"):
        return HookOutcome("protect_blocked_roots", "allow")
    targets: list[Path] = []
    if path_text:
        try:
            target = Path(path_text).expanduser()
            if not target.is_absolute():
                target = Path.cwd() / target
            targets.append(target.resolve())
        except OSError:
            return HookOutcome("protect_blocked_roots", "block", f"could not resolve path: {path_text}")
    haystack = command.replace("\\", "/")
    for root in roots:
        for target in targets:
            if _is_relative_to(target, root):
                return HookOutcome("protect_blocked_roots", "block", f"blocked write to blocked root: {target}")
        if haystack and (str(root) in command or root.as_posix() in haystack):
            return HookOutcome("protect_blocked_roots", "block", f"blocked command targeting blocked root: {root}")
    return HookOutcome("protect_blocked_roots", "allow")


def builtin_preflight_qa(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    """Session pre-flight: writable ADK home and loopback-only live backends."""

    home = Path(str(action.get("home") or "")).expanduser() if action.get("home") else resolve_aie_home()
    try:
        home.mkdir(parents=True, exist_ok=True)
        probe = home / ".preflight-write"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
    except OSError as exc:
        return HookOutcome("preflight_qa", "block", f"pre-flight QA failed: ADK home is not writable ({exc})")
    backend = str(os.environ.get("AIE_ADK_BACKEND") or "mock").strip().lower() or "mock"
    if backend not in {"", "mock", "scripted"}:
        try:
            from .backends import load_backend

            load_backend(backend)
        except Exception as exc:
            return HookOutcome("preflight_qa", "block", f"pre-flight QA failed: {exc}")
    return HookOutcome(
        "preflight_qa",
        "annotate",
        f"pre-flight QA passed for backend {backend}",
        ("preflight-ok",),
    )


def builtin_audit_capture(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    home = Path(str(action.get("home") or "")).expanduser() if action.get("home") else resolve_aie_home()
    log_dir = home / "hooks"
    log_dir.mkdir(parents=True, exist_ok=True)
    record = {
        "event": event.name,
        "session_id": event.session_id,
        "tool": event.tool,
        "path": event.path,
        "ok": _result_ok(event.result),
    }
    log_path = log_dir / "audit.log"
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=True, sort_keys=True) + "\n")
    return HookOutcome("audit_capture", "annotate", f"audit captured {event.tool or event.name}", ("audit-captured",))


def builtin_stop_notify(event: HookEvent, action: Mapping[str, Any]) -> HookOutcome:
    home = Path(str(action.get("home") or "")).expanduser() if action.get("home") else None
    if home is None:
        home = resolve_aie_home()
    log_dir = home / "hooks"
    log_dir.mkdir(parents=True, exist_ok=True)
    record = {
        "event": event.name,
        "session_id": event.session_id,
        "tool": event.tool,
        "message": str(action.get("message") or "session stopped"),
    }
    log_path = log_dir / "stop.log"
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=True, sort_keys=True) + "\n")
    return HookOutcome("stop_notify", "annotate", f"stop notification written to {log_path}")


BUILTIN_GUARDRAILS: dict[str, BuiltinFn] = {
    "block_destructive": builtin_block_destructive,
    "protect_paths": builtin_protect_paths,
    "protect_blocked_roots": builtin_protect_blocked_roots,
    "preflight_qa": builtin_preflight_qa,
    "audit_capture": builtin_audit_capture,
    "auto_lint": builtin_auto_lint,
    "stop_notify": builtin_stop_notify,
}


def _protected_paths(action: Mapping[str, Any]) -> tuple[Path, ...]:
    values: list[str] = []
    configured = action.get("paths")
    if isinstance(configured, list):
        values.extend(str(item) for item in configured)
    env_value = str(os.environ.get("AIE_PROTECTED_PATHS") or "").strip()
    if env_value:
        values.extend(part for part in env_value.split(os.pathsep) if part.strip())
    return _resolve_roots(values)


def _blocked_roots(action: Mapping[str, Any]) -> tuple[Path, ...]:
    values: list[str] = []
    configured = action.get("paths") or action.get("roots")
    if isinstance(configured, list):
        values.extend(str(item) for item in configured)
    for key in ("AIE_BLOCKED_ROOTS", "AIE_PROTECTED_DRIVES"):
        env_value = str(os.environ.get(key) or "").strip()
        if env_value:
            values.extend(part for part in env_value.split(os.pathsep) if part.strip())
    return _resolve_roots(values)


def _resolve_roots(values: Sequence[str]) -> tuple[Path, ...]:
    roots = []
    for item in values:
        path = Path(item).expanduser()
        if not path.is_absolute():
            path = Path.cwd() / path
        roots.append(path.resolve())
    return tuple(roots)


def _result_ok(result: Any) -> bool | None:
    if isinstance(result, Mapping):
        if "ok" in result:
            return bool(result.get("ok"))
        if result.get("blocked"):
            return False
    return None


def _run_command_hook(rule: HookRule, event: HookEvent, *, project: Path) -> HookOutcome:
    command = rule.action.get("command")
    if not command:
        return HookOutcome(rule.id, "block", "hook command is empty")
    payload = json.dumps(event.to_payload(), ensure_ascii=True)
    env = os.environ.copy()
    env["AIE_HOOK_EVENT"] = event.name
    env["AIE_HOOK_PAYLOAD"] = payload
    timeout = float(rule.timeout or DEFAULT_TIMEOUT)
    if isinstance(command, list):
        completed = subprocess.run(
            [str(part) for part in command],
            cwd=project,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=env,
            check=False,
            input=payload,
        )
    else:
        completed = subprocess.run(
            str(command),
            cwd=project,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=env,
            check=False,
            shell=True,
            input=payload,
        )
    stdout = (completed.stdout or "").strip()
    parsed = _parse_hook_stdout(stdout)
    if parsed is not None:
        decision = parsed.get("decision") if parsed.get("decision") in DECISIONS else "allow"
        message = str(parsed.get("message") or stdout)
        annotations = tuple(str(item) for item in parsed.get("annotations") or ())
        if completed.returncode != 0 and decision == "allow":
            decision = "block"
        return HookOutcome(rule.id, str(decision), message, annotations)
    if completed.returncode != 0:
        detail = (completed.stderr or stdout or f"exit {completed.returncode}").strip()
        return HookOutcome(rule.id, "block", detail)
    if stdout:
        return HookOutcome(rule.id, "annotate", stdout)
    return HookOutcome(rule.id, "allow")


def _parse_hook_stdout(stdout: str) -> dict[str, Any] | None:
    if not stdout.startswith("{"):
        return None
    try:
        parsed = json.loads(stdout)
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _read_hook_file(path: Path, *, source: str) -> list[HookRule]:
    if not path.is_file():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    items = payload.get("hooks") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise AdkError(f"hooks file must contain a list: {path}")
    rules: list[HookRule] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        event = str(item.get("event") or "")
        if event not in EVENTS:
            raise AdkError(f"invalid hook event {event!r} in {path}")
        rules.append(
            HookRule(
                id=str(item.get("id") or f"{source}-{index}"),
                event=event,
                matcher=dict(item.get("matcher") or {}),
                action=dict(item.get("action") or {}),
                enabled=bool(item.get("enabled", True)),
                timeout=float(item.get("timeout") or DEFAULT_TIMEOUT),
                source=source,
            )
        )
    return rules


def _glob(pattern: str, value: str) -> bool:
    if pattern in {"", "*"}:
        return True
    return fnmatch.fnmatch(value, pattern) or fnmatch.fnmatch(value.replace("\\", "/"), pattern)


def _is_relative_to(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False
