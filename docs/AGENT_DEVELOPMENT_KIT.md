# Agent Development Kit

AI-E now has a local Agent Development Kit (ADK) in `aie/adk`. It adds five layers and two side rails on top of the runtime that already shipped: shared memory, RAG Phase 1 and Phase 2, the local recipe store, the Colibri/Ollama backends, the operator CLI, and the public planner.

The default path is offline. `python -m aie.adk run --prompt "..."` uses the deterministic mock backend. Ollama and Colibri stay optional loopback backends. No paid API is required.

## 1. Audit matrix (`main` before this change)

Inspected `main` at the merge of PR #18, including PR #15 (RAG Phase 1), PR #17 (Colibri + GLM-5.2), PR #18 (RAG Phase 2 and recipes), the operator tool runner, the public chat loop, the operator CLI, and knowledge/memory config.

| Surface | What `main` already had | Gap | What this change adds |
| --- | --- | --- | --- |
| Layer 1 Constitution | Design doctrine in `docs/doctrine/`. No always-loaded `AIE.md`. | No global/project constitution, no merge order, no system-prompt injection. | `aie.adk.constitution` loads `$AIE_HOME/AIE.md` (else `AIE_DATA_ROOT/AIE.md`, else `~/.aie/AIE.md`), then `<project>/AIE.md`, then `<project>/.aie/AIE.md`. Later files override the same structured section. Injected at session start. |
| Layer 2 Skills | `agent_skills/` markdown checklists. Studio counts external `SKILL.md` files for Blender packs. Phase 2 recipes in SQLite. | No ADK skill discovery, description matching, auto-load, or `context: fork`. | `aie.adk.skills` discovers `<skill>/SKILL.md`, matches descriptions, loads context on demand, and forks isolated skills. `recipe_search` still calls `aie.knowledge.recipes`. |
| Layer 3 Hooks | Capability confirmation, constraint resolver, execution guardrails JSON. | No agent lifecycle hooks (`PreToolUse`, `PostToolUse`, `SessionStart`, `Stop`, `SubagentStop`). | Deterministic matcher + builtin/command hooks with timeout and allow/block/annotate. Built-in templates: block `rm -rf`, protect configured paths, auto-lint Python writes, Stop notification. |
| Layer 4 Subagents | Studio bots and operator workflows. No isolated coding subagents. | No presets, tool allowlists, permission profiles, or recursion guard. | Presets `code-reviewer`, `test-runner`, `explorer`. Parent receives results only. Subagents cannot spawn subagents. |
| Layer 5 Plugins | No plugin manifest or registry. | No install/enable/load lifecycle. | `aie-plugin.json` / `plugin.json`, local registry under `$AIE_HOME/plugins`, CLI + Python API. Enabled plugins wire skills, agents, hooks, and commands into Layers 2-4. |
| MCP | `python -m aie.memory.mcp_server` is an MCP **server** for memory (and optional knowledge tools). Roadmap milestone 8 was still planned. | No MCP **client** registry or tool bridge into an agent loop. | Side Rail A: stdio and HTTP/SSE configs, namespaced tools `mcp__<server>__<tool>`, Layer 3 hooks on every MCP call. Loopback-only HTTP. Mock stdio server for offline tests. |
| Agent Teams | Studio bot team chat and coordinator bot. | No ADK mailbox, parallel Layer 4 workers, or lead orchestration. | Side Rail B: `AgentTeam`, inbox/mailbox, parallel workers, shared permission boundary, same recursion guard. |
| Agent loop / CLI | Public spine calls `plan_bounded_request`. Operator CLI is `app/cli/chat_cli.py`. Memory CLI is `python -m aie.memory`. | No ADK session loop. | `AdkRuntime` + `python -m aie.adk`. Existing CLIs are unchanged. |
| Config / paths | `AIE_DATA_ROOT`, `AIE_MEMORY_DIR`, `AIE_KNOWLEDGE_DIR`. | No `AIE_HOME`. | `AIE_HOME` for constitution, skills, plugins, hooks, MCP, teams. Falls back to `AIE_DATA_ROOT`, then `~/.aie`. |
| Tool runner | Operator `capability_executor` and spine planner tool. | No ADK tool runner with hooks. | `aie.adk.tools.ToolRuntime` for read/write/list/grep/command/recipe/delegate/MCP. |
| Backends | Ollama adapter, knowledge Ollama/Colibri through gpu_guard. | No ADK model profile. | Mock (default), optional loopback Ollama and Colibri. |

Existing contracts stay in place: public demo still exposes only the planner, memory MCP still serves memory tools, recipes stay in `recipes.sqlite3`, and Colibri remains a guarded localhost backend.

## 2. Architecture

