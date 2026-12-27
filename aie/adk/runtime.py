"""ADK session runtime wiring Layers 1-5 and both side rails."""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

from .backends import MockBackend, ModelBackend, load_backend
from .constitution import Constitution, load_constitution
from .errors import HookBlocked, RecursionGuardError
from .hooks import HookEngine, HookEvent, default_engine
from .mcp import McpBridge, load_mcp_configs
from .permissions import PermissionProfile, get_profile
from .plugins import PluginRegistry
from .skills import Skill, discover_skills, load_skill_context, match_skills
from .subagents import RecursionGuard, SubagentResult, SubagentSpec, delegate, discover_subagents, filter_tools
from .teams import AgentTeam
from .tools import ToolRuntime, builtin_tool_schemas

MAX_TOOL_ROUNDS = 8


@dataclass
class SessionResult:
    session_id: str
    reply: str
    constitution: dict[str, Any]
    skills: list[dict[str, Any]]
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    hooks: list[dict[str, Any]] = field(default_factory=list)
    blocked: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "session_id": self.session_id,
            "reply": self.reply,
            "constitution": self.constitution,
            "skills": self.skills,
            "tool_calls": self.tool_calls,
            "hooks": self.hooks,
            "blocked": self.blocked,
        }


class AdkRuntime:
    def __init__(
        self,
        *,
        project: str | Path | None = None,
        env: Mapping[str, str] | None = None,
        home: Path | None = None,
        backend: ModelBackend | None = None,
        permission_profile: str = "standard",
        guard: RecursionGuard | None = None,
        include_mcp: bool = True,
    ) -> None:
        from .paths import resolve_aie_home, resolve_project_dir

        self.env = env
        self.home_override = home
        self.project = resolve_project_dir(project)
        self.adk_home = resolve_aie_home(env, home=home)
        self.backend = backend or load_backend(env=env)
        self.profile = get_profile(permission_profile)
        self.guard = guard or RecursionGuard()
        self.include_mcp = include_mcp
        self.session_id = f"ses_{uuid.uuid4().hex[:12]}"
        self.registry = PluginRegistry(env, home=home)
        self.assets = self.registry.load_enabled_assets()
        extra_hooks = self.assets.hook_files
        self.hooks = default_engine(self.project, env, home=home, extra_files=extra_hooks)
        self.constitution: Constitution = load_constitution(self.project, env, home=home)
        self.skills = discover_skills(
            self.project,
            env,
            home=home,
            extra_dirs=self.assets.skill_dirs,
        )
        self.subagents = discover_subagents(
            self.project,
            env,
            home=home,
            extra_dirs=self.assets.agent_dirs,
        )
        self.mcp = McpBridge(
            load_mcp_configs(self.project, env, home=home) if include_mcp else (),
            hooks=self.hooks,
            session_id=self.session_id,
        )
        self.messages: list[dict[str, Any]] = []
        self.loaded_skills: list[Skill] = []
        self._mcp_tools: list[Any] = []
        self._started = False

    def close(self) -> None:
        self.mcp.close()

    def start(self) -> dict[str, Any]:
        start_event = HookEvent(name="SessionStart", session_id=self.session_id)
        decision = self.hooks.fire(start_event)
        system = self._system_prompt()
        self.messages = [{"role": "system", "content": system}]
        self._started = True
        return {
            "session_id": self.session_id,
            "constitution": self.constitution.to_dict(),
            "hooks": decision.to_dict(),
            "skills": [item.to_dict() for item in self.skills],
            "subagents": [item.to_dict() for item in self.subagents.values()],
            "plugins": [item.to_dict() for item in self.registry.list_plugins()],
        }

    def handle(self, user_text: str) -> SessionResult:
        if not self._started:
            start_info = self.start()
            start_hooks = [start_info["hooks"]]
        else:
            start_hooks = []
        matches = match_skills(user_text, self.skills)
        skill_notes = []
        for match in matches:
            skill_notes.append(match.to_dict())
            if match.skill.fork:
                result = self._run_forked_skill(match.skill, user_text)
                self.messages.append({"role": "user", "content": user_text})
                self.messages.append(
                    {
                        "role": "system",
                        "content": f"FORKED SKILL RESULT ({match.skill.name}): {result.summary}",
                    }
                )
            else:
                context = load_skill_context(match.skill)
                self.messages.append({"role": "system", "content": f"ON-DEMAND SKILL\n{context}"})
                self.loaded_skills.append(match.skill)
        self.messages.append({"role": "user", "content": user_text})
        tools = self._tool_runtime()
        tool_calls: list[dict[str, Any]] = []
        hook_log = list(start_hooks)
        reply = ""
        blocked = False
        try:
            for _ in range(MAX_TOOL_ROUNDS):
                turn = self.backend.complete(self.messages, self._tool_schemas(tools))
                if turn.tool_calls:
                    for call in turn.tool_calls:
                        name = str(call.get("name") or "")
                        arguments = call.get("arguments") if isinstance(call.get("arguments"), dict) else {}
                        try:
                            result = tools.execute(name, arguments)
                        except HookBlocked as exc:
                            result = {"ok": False, "blocked": True, "error": str(exc)}
                            blocked = True
                        tool_calls.append({"name": name, "arguments": arguments, "result": result})
                        self.messages.append({"role": "tool", "content": json.dumps(result, ensure_ascii=True)})
                    continue
                reply = turn.text
                break
            else:
                reply = reply or "Stopped after the tool round limit."
        finally:
            stop = self.hooks.fire(HookEvent(name="Stop", session_id=self.session_id))
            hook_log.append(stop.to_dict())
        self.messages.append({"role": "assistant", "content": reply})
        return SessionResult(
            session_id=self.session_id,
            reply=reply,
            constitution=self.constitution.to_dict(),
            skills=skill_notes,
            tool_calls=tool_calls,
            hooks=hook_log,
            blocked=blocked,
        )

    def delegate_subagent(self, name: str, task: str) -> SubagentResult:
        spec = self.subagents.get(name)
        if spec is None:
            return SubagentResult(name, False, f"unknown subagent: {name}")
        try:
            result = delegate(
                spec,
                task,
                guard=self.guard,
                parent_profile=self.profile,
                worker=self._subagent_worker,
            )
        except RecursionGuardError as exc:
            return SubagentResult(name, False, str(exc), blocked=True)
        self.hooks.fire(HookEvent(name="SubagentStop", session_id=self.session_id, extra={"subagent": name}))
        return result

    def run_team(self, goal: str, members: list[str] | None = None) -> dict[str, Any]:
        names = members or ["explorer", "code-reviewer"]
        specs = [self.subagents[name] for name in names if name in self.subagents]
        team = AgentTeam(lead="lead", members=specs, permission_profile=self.profile.name)
        result = team.orchestrate(goal, guard=self.guard, worker=self._subagent_worker)
        return result.to_dict()

    def _run_forked_skill(self, skill: Skill, task: str) -> SubagentResult:
        spec = SubagentSpec(
            name=f"skill-{skill.name}",
            description=skill.description,
            system_prompt=load_skill_context(skill),
            model_profile="mock",
            tools_allow=("read_file", "list_dir", "grep"),
            tools_deny=("delegate_subagent", "spawn_team", "write_file"),
            permission_profile="readonly",
            source="skill",
        )
        return self.delegate_subagent_spec(spec, task)

    def delegate_subagent_spec(self, spec: SubagentSpec, task: str) -> SubagentResult:
        try:
            result = delegate(
                spec,
                task,
                guard=self.guard,
                parent_profile=self.profile,
                worker=self._subagent_worker,
            )
        except RecursionGuardError as exc:
            return SubagentResult(spec.name, False, str(exc), blocked=True)
        self.hooks.fire(HookEvent(name="SubagentStop", session_id=self.session_id, extra={"subagent": spec.name}))
        return result

    def _subagent_worker(
        self,
        spec: SubagentSpec,
        task: str,
        guard: RecursionGuard,
        profile: PermissionProfile,
    ) -> SubagentResult:
        child = AdkRuntime(
            project=self.project,
            env=self.env,
            home=self.home_override,
            backend=self._backend_for_subagent(spec),
            permission_profile=profile.name,
            guard=guard,
            include_mcp=False,
        )
        try:
            child.profile = profile
            child.start()
            child.messages[0]["content"] = spec.system_prompt + "\n\n" + child.messages[0]["content"]
            allowed = filter_tools(child._tool_runtime().available(), spec, profile)
            # Isolated context: the child never sees the parent transcript.
            result = child.handle(task)
            summary = result.reply or json.dumps(result.tool_calls, ensure_ascii=True)[:1000]
            return SubagentResult(
                spec.name,
                ok=not result.blocked,
                summary=summary,
                artifacts={"tools": list(allowed), "session_id": result.session_id},
                blocked=result.blocked,
            )
        finally:
            child.close()

    def _tool_runtime(self) -> ToolRuntime:
        extra = {
            "delegate_subagent": lambda args: self.delegate_subagent(str(args.get("name") or ""), str(args.get("task") or "")).to_dict(),
            "spawn_team": lambda args: self.run_team(str(args.get("goal") or "")),
            "load_skill": self._load_skill_tool,
        }
        mcp_tools = []
        if self.include_mcp:
            try:
                mcp_tools = list(self.mcp.discover())
            except Exception:
                mcp_tools = []
        self._mcp_tools = mcp_tools
        for tool in mcp_tools:
            extra[tool.namespaced] = lambda args, namespaced=tool.namespaced: self.mcp.call(namespaced, args)
        runtime = ToolRuntime(
            project=self.project,
            profile=self.profile,
            hooks=self.hooks,
            session_id=self.session_id,
            extra_handlers=extra,
        )
        runtime.handlers.update(extra)
        runtime.allowed = tuple(runtime.handlers)
        if self.guard.is_subagent:
            runtime.allowed = tuple(name for name in runtime.allowed if name not in {"delegate_subagent", "spawn_team"})
            runtime.profile = get_profile(self.profile.name)
        return runtime

    def _backend_for_subagent(self, spec: SubagentSpec) -> ModelBackend:
        profile = (spec.model_profile or "mock").strip().lower()
        if profile in {"", "inherit", "session"}:
            return self.backend
        if profile == "mock" and getattr(self.backend, "name", "mock") != "mock":
            return self.backend
        if profile == "mock":
            return MockBackend()
        return load_backend(profile, self.env)

    def _tool_schemas(self, tools: ToolRuntime) -> list[dict[str, Any]]:
        available = set(tools.available())
        schemas = [item for item in builtin_tool_schemas() if item.get("name") in available]
        for tool in self._mcp_tools:
            if tool.namespaced in available:
                schemas.append(
                    {
                        "name": tool.namespaced,
                        "description": tool.description,
                        "parameters": tool.input_schema,
                    }
                )
        known = {str(item.get("name")) for item in schemas}
        for name in available:
            if name not in known:
                schemas.append({"name": name})
        return schemas

    def _load_skill_tool(self, args: dict[str, Any]) -> dict[str, Any]:
        name = str(args.get("name") or "")
        for skill in self.skills:
            if skill.name == name:
                return {"ok": True, "skill": skill.to_dict(), "context": load_skill_context(skill)}
        return {"ok": False, "error": f"unknown skill: {name}"}

    def _system_prompt(self) -> str:
        parts = [
            "You are the AI-E local agent. Stay offline unless a configured loopback backend is selected.",
            self.constitution.system_prompt_block(),
            "On-demand skills load only when they match the request. Recipes stay in the knowledge recipe store.",
            "Subagents cannot spawn subagents.",
        ]
        if self.assets.commands:
            names = ", ".join(str(item.get("name")) for item in self.assets.commands)
            parts.append(f"Plugin commands: {names}")
        return "\n\n".join(parts)
