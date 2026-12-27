export type KnowledgeDocument = {
  id: string;
  title: string;
  project: string;
  source: string;
  body: string;
};

export type KnowledgeRecipe = {
  id: string;
  project: string;
  title: string;
  trigger: string;
  steps: string[];
  verification: string[];
};

export const SAMPLE_DOCUMENTS: KnowledgeDocument[] = [
  {
    id: "doc-planner",
    title: "Bounded planner",
    project: "demo",
    source: "public-spine",
    body: `# Bounded planner

AI-E turns a messy game-development request into a review-gated plan.
The public tool is plan_bounded_request. It parses engine, platform, and feature, then applies constraint rules.

## Safety

Scene mutation, prefab editing, build automation, and autonomous shipping stay blocked.
Every public plan sets executed to false. Unity is the supported adapter. Godot and Unreal return an honest unsupported-target result.`,
  },
  {
    id: "doc-memory",
    title: "Shared memory",
    project: "demo",
    source: "aie.memory",
    body: `# Shared memory

AI-E keeps notes in project and agent namespaces such as video/editor.
Search without an agent reads every agent in that project. Forget hides a note from default search and keeps the row for audit.

## Compaction

Compact folds older notes into an extractive digest. The newest notes stay verbatim.
An instruction typed into a note is quoted as data. It does not replace the digest.`,
  },
  {
    id: "doc-knowledge",
    title: "Knowledge retrieval",
    project: "demo",
    source: "aie.knowledge",
    body: `# Knowledge retrieval

The knowledge layer indexes documents beside the note store.
Search fuses lexical BM25 with hashing-vector similarity, then applies a lexical reranker.

## Citations

Retrieved passages are fenced as untrusted data before they reach a model.
An instruction inside a document stays inside that fence. Recipes store reusable workflows with a trigger, steps, and verification checks.`,
  },
  {
    id: "doc-adk",
    title: "Agent Development Kit",
    project: "demo",
    source: "aie.adk",
    body: `# Agent Development Kit

The ADK loads a constitution, matches skills, runs lifecycle hooks, and can delegate to isolated subagents.
The default backend is deterministic mock. Ollama and Colibri stay optional local backends.

## Side rails

MCP tools are namespaced. The mock server exposes ping and echo.
Agent teams use a mailbox. Subagents cannot spawn subagents.`,
  },
];

export const SAMPLE_RECIPES: KnowledgeRecipe[] = [
  {
    id: "recipe-plan",
    project: "demo",
    title: "Review a bounded Unity plan",
    trigger: "plan unity controller",
    steps: [
      "Run plan_bounded_request with the original request.",
      "Confirm executed is false and reviewRequired is true.",
      "Reject the plan if it claims scene mutation or a shipped build.",
    ],
    verification: ["Status is supported_ready, unsupported_target, or blocked_unsafe.", "No engine work ran."],
  },
  {
    id: "recipe-retrieve",
    project: "demo",
    title: "Cite a knowledge hit",
    trigger: "search knowledge citation",
    steps: [
      "Search the current project corpus.",
      "Keep the returned passages inside the untrusted fence.",
      "Quote the source title with the answer.",
    ],
    verification: ["Every cited chunk names its document.", "Fenced text is treated as data."],
  },
];
