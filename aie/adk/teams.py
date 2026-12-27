"""Side Rail B: agent teams built on Layer 4 subagents.

A lead orchestrates workers in parallel. Workers share a permission
boundary and a mailbox. Workers cannot spawn subagents or nested teams.
"""

from __future__ import annotations

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Sequence

from .errors import RecursionGuardError
from .permissions import PermissionProfile, get_profile, intersect_profiles
from .subagents import RecursionGuard, SubagentResult, SubagentSpec, delegate

WorkerFn = Callable[[SubagentSpec, str, RecursionGuard, PermissionProfile], SubagentResult]


@dataclass
class MailMessage:
    id: str
    sender: str
    recipient: str
    body: str
    kind: str = "note"

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "sender": self.sender,
            "recipient": self.recipient,
            "body": self.body,
            "kind": self.kind,
        }


class Mailbox:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._messages: list[MailMessage] = []

    def send(self, sender: str, recipient: str, body: str, *, kind: str = "note") -> MailMessage:
        message = MailMessage(id=f"msg_{uuid.uuid4().hex[:12]}", sender=sender, recipient=recipient, body=body, kind=kind)
        with self._lock:
            self._messages.append(message)
        return message

    def inbox(self, recipient: str) -> tuple[MailMessage, ...]:
        with self._lock:
            return tuple(item for item in self._messages if item.recipient in {recipient, "*"})

    def all_messages(self) -> tuple[MailMessage, ...]:
        with self._lock:
            return tuple(self._messages)


@dataclass(frozen=True)
class TeamResult:
    ok: bool
    lead_summary: str
    workers: tuple[dict[str, Any], ...]
    messages: tuple[dict[str, Any], ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "lead_summary": self.lead_summary,
            "workers": list(self.workers),
            "messages": list(self.messages),
        }


class AgentTeam:
    def __init__(
        self,
        *,
        lead: str,
        members: Sequence[SubagentSpec],
        permission_profile: str = "readonly",
        max_workers: int = 4,
    ) -> None:
        if not members:
            raise ValueError("a team needs at least one member")
        self.lead = lead
        self.members = tuple(members)
        self.profile = get_profile(permission_profile)
        self.max_workers = max(1, max_workers)
        self.mailbox = Mailbox()

    def run_parallel(
        self,
        tasks: Mapping[str, str],
        *,
        guard: RecursionGuard,
        worker: WorkerFn,
    ) -> TeamResult:
        guard.assert_can_delegate()
        specs = {item.name: item for item in self.members}
        results: dict[str, SubagentResult] = {}

        def _run(name: str, task: str) -> SubagentResult:
            spec = specs[name]
            child_profile = intersect_profiles(self.profile, get_profile(spec.permission_profile))
            self.mailbox.send(self.lead, name, task, kind="task")
            # The lead may start workers. Workers still receive a child guard
            # and cannot spawn further subagents.
            lead_profile = PermissionProfile(
                name=child_profile.name,
                allow_write=child_profile.allow_write,
                allow_shell=child_profile.allow_shell,
                allow_network=child_profile.allow_network,
                allow_delegate=True,
            )
            result = delegate(
                spec,
                task,
                guard=guard,
                parent_profile=lead_profile,
                worker=worker,
            )
            # Workers themselves run under a child guard, so they cannot delegate further.
            self.mailbox.send(name, self.lead, result.summary, kind="result")
            return result

        with ThreadPoolExecutor(max_workers=min(self.max_workers, max(1, len(tasks)))) as pool:
            futures = {}
            for name, task in tasks.items():
                if name not in specs:
                    raise KeyError(f"unknown team member: {name}")
                futures[pool.submit(_run, name, task)] = name
            for future in as_completed(futures):
                name = futures[future]
                try:
                    results[name] = future.result()
                except RecursionGuardError:
                    raise
                except Exception as exc:
                    results[name] = SubagentResult(name, False, f"worker failed: {exc}")

        ordered = tuple(results[name].to_dict() for name in tasks if name in results)
        ok = all(item.get("ok") for item in ordered) if ordered else False
        summary = self._lead_summary(ordered)
        self.mailbox.send(self.lead, "*", summary, kind="lead-summary")
        return TeamResult(
            ok=ok,
            lead_summary=summary,
            workers=ordered,
            messages=tuple(item.to_dict() for item in self.mailbox.all_messages()),
        )

    def orchestrate(
        self,
        goal: str,
        *,
        guard: RecursionGuard,
        worker: WorkerFn,
    ) -> TeamResult:
        tasks = {member.name: f"{goal}\nAssigned worker: {member.name}. {member.description}" for member in self.members}
        return self.run_parallel(tasks, guard=guard, worker=worker)

    def _lead_summary(self, workers: Sequence[Mapping[str, Any]]) -> str:
        lines = [f"Lead {self.lead} collected {len(workers)} worker result(s)."]
        for item in workers:
            status = "ok" if item.get("ok") else "failed"
            lines.append(f"- {item.get('name')}: {status}: {item.get('summary')}")
        return "\n".join(lines)