```
Session start
  -> Layer 1 constitution (always)
  -> Layer 5 enabled plugins
  -> Layer 3 SessionStart hooks
  -> user request
       -> Layer 2 skill match (inline load or fork)
       -> model turn (mock / Ollama / Colibri)
       -> Layer 3 PreToolUse
       -> tool / MCP / subagent / team
       -> Layer 3 PostToolUse
  -> Layer 3 Stop hooks
```

### Paths

| Variable | Role |
| --- | --- |
| `AIE_HOME` | ADK home. Constitution, skills, plugins, hooks, MCP config, team state. |
| `AIE_DATA_ROOT` | Used as ADK home when `AIE_HOME` is unset. |
| `AIE_KNOWLEDGE_DIR` | Existing knowledge + recipe store. `recipe_search` reads this. |
| `AIE_PROTECTED_PATHS` | Extra write-block roots for the protect-paths hook (`os.pathsep` separated). |
| `AIE_ADK_BACKEND` | `mock` (default), `ollama`, or `colibri`. |
| `AIE_ADK_MODEL` | Optional Ollama model name. |

No source file in `aie/adk` hardcodes a drive letter, machine name, or GPU model. Point `AIE_HOME` at any writable folder, including a non-OS data drive.

### Layer 1 — Constitution

Merge order, later wins for the same section:

1. `$AIE_HOME/AIE.md`
2. `<project>/AIE.md`
3. `<project>/.aie/AIE.md`

Structured headings: Architecture rules, Naming conventions, Test expectations, Repo map. Missing files are skipped.

```bash
python -m aie.adk constitution show
```

### Layer 2 — Skills

A skill is a directory with `SKILL.md` (`name`, `description`, optional `metadata` / `context`) plus optional `reference/`, `scripts/`, and `templates/`.

Search order: builtin, `$AIE_HOME/skills`, `<project>/skills`, `<project>/.aie/skills`, enabled plugin `skills/`.

Matching is description/name token overlap. Skills are not always-on. `context: fork` runs the skill in a Layer 4 subagent and returns only the result.

Recipes are not skills. Use `recipe_search` to read the Phase 2 store.

```bash
python -m aie.adk skills list
python -m aie.adk skills match --query "review local source for defects"
```

### Layer 3 — Hooks

Config files: builtin templates, `$AIE_HOME/hooks.json`, `<project>/.aie/hooks.json`, plugin `hooks/hooks.json`.

Matcher fields: `tool` (glob), `command_pattern` (regex), `path_pattern` (glob/regex), `wildcard`.

Actions: `{"type":"builtin","name":"block_destructive"}` or `{"type":"command","command":[...]}`. Command hooks may print JSON `{"decision":"allow|block|annotate","message":"..."}`.

```bash
python -m aie.adk hooks list
```

### Layer 4 — Subagents

Presets: `code-reviewer`, `test-runner`, `explorer`. Project agents live in `$AIE_HOME/agents` or `<project>/.aie/agents` as `.json` or `.md`. Each spec can set `model_profile`, `tools_allow`, `tools_deny`, and `permission_profile` (`readonly`, `restricted`, `standard`).

The parent calls `delegate_subagent` and receives `{name, ok, summary, artifacts}`. `RecursionGuard` raises if a subagent tries to delegate again.

```bash
python -m aie.adk agents list
```

### Layer 5 — Plugins

```bash
python -m aie.adk plugins validate aie/adk/builtin/plugins/example-kit
python -m aie.adk plugins install aie/adk/builtin/plugins/example-kit
python -m aie.adk plugins list
python -m aie.adk plugins disable example-kit
python -m aie.adk plugins enable example-kit
python -m aie.adk plugins uninstall example-kit
python -m aie.adk command hello
```

Install copies the bundle to `$AIE_HOME/plugins/installed/<name>/` and records it in `registry.json`. Enable loads skills, agents, hooks, and commands.

### Side Rail A — MCP Servers

`$AIE_HOME/mcp.json` or `<project>/.aie/mcp.json`:

```json
{
  "servers": [
    {
      "name": "mock",
      "transport": "stdio",
      "command": ["python", "-m", "aie.adk.mcp_mock"],
      "enabled": true
    }
  ]
}
```

HTTP/SSE `url` values must be loopback. Tools appear as `mcp__mock__echo`. Pre/Post hooks run on those names, including the destructive-command blocker.

The existing memory MCP **server** is unchanged. This rail is the **client** bridge.

```bash
python -m aie.adk mcp mock-config
python -m aie.adk mcp list
python -m aie.adk mcp tools
python -m aie.adk mcp call --tool mcp__mock__ping --arguments "{}"
```

### Side Rail B — Agent Teams

A lead starts Layer 4 workers in parallel, writes tasks to a mailbox, collects result messages, and returns a lead summary. Team permission profile intersects each worker profile. A worker cannot spawn another team or subagent.

```bash
python -m aie.adk team run --goal "map and review" --member explorer --member code-reviewer
```

