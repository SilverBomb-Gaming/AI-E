# Agent Development Kit

AI-E now has a local Agent Development Kit (ADK) in `aie/adk`. It adds five layers and two side rails on top of the runtime that already shipped: shared memory, RAG Phase 1 and Phase 2, the local recipe store, the Colibri/Ollama backends, the operator CLI, and the public planner.

The default path is offline. `python -m aie.adk run --prompt "..."` uses the deterministic mock backend. Ollama and OpenAI-compatible local servers (including Colibri) stay optional loopback backends. No paid API is required.

Slice 2 wires those live backends into the ADK loop, the main local CLI, the existing memory MCP server, and a portable starter workflow plugin.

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
| Agent loop / CLI | Public spine calls `plan_bounded_request`. Operator CLI is `app/cli/chat_cli.py`. Memory CLI is `python -m aie.memory`. | No ADK session loop. | `AdkRuntime` + `python -m aie.adk`. Slice 2 also adds `python -m aie adk` and operator `--adk` / `/adk` without changing existing chat flags. |
| Config / paths | `AIE_DATA_ROOT`, `AIE_MEMORY_DIR`, `AIE_KNOWLEDGE_DIR`. | No `AIE_HOME`. | `AIE_HOME` for constitution, skills, plugins, hooks, MCP, teams. Falls back to `AIE_DATA_ROOT`, then `~/.aie`. |
| Tool runner | Operator `capability_executor` and spine planner tool. | No ADK tool runner with hooks. | `aie.adk.tools.ToolRuntime` for read/write/delete/list/grep/command/recipe/delegate/MCP. |
| Backends | Ollama adapter, knowledge Ollama/Colibri through gpu_guard. | No ADK model profile. | Mock (default), live loopback Ollama `/api/chat`, and OpenAI-compatible `/v1/chat/completions` for Colibri. |

Existing contracts stay in place: public demo still exposes only the planner, memory MCP still serves memory tools, recipes stay in `recipes.sqlite3`, and Colibri remains a guarded localhost backend.

## 2. Architecture

```
Session start
  -> Layer 1 constitution (always)
  -> Layer 5 enabled plugins
  -> Layer 3 SessionStart hooks
  -> user request
       -> Layer 2 skill match (inline load or fork)
       -> model turn (mock / Ollama / OpenAI-compatible / Colibri)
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
| `AIE_KNOWLEDGE_DIR` | Existing knowledge + recipe store. `recipe_search` / `recipe_save` use this. |
| `AIE_PROTECTED_PATHS` | Extra write/delete-block roots for the protect-paths hook (`os.pathsep` separated). |
| `AIE_BLOCKED_ROOTS` | Extra blocked write roots. Alias: `AIE_PROTECTED_DRIVES`. No drive letter is hardcoded. |
| `AIE_ADK_BACKEND` | `mock` (default), `ollama`, `colibri`, or `openai-compatible`. |
| `AIE_ADK_MODEL` | Optional model name for the selected live backend. |
| `OLLAMA_HOST` / `OLLAMA_BASE_URL` / `AIE_OLLAMA_BASE_URL` | Loopback Ollama URL. Default `http://127.0.0.1:11434`. |
| `AIE_COLIBRI_BASE_URL` / `AIE_ADK_OPENAI_BASE_URL` | Loopback OpenAI-compatible URL. Default `http://127.0.0.1:8000/v1`. |
| `AIE_ADK_MEMORY_MCP` | Set to `1` to attach the existing memory MCP server over stdio. |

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
python -m aie.adk mcp memory-config
python -m aie.adk mcp list
python -m aie.adk mcp tools
python -m aie.adk mcp call --tool mcp__mock__ping --arguments "{}"
```

Set `AIE_ADK_MEMORY_MCP=1` or copy the memory server from `mcp.example.json` to call `mcp__memory__memory_write` and the other existing memory tools. Knowledge tools appear when `AIE_KNOWLEDGE_MCP=1`. Every MCP call still runs Layer 3 `PreToolUse` and `PostToolUse`.

### Side Rail B — Agent Teams

A lead starts Layer 4 workers in parallel, writes tasks to a mailbox, collects result messages, and returns a lead summary. Team permission profile intersects each worker profile. A worker cannot spawn another team or subagent.

```bash
python -m aie.adk team run --goal "map and review" --member explorer --member code-reviewer
```

### Session CLI and Python API

```bash
python -m aie.adk status
python -m aie.adk backends
python -m aie.adk run --prompt "hello from cli"
python -m aie adk status
python -m app.cli.chat --adk --adk-prompt "hello from cli"
```

Live loopback backends:

```bash
export AIE_ADK_BACKEND=ollama
export OLLAMA_HOST=127.0.0.1:11434
python -m aie.adk run --backend ollama --prompt "hello from ollama"

export AIE_ADK_BACKEND=colibri
export AIE_COLIBRI_BASE_URL=http://127.0.0.1:8000/v1
python -m aie.adk run --backend colibri --prompt "hello from colibri"
```

A remote URL is rejected. Isolated subagents, `context: fork` skills, and Agent Teams inherit a live parent backend when the session is not on mock.

```python
from aie.adk.runtime import AdkRuntime

