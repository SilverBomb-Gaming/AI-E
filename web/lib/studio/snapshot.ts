import { DEFAULT_THEME_ID, THEMES } from "@/design-system/themes";

import { BOTS, INITIAL_CAPTURES, INITIAL_JOBS, INITIAL_TIMELINE, WORKSPACES } from "./catalog";
import type { Capture, Job, PerformanceMode, TimelineBar } from "./types";

export function buildStudioSnapshot(input: {
  chatMode: "demo" | "live";
  llmConfigured: boolean;
  runtime?: "local" | "demo";
  gpu?: { name: string; util: number; source: string };
  performanceMode?: PerformanceMode;
  backgroundLabel?: string;
  captures?: Capture[];
  jobs?: Job[];
  timeline?: TimelineBar[];
  guidance?: string[];
  ollama?: {
    reachable: boolean;
    models: string[];
    selectedModel: string;
    effectiveModel: string | null;
  };
  watchSource?: "local" | "demo";
}) {
  const gpu = input.gpu ?? { name: "Demo GPU", util: 67, source: "demo" };
  const performanceMode = input.performanceMode ?? "ai";
  return {
    ok: true as const,
    source: input.runtime === "local" ? ("local" as const) : ("demo" as const),
    runtime: input.runtime ?? ("demo" as const),
    themeDefault: DEFAULT_THEME_ID,
    themes: THEMES.map((theme) => ({ id: theme.id, label: theme.label })),
    chatMode: input.chatMode,
    llmConfigured: input.llmConfigured,
    gpu,
    performanceMode,
    background: {
      label: input.backgroundLabel ?? "Rendering episode captions...",
      elapsedSec: 102,
    },
    workspaces: WORKSPACES,
    bots: BOTS,
    captures: input.captures ?? INITIAL_CAPTURES,
    jobs: input.jobs ?? INITIAL_JOBS,
    timeline: input.timeline ?? INITIAL_TIMELINE,
    guidance: input.guidance ?? [],
    ollama: input.ollama ?? {
      reachable: false,
      models: [],
      selectedModel: "",
      effectiveModel: null,
    },
    watchSource: input.watchSource ?? "demo",
  };
}
