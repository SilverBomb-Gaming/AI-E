"""Built-in ADK tools and the permission-aware runner."""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from .errors import AdkError, HookBlocked
from .hooks import DESTRUCTIVE_PATTERNS, HookEngine, HookEvent
from .jobs import cancel_job, job_logs, job_status, start_job
from .permissions import PermissionProfile

ToolFn = Callable[[dict[str, Any]], dict[str, Any]]

WRITE_TOOLS = frozenset({"write_file", "delete_file", "recipe_save"})
SHELL_TOOLS = frozenset({"run_command", "start_job", "cancel_job"})
DELEGATE_TOOLS = frozenset({"delegate_subagent", "spawn_team"})


def builtin_tool_schemas() -> list[dict[str, Any]]:
    return [
        _schema("read_file", "Read a UTF-8 file inside the project.", {"path": _str("File path")}, ["path"]),
        _schema("write_file", "Write a UTF-8 file inside the project.", {"path": _str("File path"), "content": _str("File content")}, ["path", "content"]),
        _schema("delete_file", "Delete a file inside the project.", {"path": _str("File path")}, ["path"]),
        _schema("list_dir", "List a directory inside the project.", {"path": _str("Directory path")}, ["path"]),
        _schema("grep", "Search file text inside the project.", {"pattern": _str("Regex"), "path": _str("Root path")}, ["pattern"]),
        _schema("run_command", "Run a local command in the project.", {"command": _str("Command line")}, ["command"]),
        _schema(
            "start_job",
            "Start a detached background job that writes a log and a done marker.",
            {"command": _str("Command line"), "cwd": _str("Working directory inside the project")},
            ["command"],
        ),
        _schema("job_status", "Poll a detached background job.", {"job_id": _str("Job id")}, ["job_id"]),
        _schema(
            "job_logs",
            "Tail the log of a detached background job.",
            {"job_id": _str("Job id"), "tail": _str("Number of lines to return")},
            ["job_id"],
        ),
        _schema("cancel_job", "Cancel a detached background job.", {"job_id": _str("Job id")}, ["job_id"]),
        _schema("recipe_search", "Search the existing local recipe store.", {"project": _str("Project namespace"), "query": _str("Query")}, ["project"]),
        _schema(
            "recipe_save",
            "Save a recipe in the existing local recipe store.",
            {
                "project": _str("Project namespace"),
                "title": _str("Recipe title"),
                "trigger": _str("When to use the recipe"),
                "steps": {"type": "array", "items": {"type": "string"}, "description": "Ordered steps"},
            },
            ["project", "title", "trigger", "steps"],
        ),
        _schema("delegate_subagent", "Delegate a task to an isolated subagent.", {"name": _str("Subagent name"), "task": _str("Task")}, ["name", "task"]),
        _schema("spawn_team", "Run an agent team on a goal.", {"goal": _str("Team goal")}, ["goal"]),
        _schema("load_skill", "Load a matched skill by name.", {"name": _str("Skill name")}, ["name"]),
    ]


