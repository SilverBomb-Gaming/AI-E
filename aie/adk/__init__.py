"""AI-E Agent Development Kit.

Five layers plus MCP and Agent Teams. Importing this package does not
create directories, start a model, or open a network socket.
"""

from .constitution import Constitution, load_constitution
from .errors import AdkError, HookBlocked, McpError, PluginError, RecursionGuardError
from .hooks import HookEngine, load_hooks
from .jobs import cancel_job, job_logs, job_status, poll_job, start_job
from .mcp import McpBridge, load_mcp_configs
from .paths import resolve_aie_home
from .plugins import PluginRegistry, validate_plugin
from .runtime import AdkRuntime
from .skills import discover_skills, match_skills
from .subagents import RecursionGuard, discover_subagents
from .teams import AgentTeam, Mailbox

__all__ = [
    "AdkError",
    "AdkRuntime",
    "AgentTeam",
    "Constitution",
    "HookBlocked",
    "HookEngine",
    "Mailbox",
    "McpBridge",
    "McpError",
    "PluginError",
    "PluginRegistry",
    "RecursionGuard",
    "RecursionGuardError",
    "discover_skills",
    "discover_subagents",
    "load_constitution",
    "load_hooks",
    "load_mcp_configs",
    "match_skills",
    "resolve_aie_home",
    "validate_plugin",
    "cancel_job",
    "job_logs",
    "job_status",
    "poll_job",
    "start_job",
]
