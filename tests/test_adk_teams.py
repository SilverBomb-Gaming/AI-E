from __future__ import annotations

from aie.adk.permissions import get_profile
from aie.adk.subagents import PRESETS, RecursionGuard, SubagentResult
from aie.adk.teams import AgentTeam, Mailbox
import pytest
from aie.adk.errors import RecursionGuardError


def test_mailbox_roundtrip() -> None:
    box = Mailbox()
    box.send("lead", "explorer", "map the tree", kind="task")
    inbox = box.inbox("explorer")
    assert len(inbox) == 1
    assert inbox[0].body == "map the tree"


def test_team_parallel_execution_and_messages() -> None:
    team = AgentTeam(
        lead="lead",
        members=[PRESETS["explorer"], PRESETS["code-reviewer"]],
        permission_profile="readonly",
    )

    def worker(spec, task, guard, profile):
        assert guard.is_subagent
        assert profile.allow_write is False
        return SubagentResult(spec.name, True, f"{spec.name} finished")

    result = team.orchestrate("inspect the repo", guard=RecursionGuard(), worker=worker)
    assert result.ok
    assert len(result.workers) == 2
    kinds = {item["kind"] for item in result.messages}
    assert "task" in kinds
    assert "result" in kinds
    assert "lead-summary" in kinds
    assert "explorer finished" in result.lead_summary


def test_team_cannot_run_from_subagent_guard() -> None:
    team = AgentTeam(lead="lead", members=[PRESETS["explorer"]])
    child = RecursionGuard().child()

    def worker(spec, task, guard, profile):
        return SubagentResult(spec.name, True, "nope")

    with pytest.raises(RecursionGuardError):
        team.orchestrate("no nesting", guard=child, worker=worker)


def test_shared_permission_boundary() -> None:
    team = AgentTeam(lead="lead", members=[PRESETS["test-runner"]], permission_profile="readonly")
    seen = {}

    def worker(spec, task, guard, profile):
        seen["shell"] = profile.allow_shell
        seen["write"] = profile.allow_write
        return SubagentResult(spec.name, True, "bounded")

    team.run_parallel({"test-runner": "run tests"}, guard=RecursionGuard(), worker=worker)
    assert seen["write"] is False
    assert seen["shell"] is False
    assert get_profile("readonly").allow_shell is False