class ToolRuntime:
    def __init__(
        self,
        *,
        project: Path,
        profile: PermissionProfile,
        hooks: HookEngine,
        session_id: str,
        extra_handlers: Mapping[str, ToolFn] | None = None,
        allowed: Sequence[str] | None = None,
    ) -> None:
        self.project = project.resolve()
        self.profile = profile
        self.hooks = hooks
        self.session_id = session_id
        self.handlers: dict[str, ToolFn] = {
            "read_file": self._read_file,
            "write_file": self._write_file,
            "delete_file": self._delete_file,
            "list_dir": self._list_dir,
            "grep": self._grep,
            "run_command": self._run_command,
            "start_job": self._start_job,
            "job_status": self._job_status,
            "job_logs": self._job_logs,
            "cancel_job": self._cancel_job,
            "recipe_search": self._recipe_search,
            "recipe_save": self._recipe_save,
        }
        if extra_handlers:
            self.handlers.update(extra_handlers)
        self.allowed = tuple(allowed) if allowed is not None else tuple(self.handlers)

    def available(self) -> tuple[str, ...]:
        names = []
        for name in self.allowed:
            if name not in self.handlers:
                continue
            if name in WRITE_TOOLS and not self.profile.allow_write:
                continue
            if name in SHELL_TOOLS and not self.profile.allow_shell:
                continue
            if name in DELEGATE_TOOLS and not self.profile.allow_delegate:
                continue
            names.append(name)
        return tuple(names)

    def execute(self, name: str, arguments: Mapping[str, Any] | None = None) -> dict[str, Any]:
        args = dict(arguments or {})
        if name not in self.available():
            return {"ok": False, "error": f"tool is not allowed: {name}"}
        event = HookEvent(
            name="PreToolUse",
            tool=name,
            command=str(args.get("command") or ""),
            path=str(args.get("path") or ""),
            arguments=args,
            session_id=self.session_id,
        )
        decision = self.hooks.fire(event)
        if decision.blocked:
            message = decision.outcomes[-1].message if decision.outcomes else "blocked by hook"
            raise HookBlocked(message, hook_id=decision.outcomes[-1].hook_id if decision.outcomes else "", event="PreToolUse")
        try:
            result = self.handlers[name](args)
        except HookBlocked:
            raise
        except Exception as exc:
            result = {"ok": False, "error": str(exc)}
        post = HookEvent(
            name="PostToolUse",
            tool=name,
            command=str(args.get("command") or ""),
            path=str(args.get("path") or ""),
            arguments=args,
            result=result,
            session_id=self.session_id,
        )
        post_decision = self.hooks.fire(post)
        annotations = list(decision.annotations) + list(post_decision.annotations)
        if annotations:
            result = dict(result)
            result["annotations"] = annotations
        return result

    def _resolve(self, path_text: str) -> Path:
        raw = Path(path_text).expanduser()
        target = raw if raw.is_absolute() else (self.project / raw)
        resolved = target.resolve()
        try:
            resolved.relative_to(self.project)
        except ValueError as exc:
            raise AdkError(f"path is outside the project: {path_text}") from exc
        return resolved

    def _read_file(self, args: dict[str, Any]) -> dict[str, Any]:
        path = self._resolve(str(args.get("path") or ""))
        if not path.is_file():
            return {"ok": False, "error": f"file not found: {path}"}
        text = path.read_text(encoding="utf-8")
        return {"ok": True, "path": str(path), "content": text[:20_000]}

    def _write_file(self, args: dict[str, Any]) -> dict[str, Any]:
        path = self._resolve(str(args.get("path") or ""))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(str(args.get("content") or ""), encoding="utf-8")
        return {"ok": True, "path": str(path), "bytes": path.stat().st_size}

    def _delete_file(self, args: dict[str, Any]) -> dict[str, Any]:
        path = self._resolve(str(args.get("path") or ""))
        if not path.is_file():
            return {"ok": False, "error": f"file not found: {path}"}
        path.unlink()
        return {"ok": True, "path": str(path), "deleted": True}

    def _list_dir(self, args: dict[str, Any]) -> dict[str, Any]:
        path = self._resolve(str(args.get("path") or "."))
        if not path.is_dir():
            return {"ok": False, "error": f"directory not found: {path}"}
        entries = sorted(item.name + ("/" if item.is_dir() else "") for item in path.iterdir())
        return {"ok": True, "path": str(path), "entries": entries[:200]}

    def _grep(self, args: dict[str, Any]) -> dict[str, Any]:
        pattern = re.compile(str(args.get("pattern") or ""))
        root = self._resolve(str(args.get("path") or "."))
        hits = []
        files = [root] if root.is_file() else [item for item in root.rglob("*") if item.is_file()]
        for file_path in files[:400]:
            if any(part in {".git", "__pycache__", ".venv"} for part in file_path.parts):
                continue
            try:
                text = file_path.read_text(encoding="utf-8")
            except (OSError, UnicodeError):
                continue
            for index, line in enumerate(text.splitlines(), start=1):
                if pattern.search(line):
                    hits.append({"path": str(file_path.relative_to(self.project)), "line": index, "text": line[:240]})
                    if len(hits) >= 50:
                        return {"ok": True, "hits": hits}
        return {"ok": True, "hits": hits}

    def _run_command(self, args: dict[str, Any]) -> dict[str, Any]:
        command = str(args.get("command") or "").strip()
        if not command:
            return {"ok": False, "error": "command is required"}
        for pattern in DESTRUCTIVE_PATTERNS:
            if pattern.search(command):
                return {"ok": False, "error": f"blocked destructive command: {command}", "blocked": True}
        completed = subprocess.run(
            command,
            cwd=self.project,
            capture_output=True,
            text=True,
            timeout=float(args.get("timeout") or 15),
            shell=True,
            check=False,
        )
        return {
            "ok": completed.returncode == 0,
            "returncode": completed.returncode,
            "stdout": (completed.stdout or "")[:8_000],
            "stderr": (completed.stderr or "")[:4_000],
        }

    def _start_job(self, args: dict[str, Any]) -> dict[str, Any]:
        command = str(args.get("command") or "").strip()
        if not command:
            return {"ok": False, "error": "command is required"}
        cwd_text = str(args.get("cwd") or "").strip()
        cwd = self._resolve(cwd_text) if cwd_text else self.project
        if not cwd.is_dir():
            return {"ok": False, "error": f"job cwd is not a directory: {cwd}"}
        try:
            record = start_job(command, cwd=cwd)
        except AdkError as exc:
            return {"ok": False, "error": str(exc), "blocked": True}
        payload = record.to_dict()
        payload["ok"] = True
        return payload

    def _job_status(self, args: dict[str, Any]) -> dict[str, Any]:
        job_id = str(args.get("job_id") or "").strip()
        if not job_id:
            return {"ok": False, "error": "job_id is required"}
        try:
            record = job_status(job_id)
        except AdkError as exc:
            return {"ok": False, "error": str(exc)}
        payload = record.to_dict()
        payload["ok"] = True
        return payload

    def _job_logs(self, args: dict[str, Any]) -> dict[str, Any]:
        job_id = str(args.get("job_id") or "").strip()
        if not job_id:
            return {"ok": False, "error": "job_id is required"}
        tail_raw = args.get("tail") or 80
        try:
            tail = int(tail_raw)
        except (TypeError, ValueError):
            tail = 80
        try:
            return job_logs(job_id, tail=tail)
        except AdkError as exc:
            return {"ok": False, "error": str(exc)}

    def _cancel_job(self, args: dict[str, Any]) -> dict[str, Any]:
        job_id = str(args.get("job_id") or "").strip()
        if not job_id:
            return {"ok": False, "error": "job_id is required"}
        try:
            record = cancel_job(job_id)
        except AdkError as exc:
            return {"ok": False, "error": str(exc)}
        payload = record.to_dict()
        payload["ok"] = True
        return payload

    def _recipe_search(self, args: dict[str, Any]) -> dict[str, Any]:
        """Call the Phase 2 recipe store. This does not create a second store."""

        project = str(args.get("project") or "default")
        query = str(args.get("query") or "")
        try:
            from aie.knowledge.runtime import open_runtime
        except Exception as exc:
            return {"ok": False, "error": f"recipe store unavailable: {exc}"}
        runtime = None
        try:
            runtime = open_runtime()
            recipes = runtime.recipes.search(query, project=project, limit=int(args.get("limit") or 5))
            return {"ok": True, "recipes": [item.to_dict() for item in recipes], "count": len(recipes)}
        except Exception as exc:
            return {"ok": True, "recipes": [], "count": 0, "warning": str(exc)}
        finally:
            if runtime is not None:
                runtime.close()

    def _recipe_save(self, args: dict[str, Any]) -> dict[str, Any]:
        """Write to the Phase 2 recipe store. This does not create a second store."""

        project = str(args.get("project") or "default")
        title = str(args.get("title") or "").strip()
        trigger = str(args.get("trigger") or "").strip()
        steps = args.get("steps") or []
        if isinstance(steps, str):
            steps = [part.strip() for part in steps.split("\n") if part.strip()]
        if not title or not trigger or not steps:
            return {"ok": False, "error": "title, trigger, and steps are required"}
        try:
            from aie.knowledge.runtime import open_runtime
        except Exception as exc:
            return {"ok": False, "error": f"recipe store unavailable: {exc}"}
        runtime = None
        try:
            runtime = open_runtime()
            recipe = runtime.recipes.save(
                project=project,
                title=title,
                trigger=trigger,
                steps=[str(item) for item in steps],
                agent=str(args.get("agent") or ""),
            )
            return {"ok": True, "recipe": recipe.to_dict()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
        finally:
            if runtime is not None:
                runtime.close()


def _schema(name: str, description: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "parameters": {
            "type": "object",
            "additionalProperties": False,
            "required": required,
            "properties": properties,
        },
    }


def _str(description: str) -> dict[str, str]:
    return {"type": "string", "description": description}
