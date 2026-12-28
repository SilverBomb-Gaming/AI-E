"""Command line for the Agent Development Kit."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from .constitution import load_constitution
from .errors import AdkError
from .hooks import HookEvent, default_engine, load_hooks
from .jobs import cancel_job, job_logs, job_status, list_jobs, poll_job, start_job
from .mcp import McpBridge, load_mcp_configs, memory_stdio_config, mock_stdio_config
from .paths import resolve_aie_home, resolve_project_dir
from .plugins import PluginRegistry, validate_plugin
from .runtime import AdkRuntime
from .skills import discover_skills, match_skills
from .subagents import discover_subagents


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aie-adk", description="Local Agent Development Kit for AI-E.")
    parser.add_argument("--project", default="", help="Project directory. Defaults to the working directory.")
    parser.add_argument("--home", default="", help="Override AIE_HOME for this command.")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("status", help="Show resolved ADK paths and loaded layers.")
    backends = sub.add_parser("backends", help="Show the resolved local model backend.")
    backends.add_argument("--backend", default="", help="mock, ollama, colibri, or openai-compatible.")

    constitution = sub.add_parser("constitution", help="Inspect the always-loaded AIE.md constitution.")
    constitution.add_argument("action", choices=["show"])

    skills = sub.add_parser("skills", help="List or match on-demand skills.")
    skills.add_argument("action", choices=["list", "match"])
    skills.add_argument("--query", default="")

    hooks = sub.add_parser("hooks", help="List deterministic hooks.")
    hooks.add_argument("action", choices=["list"])

    agents = sub.add_parser("agents", help="List subagent presets and project agents.")
    agents.add_argument("action", choices=["list"])

    plugins = sub.add_parser("plugins", help="Plugin lifecycle.")
    plugins.add_argument("action", choices=["list", "install", "uninstall", "enable", "disable", "validate"])
    plugins.add_argument("target", nargs="?", default="")

    mcp = sub.add_parser("mcp", help="MCP registry and tool bridge.")
    mcp.add_argument("action", choices=["list", "tools", "call", "mock-config", "memory-config"])
    mcp.add_argument("--tool", default="")
    mcp.add_argument("--arguments", default="{}")

    team = sub.add_parser("team", help="Run an agent team.")
    team.add_argument("action", choices=["run"])
    team.add_argument("--goal", required=True)
    team.add_argument("--member", action="append", dest="members", default=[])

    run = sub.add_parser("run", help="Start a session and handle one prompt.")
    run.add_argument("--prompt", required=True)
    run.add_argument("--backend", default="", help="Defaults to AIE_ADK_BACKEND or mock.")
    run.add_argument("--mcp", action="store_true", help="Enable configured MCP servers for this session.")

    command = sub.add_parser("command", help="Run a plugin command by name.")
    command.add_argument("name")
    command.add_argument("--prompt", default="")

    jobs = sub.add_parser("jobs", help="Detached background jobs for long local commands.")
    jobs.add_argument("action", choices=["start", "status", "logs", "cancel", "poll", "list"])
    jobs.add_argument("--command-line", default="", dest="job_command", help="Command for jobs start.")
    jobs.add_argument("--id", default="", dest="job_id", help="Job id.")
    jobs.add_argument("--cwd", default="", help="Working directory for jobs start.")
    jobs.add_argument("--tail", default="80", help="Line count for jobs logs.")
    jobs.add_argument("--timeout", default="", help="Seconds for jobs poll.")

    args = parser.parse_args(argv)
    project = args.project or None
    env = None
    home = Path(args.home).expanduser() if args.home else None
    if home is not None:
        env = {"AIE_HOME": str(home)}
    try:
        payload = _dispatch(args, project=project, env=env, home=home)
    except AdkError as exc:
        json.dump({"ok": False, "error": str(exc)}, sys.stdout, indent=2, sort_keys=True)
        sys.stdout.write("\n")
        return 1
    json.dump(payload, sys.stdout, indent=2, sort_keys=True, default=str)
    sys.stdout.write("\n")
    return 0 if payload.get("ok", True) else 1


def _dispatch(args: argparse.Namespace, *, project: str | None, env: dict[str, str] | None, home: Path | None) -> dict[str, Any]:
    if args.command == "status":
        from .backends import describe_backend

        runtime = AdkRuntime(project=project, env=env, home=home, include_mcp=False)
        try:
            started = runtime.start()
            return {
                "ok": True,
                "aie_home": str(resolve_aie_home(env, home=home)),
                "project": str(runtime.project),
                "constitution_loaded": started["constitution"]["loaded"],
                "skill_count": len(started["skills"]),
                "subagent_count": len(started["subagents"]),
                "plugin_count": len(started["plugins"]),
                "backend": describe_backend(env=env),
            }
        finally:
            runtime.close()
    if args.command == "backends":
        from .backends import describe_backend

        return {"ok": True, "backend": describe_backend(args.backend or None, env)}
    if args.command == "constitution":
        constitution = load_constitution(project, env, home=home)
        return {"ok": True, **constitution.to_dict(), "prompt": constitution.system_prompt_block()}
    if args.command == "skills":
        registry = PluginRegistry(env, home=home)
        skills = discover_skills(project, env, home=home, extra_dirs=registry.load_enabled_assets().skill_dirs)
        if args.action == "list":
            return {"ok": True, "skills": [item.to_dict() for item in skills]}
        matches = match_skills(args.query, skills)
        return {"ok": True, "matches": [item.to_dict() for item in matches]}
    if args.command == "hooks":
        registry = PluginRegistry(env, home=home)
        rules = load_hooks(project, env, home=home, extra_files=registry.load_enabled_assets().hook_files)
        return {"ok": True, "hooks": [item.to_dict() for item in rules]}
    if args.command == "agents":
        registry = PluginRegistry(env, home=home)
        agents = discover_subagents(project, env, home=home, extra_dirs=registry.load_enabled_assets().agent_dirs)
        return {"ok": True, "agents": [item.to_dict() for item in agents.values()]}
    if args.command == "plugins":
        registry = PluginRegistry(env, home=home)
        if args.action == "list":
            return {"ok": True, "plugins": [item.to_dict() for item in registry.list_plugins()]}
        if args.action == "validate":
            manifest = validate_plugin(args.target)
            return {"ok": True, "manifest": manifest.to_dict()}
        if args.action == "install":
            installed = registry.install(args.target)
            return {"ok": True, "plugin": installed.to_dict()}
        if args.action == "uninstall":
            registry.uninstall(args.target)
            return {"ok": True, "uninstalled": args.target}
        if args.action == "enable":
            return {"ok": True, "plugin": registry.enable(args.target).to_dict()}
        if args.action == "disable":
            return {"ok": True, "plugin": registry.disable(args.target).to_dict()}
    if args.command == "mcp":
        if args.action == "mock-config":
            config = mock_stdio_config()
            return {"ok": True, "server": config.to_dict()}
        if args.action == "memory-config":
            config = memory_stdio_config(env)
            return {"ok": True, "server": config.to_dict()}
        configs = load_mcp_configs(project, env, home=home)
        if args.action == "list":
            return {"ok": True, "servers": [item.to_dict() for item in configs]}
        bridge = McpBridge(configs)
        try:
            if args.action == "tools":
                return {"ok": True, "tools": [item.to_dict() for item in bridge.discover()]}
            arguments = json.loads(args.arguments or "{}")
            return {"ok": True, **bridge.call(args.tool, arguments)}
        finally:
            bridge.close()
    if args.command == "team":
        runtime = AdkRuntime(project=project, env=env, home=home, include_mcp=False)
        try:
            runtime.start()
            members = args.members or None
            return {"ok": True, **runtime.run_team(args.goal, members)}
        finally:
            runtime.close()
    if args.command == "run":
        from .backends import load_backend

        runtime = AdkRuntime(
            project=project,
            env=env,
            home=home,
            backend=load_backend(args.backend or None, env),
            include_mcp=bool(args.mcp),
        )
        try:
            result = runtime.handle(args.prompt)
            return {"ok": not result.blocked, **result.to_dict()}
        finally:
            runtime.close()
    if args.command == "jobs":
        return _dispatch_jobs(args, project=project, env=env, home=home)
    if args.command == "command":
        runtime = AdkRuntime(project=project, env=env, home=home, include_mcp=False)
        try:
            commands = {str(item.get("name")): item for item in runtime.assets.commands}
            spec = commands.get(args.name)
            if spec is None:
                return {"ok": False, "error": f"unknown plugin command: {args.name}"}
            prompt = args.prompt or str(spec.get("prompt") or spec.get("description") or args.name)
            result = runtime.handle(prompt)
            return {"ok": not result.blocked, "command": spec, **result.to_dict()}
        finally:
            runtime.close()
    return {"ok": False, "error": "unknown command"}


def _dispatch_jobs(
    args: argparse.Namespace,
    *,
    project: str | None,
    env: dict[str, str] | None,
    home: Path | None,
) -> dict[str, Any]:
    if args.action == "list":
        return {"ok": True, "jobs": [item.to_dict() for item in list_jobs(env=env, home=home)]}
    if args.action == "start":
        command = str(args.job_command or "").strip()
        if not command:
            return {"ok": False, "error": "jobs start requires --command-line"}
        cwd = Path(args.cwd).expanduser() if args.cwd else resolve_project_dir(project)
        engine = default_engine(project, env, home=home)
        decision = engine.fire(
            HookEvent(name="PreToolUse", tool="start_job", command=command, arguments={"command": command})
        )
        if decision.blocked:
            message = decision.outcomes[-1].message if decision.outcomes else "blocked by hook"
            return {"ok": False, "blocked": True, "error": message}
        record = start_job(command, cwd=cwd, env=env, home=home)
        return {"ok": True, "job": record.to_dict()}
    job_id = str(args.job_id or "").strip()
    if not job_id:
        return {"ok": False, "error": "job id is required"}
    if args.action == "status":
        return {"ok": True, "job": job_status(job_id, env=env, home=home).to_dict()}
    if args.action == "logs":
        return job_logs(job_id, tail=int(args.tail or 80), env=env, home=home)
    if args.action == "cancel":
        return {"ok": True, "job": cancel_job(job_id, env=env, home=home).to_dict()}
    timeout = float(args.timeout) if str(args.timeout or "").strip() else None
    return {"ok": True, "job": poll_job(job_id, timeout=timeout, env=env, home=home).to_dict()}
