# Licenses

Code that ships in this repository stays on permissive terms. GPL and AGPL programs run only as separate processes and are not imported or copied in. Model weights are not vendored.

## Shared memory and golden checks

`aie/memory` and `aie/evals` add no third-party packages.

| Piece | License | How AI-E uses it |
| --- | --- | --- |
| SQLite, via Python `sqlite3` | Public domain | Local database file under `AIE_MEMORY_DIR` or `~/.aie/memory`. |
| Ollama | MIT | Optional external server on the operator's machine. Not imported and not vendored. HTTP is used only when `AIE_MEMORY_SUMMARY_MODEL` is set. |
| MCP | Specification only | `python -m aie.memory.mcp_server` speaks JSON-RPC itself. The `mcp` package is not installed. |

Promptfoo is MIT and is not a dependency. The golden runner in `aie/evals` is the in-repo check.

## Tools already documented

Optional local tools, including Sculta (GPL-3.0-or-later, external process only), are listed in [docs/THIRD-PARTY-TOOLS.md](docs/THIRD-PARTY-TOOLS.md).
