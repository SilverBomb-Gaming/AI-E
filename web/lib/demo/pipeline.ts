import { planBoundedRequest } from "@/lib/aie/spine/planner";
import type { BoundedPlan } from "@/lib/aie/spine/types";

import {
  evaluateHooks,
  listSkills,
  loadConstitution,
  matchSkills,
  runAgentTeam,
  runMockMcp,
  type McpResult,
} from "./adk";
import { emptyKnowledge, searchKnowledge, searchRecipes, type KnowledgeHit, type KnowledgeState } from "./knowledge";
import {
  compactNotes,
  emptyMemory,
  forgetNote,
  searchNotes,
  visibleNotes,
  writeNote,
  type MemoryNote,
  type MemoryState,
} from "./memory";

export type StepStatus = "pending" | "running" | "passed" | "blocked" | "skipped";

export type PipelineStep = {
  id: string;
  index: number;
  title: string;
  status: StepStatus;
  durationMs: number;
  summary: string;
  detail: unknown;
};

export type ShowcaseIntent =
  | "hook"
  | "plan"
  | "memory_write"
  | "memory_search"
  | "memory_compact"
  | "memory_forget"
  | "knowledge"
  | "recipe"
  | "mcp"
  | "team"
  | "plugin"
  | "help";

export type ShowcaseSession = {
  memory: MemoryState;
  knowledge: KnowledgeState;
  pluginEnabled: boolean;
};

export type ShowcaseTurnResult = {
  reply: string;
  intent: ShowcaseIntent;
  blocked: boolean;
  badges: string[];
  steps: PipelineStep[];
  session: ShowcaseSession;
  artifacts: {
    plan?: BoundedPlan;
    notes?: MemoryNote[];
    hits?: KnowledgeHit[];
    fence?: string;
    recipes?: ReturnType<typeof searchRecipes>;
    mcp?: McpResult;
    team?: ReturnType<typeof runAgentTeam>;
    hooks?: ReturnType<typeof evaluateHooks>;
  };
};

export type PipelineOptions = {
  paceMs?: number;
  now?: () => number;
  onStep?: (step: PipelineStep) => void | Promise<void>;
};

const STEP_TITLES = [
  "Layer 3 Hook Guard",
  "Bounded Planner / Router",
  "Memory & Knowledge Retrieval",
  "Subagent / MCP Execution",
  "Verified Response",
] as const;

export function emptyShowcaseSession(): ShowcaseSession {
  return {
    memory: emptyMemory(),
    knowledge: emptyKnowledge(),
    pluginEnabled: false,
  };
}

export function classifyIntent(prompt: string): ShowcaseIntent {
  const text = prompt.trim().toLowerCase();
  if (/\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=/.test(text)) {
    return "hook";
  }
  if (/\b(mcp|tools\/list|ping tool|echo tool)\b/.test(text)) {
    return "mcp";
  }
  if (/\b(two-worker|agent team|delegate this review|subagent team)\b/.test(text)) {
    return "team";
  }
  if (/\b(plugin|example-kit|hello-kit)\b/.test(text)) {
    return "plugin";
  }
  if (/\bcompact\b/.test(text) && /\b(memory|notes?)\b/.test(text)) {
    return "memory_compact";
  }
  if (/\bforget\b/.test(text)) {
    return "memory_forget";
  }
  if (/\b(recall|what do you remember|search memory|remember about)\b/.test(text)) {
    return "memory_search";
  }
  if (/\b(remember|write a note|note that)\b/.test(text)) {
    return "memory_write";
  }
  if (/\brecipe/.test(text)) {
    return "recipe";
  }
  if (/\b(search knowledge|citation|untrusted|retriev|knowledge for)\b/.test(text)) {
    return "knowledge";
  }
  if (/\b(plan|make|build|inventory|controller|unity|godot|unreal|autonomously|ship the build)\b/.test(text)) {
    return "plan";
  }
  return "help";
}

function extractMemoryText(prompt: string): string {
  return prompt
    .replace(/^(please\s+)?(remember that|remember|write a note(?: that)?|note that)\s+/i, "")
    .trim();
}

