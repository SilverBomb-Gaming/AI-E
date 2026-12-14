"""Shared local memory for AI-E projects and agents.

The store is a SQLite file under a configurable directory. Importing this
package does not create that directory and does not contact a model.
"""

from .models import CompactResult, MemoryRecord, MemoryStoreError
from .paths import resolve_memory_dir
from .store import MemoryStore, open_store
from .tools import MEMORY_TOOL_SCHEMAS, MCP_TOOLS, execute_memory_tool

__all__ = [
    "MEMORY_TOOL_SCHEMAS",
    "MCP_TOOLS",
    "CompactResult",
    "MemoryRecord",
    "MemoryStore",
    "MemoryStoreError",
    "execute_memory_tool",
    "open_store",
    "resolve_memory_dir",
]
