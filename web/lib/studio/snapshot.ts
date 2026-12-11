import { DEFAULT_THEME_ID, THEMES } from "@/design-system/themes";

import { BOTS, INITIAL_CAPTURES, INITIAL_JOBS, INITIAL_TIMELINE, WORKSPACES } from "./catalog";

export function buildStudioSnapshot(input: { chatMode: "demo" | "live"; llmConfigured: boolean }) {
  return {
    ok: true as const,
    source: "local-fallback" as const,
    themeDefault: DEFAULT_THEME_ID,
    themes: THEMES.map((theme) => ({ id: theme.id, label: theme.label })),
    chatMode: input.chatMode,
    llmConfigured: input.llmConfigured,
    gpu: { name: "Local GPU", util: 67 },
    background: { label: "Rendering episode captions...", elapsedSec: 102 },
    workspaces: WORKSPACES,
    bots: BOTS,
    captures: INITIAL_CAPTURES,
    jobs: INITIAL_JOBS,
    timeline: INITIAL_TIMELINE,
  };
}