function extractSearchQuery(prompt: string, fallback: string): string {
  const cleaned = prompt
    .replace(/^(please\s+)?(search knowledge for|search knowledge|find a saved recipe for|find a saved recipe|what do you remember about|recall|forget the|forget)\s+/i, "")
    .replace(/\?+$/, "")
    .trim();
  return cleaned || fallback;
}

async function pace(ms: number): Promise<void> {
  if (ms <= 0) {
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function makeStep(
  index: number,
  status: StepStatus,
  durationMs: number,
  summary: string,
  detail: unknown,
): PipelineStep {
  return {
    id: `step-${index}`,
    index,
    title: STEP_TITLES[index - 1] ?? `Step ${index}`,
    status,
    durationMs,
    summary,
    detail,
  };
}

export async function runShowcaseTurn(
  input: { prompt: string; session?: ShowcaseSession },
  options: PipelineOptions = {},
): Promise<ShowcaseTurnResult> {
  const prompt = input.prompt.trim();
  if (prompt.length < 2) {
    throw new Error("Send a request to run the live sample.");
  }

  const now = options.now ?? Date.now;
  const paceMs = options.paceMs ?? 0;
  let session: ShowcaseSession = {
    memory: input.session?.memory ?? emptyMemory(),
    knowledge: input.session?.knowledge ?? emptyKnowledge(),
    pluginEnabled: Boolean(input.session?.pluginEnabled),
  };

  const steps: PipelineStep[] = [];
  const artifacts: ShowcaseTurnResult["artifacts"] = {};
  const badges = ["0 external APIs"];
  let blocked = false;
  let intent: ShowcaseIntent = "help";
  let reply = "";

  const emit = async (step: PipelineStep) => {
    steps.push(step);
    await options.onStep?.(step);
    await pace(paceMs);
  };

  const timed = async <T>(work: () => T | Promise<T>): Promise<{ value: T; durationMs: number }> => {
    const started = now();
    const value = await work();
    return { value, durationMs: Math.max(1, now() - started) };
  };

  const hookRun = await timed(() => {
    if (/\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=/i.test(prompt) || /^run\s+/i.test(prompt)) {
      return evaluateHooks({ tool: "run_command", command: prompt.replace(/^run\s+/i, "") });
    }
    return evaluateHooks({ tool: "chat_turn", command: prompt });
  });
  artifacts.hooks = hookRun.value;
  const hookBlocked = hookRun.value.some((event) => event.status === "blocked");
  const hookSkipped = !hookBlocked && hookRun.value.every((event) => event.status === "skipped");
  await emit(
    makeStep(
      1,
      hookBlocked ? "blocked" : hookSkipped ? "skipped" : "passed",
      hookRun.durationMs,
      hookBlocked ? "Blocked by PreToolUse" : hookSkipped ? "No matching hook" : "Hook guard passed",
      hookRun.value,
    ),
  );

  if (hookBlocked) {
    blocked = true;
    intent = "hook";
    badges.unshift("Blocked by PreToolUse");
    await emit(makeStep(2, "skipped", 0, "Router stopped after the hook block", { reason: "pre_tool_use" }));
    await emit(makeStep(3, "skipped", 0, "Retrieval skipped", { reason: "pre_tool_use" }));
    await emit(makeStep(4, "skipped", 0, "No tool executed", { executed: false }));
    reply = "PreToolUse blocked a destructive command. No tool ran, and executed engine work stays no.";
    await emit(makeStep(5, "blocked", 0, "Verified blocked response", { reply, executed: false }));
    return { reply, intent, blocked, badges, steps, session, artifacts };
  }

  const routeRun = await timed(() => classifyIntent(prompt));
  intent = routeRun.value;
  await emit(
    makeStep(2, "passed", routeRun.durationMs, `Routed to ${intent.replaceAll("_", " ")}`, {
      intent,
      prompt,
    }),
  );

  const retrievalNeeded = intent === "knowledge" || intent === "recipe" || intent === "memory_search" || intent === "memory_forget";
  const retrievalRun = await timed(() => {
    if (intent === "knowledge") {
      return searchKnowledge(session.knowledge, { query: extractSearchQuery(prompt, prompt) });
    }
    if (intent === "recipe") {
      return { recipes: searchRecipes(extractSearchQuery(prompt, prompt)) };
    }
    if (intent === "memory_search" || intent === "memory_forget") {
      return { notes: searchNotes(session.memory, { project: "demo", query: extractSearchQuery(prompt, prompt) }) };
    }
    return { skipped: true };
  });

  if (intent === "knowledge" && "hits" in retrievalRun.value) {
    artifacts.hits = retrievalRun.value.hits;
    artifacts.fence = retrievalRun.value.fence;
    badges.unshift(`${retrievalRun.value.hits.length} citations`);
  }
  if (intent === "recipe" && "recipes" in retrievalRun.value) {
    const recipes = retrievalRun.value.recipes ?? [];
    artifacts.recipes = recipes;
    badges.unshift(`${recipes.length} recipes`);
  }
  if ("notes" in retrievalRun.value) {
    artifacts.notes = retrievalRun.value.notes;
  }

  await emit(
    makeStep(
      3,
      retrievalNeeded || intent === "memory_forget" ? "passed" : "skipped",
      retrievalRun.durationMs,
      retrievalNeeded || intent === "memory_forget" ? "Retrieved session artifacts" : "Retrieval not required",
      retrievalRun.value,
    ),
  );

  const executionRun = await timed(() => {
    if (intent === "plan") {
      const plan = planBoundedRequest(prompt);
      artifacts.plan = plan;
      return { plan };
    }
    if (intent === "memory_write") {
      const written = writeNote(session.memory, {
        project: "demo",
        agent: "shared",
        text: extractMemoryText(prompt),
      });
      session = { ...session, memory: written.state };
      artifacts.notes = visibleNotes(session.memory, "demo");
      return { note: written.note };
    }
    if (intent === "memory_search") {
      artifacts.notes = searchNotes(session.memory, { project: "demo", query: extractSearchQuery(prompt, prompt) });
      return { notes: artifacts.notes };
    }
    if (intent === "memory_compact") {
      const compacted = compactNotes(session.memory, { project: "demo", agent: "shared" });
      session = { ...session, memory: compacted.state };
      artifacts.notes = visibleNotes(session.memory, "demo");
      return { summary: compacted.summary };
    }
    if (intent === "memory_forget") {
      const matches = searchNotes(session.memory, { project: "demo", query: extractSearchQuery(prompt, "note") });
      const target = matches.find((note) => note.kind === "note") ?? matches[0];
      if (!target) {
        return { forgotten: null };
      }
      session = { ...session, memory: forgetNote(session.memory, { project: "demo", id: target.id }) };
      artifacts.notes = visibleNotes(session.memory, "demo");
      return { forgotten: target };
    }
    if (intent === "mcp") {
      const tool = /\becho\b/.test(prompt.toLowerCase()) ? "echo" : "ping";
      const mcp = runMockMcp({
        method: "tools/call",
        params: { name: tool, arguments: tool === "echo" ? { text: "portable demo" } : {} },
      });
      artifacts.mcp = mcp;
      return { mcp };
    }
    if (intent === "team") {
      const team = runAgentTeam(prompt);
      artifacts.team = team;
      badges.unshift("2 workers");
      return { team };
    }
    if (intent === "plugin") {
      const skills = matchSkills(prompt, session.pluginEnabled);
      return {
        pluginEnabled: session.pluginEnabled,
        skills,
        constitution: loadConstitution(),
      };
    }
    if (intent === "knowledge" || intent === "recipe") {
      return { retrieved: true };
    }
    return {
      help: true,
      skills: listSkills(session.pluginEnabled),
    };
  });

  const executionBlocked = intent === "plan" && artifacts.plan?.status === "blocked_unsafe";
  if (executionBlocked) {
    blocked = true;
    badges.unshift("Planner blocked");
  }
  if (intent === "plan" && artifacts.plan) {
    badges.unshift(artifacts.plan.status);
    badges.unshift("executed engine work = no");
  }
  if (intent === "mcp") {
    badges.unshift("MCP mock");
  }

  await emit(
    makeStep(
      4,
      executionBlocked ? "blocked" : intent === "help" || intent === "knowledge" || intent === "recipe" ? "skipped" : "passed",
      executionRun.durationMs,
      executionBlocked
        ? "Planner blocked unsafe work"
        : intent === "plan"
          ? "Ran plan_bounded_request; executed engine work = no"
          : intent === "help" || intent === "knowledge" || intent === "recipe"
            ? "No extra tool execution"
            : "Executed local demo tools",
      executionRun.value,
    ),
  );

  reply = buildReply(intent, prompt, session, artifacts, executionRun.value);
  await emit(
    makeStep(5, blocked ? "blocked" : "passed", 0, blocked ? "Verified blocked response" : "Verified deterministic response", {
      reply,
      badges,
      executed: false,
    }),
  );

  return { reply, intent, blocked, badges, steps, session, artifacts };
}

function buildReply(
  intent: ShowcaseIntent,
  prompt: string,
  session: ShowcaseSession,
  artifacts: ShowcaseTurnResult["artifacts"],
  execution: unknown,
): string {
  if (intent === "plan" && artifacts.plan) {
    const plan = artifacts.plan;
    return [
      plan.summary,
      `Status ${plan.status}. Engine ${plan.intent.engineTarget ?? "unspecified"}. Executed engine work: no.`,
      plan.blockedItems.length > 0 ? plan.blockedItems.join(" ") : "Review the bounded steps before any local operator work.",
    ].join("\n");
  }
  if (intent === "memory_write") {
    const note = (execution as { note?: MemoryNote }).note;
    return note ? `Stored a session note: ${note.text}` : "Could not store that note.";
  }
  if (intent === "memory_search") {
    const notes = artifacts.notes ?? [];
    if (notes.length === 0) {
      return "No session notes matched that recall request.";
    }
    return `Recalled ${notes.length} note(s):\n${notes.map((note) => `- ${note.text}`).join("\n")}`;
  }
  if (intent === "memory_compact") {
    const summary = (execution as { summary?: MemoryNote | null }).summary;
    return summary
      ? `Compacted older notes into an extractive digest. Newest notes stay verbatim.`
      : "Not enough notes to compact yet. Remember at least three notes first.";
  }
  if (intent === "memory_forget") {
    const forgotten = (execution as { forgotten?: MemoryNote | null }).forgotten;
    return forgotten ? `Forgot the note: ${forgotten.text}` : "No matching session note was available to forget.";
  }
  if (intent === "knowledge") {
    const hits = artifacts.hits ?? [];
    if (hits.length === 0) {
      return "No knowledge passages matched that query.";
    }
    return [
      `Retrieved ${hits.length} cited passage(s) with BM25 + hashing fusion.`,
      ...hits.slice(0, 3).map((hit, index) => `${index + 1}. ${hit.title} / ${hit.heading}: ${hit.text}`),
      "The passages stay inside the untrusted-content fence in the trace details.",
    ].join("\n");
  }
  if (intent === "recipe") {
    const recipes = artifacts.recipes ?? [];
    if (recipes.length === 0) {
      return "No saved recipe matched that request.";
    }
    const recipe = recipes[0];
    return [`Matched recipe: ${recipe?.title}.`, ...(recipe?.steps.map((step, index) => `${index + 1}. ${step}`) ?? [])].join("\n");
  }
  if (intent === "mcp") {
    return `Mock MCP returned ${JSON.stringify(artifacts.mcp?.result ?? artifacts.mcp)}.`;
  }
  if (intent === "team" && artifacts.team) {
    return [
      artifacts.team.lead,
      ...artifacts.team.workers.map((worker) => `${worker.name}: ${worker.result}`),
      "Workers returned results only. No nested subagents were spawned.",
    ].join("\n");
  }
  if (intent === "plugin") {
    if (!session.pluginEnabled) {
      return "The example-kit plugin is off. Enable it in the inspector, then ask again.";
    }
    return "Hello from the example-kit plugin. The session stayed on the mock backend with zero paid APIs.";
  }
  return [
    "This live sample runs AI-E locally and deterministically.",
    "Try a showcase chip for planning, the PreToolUse hook, cited retrieval, session memory, or the two-worker team.",
    `Last request: ${prompt}`,
  ].join("\n");
}
