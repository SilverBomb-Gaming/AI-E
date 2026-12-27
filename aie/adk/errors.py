"""Errors for the Agent Development Kit."""

from __future__ import annotations


class AdkError(ValueError):
    """A local ADK operation was rejected."""


class RecursionGuardError(AdkError):
    """A subagent tried to spawn another subagent."""


class HookBlocked(AdkError):
    """A deterministic hook blocked the current action."""

    def __init__(self, message: str, *, hook_id: str = "", event: str = "") -> None:
        super().__init__(message)
        self.hook_id = hook_id
        self.event = event


class PluginError(AdkError):
    """A plugin manifest or lifecycle step failed validation."""


class McpError(AdkError):
    """An MCP registry, transport, or tool call failed."""
