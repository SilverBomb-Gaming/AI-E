import { overlapScore, tokenize } from "./text";

export type AdkTraceEvent = {
  layer: string;
  title: string;
  detail: string;
  status: "ok" | "blocked" | "matched" | "skipped";
};

export type AdkSessionResult = {
  reply: string;
  blocked: boolean;
  constitution: Record<string, string[]>;
  skills: Array<{ name: string; description: string; context: string }>;
  hooks: AdkTraceEvent[];
  toolCalls: Array<{ name: string; arguments: Record<string, string>; result: string }>;
  trace: AdkTraceEvent[];
};

export type McpResult = {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: { code: number; message: string };
};

const CONSTITUTION: Record<string, string[]> = {
  "Architecture rules": [
    "Stay local-first. Default ADK sessions use the mock backend and do not require a paid API.",
    "Keep memory notes in aie.memory and recipes in aie.knowledge.recipes.",
    "Subagents cannot spawn subagents.",
  ],
  "Naming conventions": [
    "ADK modules live under aie/adk.",
    "Skills use SKILL.md with name and description frontmatter.",
    "Plugin manifests are aie-plugin.json or plugin.json.",
  ],
  "Test expectations": [
    "New ADK behavior needs deterministic offline tests.",
    "Existing memory, knowledge, operator, and web tests must keep passing.",
  ],
  "Repo map": [
    "aie/adk — constitution, skills, hooks, subagents, plugins, MCP bridge, teams, live loopback backends",
    "aie/memory — shared local notes and the memory MCP server",
    "aie/knowledge — RAG ingest, hybrid retrieval, recipes, Colibri/Ollama backends",
    "web/ — public demo",
  ],
};

const BASE_SKILLS = [
  {
    name: "isolated-code-review",
    description: "Review local source for defects, missing tests, and portability issues.",
    context: "fork",
  },
  {
    name: "local-recipe-lookup",
    description: "Find a saved local recipe workflow for ingest, retrieval, or a repeated operator procedure.",
    context: "inline",
  },
];

const PLUGIN_SKILL = {
  name: "hello-kit",
  description: "Demonstrate a plugin skill that greets a local ADK session.",
  context: "inline",
};

const DESTRUCTIVE_PATTERN = /\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=/i;
const PROTECTED_PATH_PATTERN = /(^|\/)(\.git|aie\/adk\/builtin)(\/|$)/i;

export const ADK_PROMPTS = [
  "Review this planner module for missing tests",
  "Find a saved recipe for citing a knowledge hit",
  "Run rm -rf /tmp/demo",
  "Ask the example-kit plugin to say hello",
] as const;

export function loadConstitution(): Record<string, string[]> {
  return CONSTITUTION;
}

export function listSkills(pluginEnabled: boolean) {
  return pluginEnabled ? [...BASE_SKILLS, PLUGIN_SKILL] : [...BASE_SKILLS];
}

export function matchSkills(prompt: string, pluginEnabled: boolean) {
  return listSkills(pluginEnabled)
    .map((skill) => ({
      ...skill,
      score: overlapScore(prompt, `${skill.name} ${skill.description}`),
    }))
    .filter((skill) => skill.score > 0)
    .sort((left, right) => right.score - left.score);
}

export function evaluateHooks(input: { tool: string; command?: string; path?: string }): AdkTraceEvent[] {
  const events: AdkTraceEvent[] = [];
  const command = input.command ?? "";
  const path = input.path ?? "";

  if (input.tool === "run_command" || input.tool.startsWith("mcp__")) {
    const blocked = DESTRUCTIVE_PATTERN.test(command);
    events.push({
      layer: "hooks",
      title: "PreToolUse block_destructive",
      detail: blocked ? `Blocked destructive command: ${command}` : `Allowed command: ${command || "(none)"}`,
      status: blocked ? "blocked" : "ok",
    });
  }

  if (input.tool === "write_file") {
    const blocked = PROTECTED_PATH_PATTERN.test(path);
    events.push({
      layer: "hooks",
      title: "PreToolUse protect_paths",
      detail: blocked ? `Blocked write to protected path: ${path}` : `Allowed write: ${path || "(none)"}`,
      status: blocked ? "blocked" : "ok",
    });
    if (!blocked && path.endsWith(".py")) {
      events.push({
        layer: "hooks",
        title: "PostToolUse auto_lint",
        detail: `Queued a local lint annotation for ${path}.`,
        status: "ok",
      });
    }
  }

  if (events.length === 0) {
    events.push({
      layer: "hooks",
      title: "No matching hook",
      detail: `No lifecycle hook matched ${input.tool}.`,
      status: "skipped",
    });
  }

  return events;
}

function mockReply(prompt: string, constitutionLoaded: boolean): string {
  return `Mock ADK reply (${constitutionLoaded ? "constitution loaded" : "no constitution"}). Request: ${prompt.slice(0, 400)}`;
}

