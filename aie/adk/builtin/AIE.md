# AI-E default constitution

This file is the built-in example. Copy it to `$AIE_HOME/AIE.md` or `~/.aie/AIE.md`.

## Architecture rules

- Stay local-first. The default ADK path uses the mock backend. Live Ollama and Colibri stay on loopback.
- Keep the public planner, operator console, memory store, and knowledge recipes on their current contracts.
- Subagents cannot spawn subagents.

## Naming conventions

- Python packages use lowercase module names.
- Skill directories contain `SKILL.md` with `name` and `description`.
- MCP tools are registered as `mcp__<server>__<tool>`.

## Test expectations

- New ADK behavior needs a deterministic offline test.
- Existing memory, knowledge, and operator tests must keep passing.

## Repo map

- `aie/adk` — Agent Development Kit
- `aie/memory` — shared notes
- `aie/knowledge` — RAG and recipes
- `app/` — operator console
- `web/` — public demo and Studio
