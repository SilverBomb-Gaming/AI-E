# AI-E project constitution

## Architecture rules

- Stay local-first. Default ADK sessions use the mock backend and do not require a paid API.
- Keep memory notes in `aie.memory` and recipes in `aie.knowledge.recipes`.
- Subagents cannot spawn subagents.

## Naming conventions

- ADK modules live under `aie/adk`.
- Skills use `SKILL.md` with `name` and `description` frontmatter.
- Plugin manifests are `aie-plugin.json` or `plugin.json`.

## Test expectations

- New ADK behavior needs deterministic offline tests.
- Existing memory, knowledge, operator, and web tests must keep passing.

## Repo map

- `aie/adk` — constitution, skills, hooks, subagents, plugins, MCP bridge, teams, live loopback backends
- `aie/memory` — shared local notes and the memory MCP server
- `aie/knowledge` — RAG ingest, hybrid retrieval, recipes, Colibri/Ollama backends
- `app/` — operator console and CLI chat
- `web/` — public demo and Studio