runtime = AdkRuntime(project=".", backend=None)
runtime.start()
result = runtime.handle("review this module")
runtime.close()
```

`--home` overrides `AIE_HOME` for one command.

## Slice 2

### Live local backends

`aie.adk.backends` keeps `mock` as the default. `ollama` posts to loopback `/api/chat`. `colibri` and `openai-compatible` post to loopback `/v1/chat/completions`. Tool schemas are sent with the request, and tool calls in the response are executed through the existing hook-aware runner.

### Main CLI

- `python -m aie.adk ...` remains the dedicated ADK CLI.
- `python -m aie adk ...` dispatches to the same CLI.
- `python -m aie memory ...` dispatches to the existing memory CLI.
- Operator chat keeps `--debug`, `--debug-routing`, `--chat-id`, and `--sender-label`. New optional flags are `--adk`, `--adk-prompt`, and `--adk-backend`. Inside chat, `/adk <prompt>` runs one ADK turn.

### Memory MCP bridge

`python -m aie.memory.mcp_server` is unchanged. The ADK client starts that process over stdio, namespaces tools as `mcp__memory__<tool>`, and enforces Layer 3 hooks. Allowed calls write a PostToolUse audit line to `$AIE_HOME/hooks/audit.log`. A PreToolUse deny returns before the server tool runs.

### Starter workflow plugin

```bash
python -m aie.adk plugins validate aie/adk/builtin/plugins/workflow-kit
python -m aie.adk plugins install aie/adk/builtin/plugins/workflow-kit
```

The pack adds:

- Hooks for `AIE_PROTECTED_PATHS`, `AIE_BLOCKED_ROOTS` / `AIE_PROTECTED_DRIVES`, MCP audit, and pre-flight QA
- Skills and commands for recipe auto-discovery (`recipe_search` / `recipe_save`) and pre-flight QA
- Worker profiles `mock-worker`, `ollama-worker`, and `openai-worker`

`example-kit` stays available.

### Detached background jobs

`run_command` still defaults to a 15 second timeout. Long local work uses `aie.adk.jobs`:

```bash
python -m aie.adk jobs start --command-line "python -c \"print('ok')\""
python -m aie.adk jobs status --id JOB
python -m aie.adk jobs logs --id JOB
python -m aie.adk jobs poll --id JOB --timeout 30
python -m aie.adk jobs cancel --id JOB
```

Jobs write a log, a PID, and `done.marker` under `$AIE_HOME/jobs` or `AIE_JOBS_DIR`. `start_job` is hook-enforced.

### code2video-kit plugin

Local procedural video lives in `aie/adk/builtin/plugins/code2video-kit`. Details, env vars, license notes, and the hands-on checklist are in [CODE2VIDEO_KIT.md](CODE2VIDEO_KIT.md).

```bash
python -m aie.adk plugins validate aie/adk/builtin/plugins/code2video-kit
python -m aie.adk plugins install aie/adk/builtin/plugins/code2video-kit
```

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
15. Live backend config, still loopback-only.
    - `python -m aie.adk backends` reports `mock` by default.
    - Set `OLLAMA_HOST=127.0.0.1:11434` and `python -m aie.adk backends --backend ollama`. The printed URL must stay on loopback.
    - Set `AIE_COLIBRI_BASE_URL=http://127.0.0.1:8000/v1` and `python -m aie.adk backends --backend colibri`.
    - A non-loopback URL must fail closed.
16. Main CLI wiring.
    - `python -m aie adk status` matches `python -m aie.adk status`.
    - `python -m app.cli.chat --help` still lists `--debug` and `--chat-id`.
    - `python -m app.cli.chat --adk --adk-prompt "hello"` returns a mock ADK reply.
17. Memory MCP hook bridge.
    - `export AIE_ADK_MEMORY_MCP=1` and point `AIE_MEMORY_DIR` at a throwaway folder.
    - `python -m aie.adk mcp tools` lists `mcp__memory__memory_write`.
    - Write a note through `mcp call`, then confirm `$AIE_HOME/hooks/audit.log` recorded the PostToolUse event.
    - A PreToolUse deny on `mcp__memory__memory_forget` must leave the note searchable.
18. Workflow kit.
    - Validate, install, and enable `aie/adk/builtin/plugins/workflow-kit`.
    - `skills list` includes `recipe-autodiscovery` and `preflight-qa`.
    - `agents list` includes `mock-worker`, `ollama-worker`, and `openai-worker`.
    - Set `AIE_PROTECTED_PATHS` to a temp folder and confirm `write_file` / `delete_file` inside it are blocked.
19. Slice 2 automated checks.
    - `python -m pytest tests/test_adk_backends.py tests/test_adk_memory_mcp_e2e.py tests/test_adk_workflow_kit.py tests/test_adk_main_cli.py`
20. Detached jobs and code2video-kit.
    - Follow the numbered checklist in [CODE2VIDEO_KIT.md](CODE2VIDEO_KIT.md).
    - `python -m pytest tests/test_adk_jobs.py tests/test_adk_code2video_kit.py`

## Checks

```bash
python -m pytest tests/test_adk_constitution.py tests/test_adk_skills.py tests/test_adk_hooks.py tests/test_adk_subagents.py tests/test_adk_plugins.py tests/test_adk_mcp.py tests/test_adk_teams.py tests/test_adk_runtime.py tests/test_adk_cli.py tests/test_adk_portability.py tests/test_adk_backends.py tests/test_adk_memory_mcp_e2e.py tests/test_adk_workflow_kit.py tests/test_adk_main_cli.py tests/test_adk_jobs.py tests/test_adk_code2video_kit.py
python -m aie.adk status
python -m aie adk status
```