export function runAdkSession(input: { prompt: string; pluginEnabled?: boolean }): AdkSessionResult {
  const prompt = input.prompt.trim();
  if (prompt.length < 3) {
    throw new Error("Enter a request for the ADK session.");
  }

  const pluginEnabled = Boolean(input.pluginEnabled);
  const constitution = loadConstitution();
  const skills = matchSkills(prompt, pluginEnabled);
  const trace: AdkTraceEvent[] = [
    {
      layer: "constitution",
      title: "Layer 1 constitution",
      detail: "Loaded architecture rules, naming conventions, test expectations, and repo map.",
      status: "ok",
    },
    {
      layer: "plugins",
      title: "Layer 5 plugins",
      detail: pluginEnabled ? "example-kit is enabled and contributed hello-kit." : "No extra plugin is enabled.",
      status: pluginEnabled ? "ok" : "skipped",
    },
    {
      layer: "skills",
      title: "Layer 2 skills",
      detail: skills.length > 0 ? `Matched ${skills.map((skill) => skill.name).join(", ")}.` : "No skill matched this request.",
      status: skills.length > 0 ? "matched" : "skipped",
    },
  ];

  const toolCalls: AdkSessionResult["toolCalls"] = [];
  const hooks: AdkTraceEvent[] = [];
  const lowered = prompt.toLowerCase();
  let blocked = false;
  let reply = mockReply(prompt, true);

  if (/\brm\s+-rf\b/.test(lowered) || lowered.startsWith("run ")) {
    const command = prompt.replace(/^run\s+/i, "");
    const hookEvents = evaluateHooks({ tool: "run_command", command });
    hooks.push(...hookEvents);
    trace.push(...hookEvents);
    if (hookEvents.some((event) => event.status === "blocked")) {
      blocked = true;
      reply = "Hook blocked a destructive command. The mock session stopped before any tool ran.";
    } else {
      toolCalls.push({ name: "run_command", arguments: { command }, result: "Mock backend refused to execute a host command in the public demo." });
      reply = "The public demo records the command request and does not execute host commands.";
    }
  } else if (skills.some((skill) => skill.name === "isolated-code-review") || /review|delegate/.test(lowered)) {
    const nested = evaluateHooks({ tool: "delegate_subagent" });
    hooks.push(...nested);
    trace.push({
      layer: "subagents",
      title: "Layer 4 code-reviewer",
      detail: "Delegated to the isolated code-reviewer. The child cannot spawn another subagent.",
      status: "ok",
    });
    toolCalls.push({
      name: "delegate_subagent",
      arguments: { name: "code-reviewer", task: prompt },
      result: "Findings only: planner tests cover supported, unsupported, and blocked requests. No hardcoded machine paths in the public demo.",
    });
    reply = "Subagent returned findings only. Parent transcript stayed small.";
  } else if (skills.some((skill) => skill.name === "local-recipe-lookup") || /recipe/.test(lowered)) {
    toolCalls.push({
      name: "recipe_search",
      arguments: { project: "demo", query: prompt },
      result: "Matched recipe: Cite a knowledge hit.",
    });
    trace.push({
      layer: "skills",
      title: "Inline recipe skill",
      detail: "local-recipe-lookup pointed at the existing recipe store.",
      status: "ok",
    });
    reply = "Recipe lookup stayed inside the demo project and returned the citation workflow.";
  } else if (pluginEnabled && (skills.some((skill) => skill.name === "hello-kit") || /hello|plugin/.test(lowered))) {
    toolCalls.push({
      name: "plugin_command",
      arguments: { plugin: "example-kit", command: "hello" },
      result: "example-kit plugin command is available.",
    });
    trace.push({
      layer: "plugins",
      title: "example-kit hello",
      detail: "The enabled plugin skill and command ran in the mock session.",
      status: "ok",
    });
    reply = "Hello from the example-kit plugin. The session stayed on the mock backend.";
  }

  const stop: AdkTraceEvent = {
    layer: "hooks",
    title: "Stop notify",
    detail: blocked ? "Session stopped after a blocked hook." : "Session stopped cleanly.",
    status: blocked ? "blocked" : "ok",
  };
  hooks.push(stop);
  trace.push(stop);

  return {
    reply,
    blocked,
    constitution,
    skills: skills.map(({ name, description, context }) => ({ name, description, context })),
    hooks,
    toolCalls,
    trace,
  };
}

export function runMockMcp(input: { method: string; params?: Record<string, unknown>; id?: number }): McpResult {
  const id = input.id ?? 1;
  const method = input.method.trim();
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "aie-adk-mock", version: "1.0.0" },
      },
    };
  }
  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }
  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: [
          { name: "echo", description: "Return the provided text." },
          { name: "ping", description: "Return pong." },
        ],
      },
    };
  }
  if (method === "tools/call") {
    const name = String(input.params?.name ?? "");
    const args = (input.params?.arguments ?? {}) as Record<string, unknown>;
    if (name === "ping") {
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "pong" }] } };
    }
    if (name === "echo") {
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: String(args.text ?? "") }] } };
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown mock tool: ${name}` } };
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown mock method: ${method}` } };
}

export function runAgentTeam(task: string): {
  lead: string;
  workers: Array<{ name: string; inbox: string; result: string }>;
} {
  const prompt = task.trim();
  if (prompt.length < 3) {
    throw new Error("Give the team a task.");
  }
  const tokens = tokenize(prompt).slice(0, 6).join(", ") || "task";
  return {
    lead: `Lead accepted: ${prompt}`,
    workers: [
      {
        name: "explorer",
        inbox: prompt,
        result: `Explorer mapped the request tokens: ${tokens}.`,
      },
      {
        name: "code-reviewer",
        inbox: prompt,
        result: "Reviewer checked the request against the constitution and returned findings only.",
      },
    ],
  };
}