### Session CLI and Python API

```bash
python -m aie.adk status
python -m aie.adk run --prompt "hello from cli"
```

```python
from aie.adk.runtime import AdkRuntime

runtime = AdkRuntime(project=".", backend=None)
runtime.start()
result = runtime.handle("review this module")
runtime.close()
```

`--home` overrides `AIE_HOME` for one command.

## 3. Hands-on QA checklist (Alfredo)

Run these on a local checkout. Use a throwaway data folder so the OS home directory stays clean.

1. Create a data folder and export it. On Windows use a non-OS drive path you control; on Linux/macOS a temp folder is enough.
   - `export AIE_HOME="$PWD/.tmp-adk-home"` (PowerShell: `$env:AIE_HOME = "$PWD\.tmp-adk-home"`)
   - Confirm `python -m aie.adk status` prints that home and does not mention a drive letter from the source tree.
2. Constitution load.
   - Write `$AIE_HOME/AIE.md` with `## Architecture rules` and the sentence `Stay local.`
   - Write `<project>/AIE.md` with `## Architecture rules` and `Project override.`
   - `python -m aie.adk constitution show` must list global then project, and the architecture section must be `Project override.`
3. Skills match, not always-on.
   - `python -m aie.adk skills list` includes `local-recipe-lookup` and `isolated-code-review`.
   - `python -m aie.adk skills match --query "review local source for defects"` returns `isolated-code-review`.
   - `python -m aie.adk skills match --query "xyzzy unmatched"` returns an empty `matches` list.
4. Recipe store is reused.
   - Save a recipe with the existing knowledge tools or Python `RecipeStore`.
   - From an ADK session, `recipe_search` must return that recipe. Confirm `aie/knowledge/recipes.py` is still the only recipe implementation.
5. Destructive hook.
   - In a Python session, run a tool call `run_command` with `rm -rf` against a temp name.
   - The call must be blocked. A command such as `python -c "print(1)"` must still be allowed.
6. Protected path hook.
   - Set `AIE_PROTECTED_PATHS` to a folder, add that folder to a project `hooks.json` protect rule if needed, and try `write_file` inside it.
   - The write must block. A write inside the project root must succeed.
7. Auto-lint.
   - Write a `.py` file through the ADK `write_file` tool.
   - PostToolUse must annotate lint pass or fail. A syntax error file must report `auto-lint failed`.
8. Stop notification.
   - `python -m aie.adk run --prompt "hello"`
   - `$AIE_HOME/hooks/stop.log` must contain a Stop record.
9. Subagent presets and recursion guard.
   - `python -m aie.adk agents list` shows `code-reviewer`, `test-runner`, and `explorer`.
   - Delegate to `explorer` and confirm the parent result has `summary` and no child transcript.
   - From a subagent runtime, `delegate_subagent` must fail with `subagents cannot spawn subagents`.
10. Plugin lifecycle.
    - `plugins validate`, `install`, `list`, `disable`, `enable`, `command hello`, `uninstall` using `aie/adk/builtin/plugins/example-kit`.
    - After enable, `skills list` includes `hello-kit`. After disable, it does not.
11. MCP mock bridge.
    - Copy `aie/adk/builtin/mcp/mcp.example.json` to `$AIE_HOME/mcp.json`. If `python` is not on PATH, set `command` to the same interpreter used for the tests.
    - `python -m aie.adk mcp tools` lists `mcp__mock__echo` and `mcp__mock__ping`.
    - `mcp call --tool mcp__mock__echo --arguments "{\"text\":\"qa\"}"` returns `qa`.
    - An HTTP MCP URL that is not loopback must be rejected.
12. Agent team.
    - `python -m aie.adk team run --goal "map and review" --member explorer --member code-reviewer`
    - Result must include two worker summaries and mailbox messages of kinds `task`, `result`, and `lead-summary`.
13. Offline default.
    - Unset paid API keys. `python -m aie.adk run --prompt "hello"` must succeed on the mock backend.
14. Regression.
    - `python -m pytest tests/test_memory_store.py tests/test_knowledge_phase2.py tests/test_adk_constitution.py tests/test_adk_skills.py tests/test_adk_hooks.py tests/test_adk_subagents.py tests/test_adk_plugins.py tests/test_adk_mcp.py tests/test_adk_teams.py tests/test_adk_runtime.py tests/test_adk_cli.py tests/test_adk_portability.py`
    - `python -m unittest discover -s tests -q`
    - Existing tests must stay green.

## Checks

```bash
python -m pytest tests/test_adk_constitution.py tests/test_adk_skills.py tests/test_adk_hooks.py tests/test_adk_subagents.py tests/test_adk_plugins.py tests/test_adk_mcp.py tests/test_adk_teams.py tests/test_adk_runtime.py tests/test_adk_cli.py tests/test_adk_portability.py
python -m aie.adk status
```
