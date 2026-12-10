export type AgentStep = {
  targetId: string;
  badge: string;
  effect: "none" | "approve" | "note";
};

export const GUIDE_SCRIPT: readonly AgentStep[] = [
  { targetId: "approve", badge: "AI-E • Clicking Approve", effect: "none" },
  { targetId: "revise", badge: "AI-E • Opening Revise", effect: "none" },
  { targetId: "composer", badge: "AI-E • Typing…", effect: "none" },
];

export const TAKEOVER_SCRIPT: readonly AgentStep[] = [
  { targetId: "approve", badge: "AI-E • Clicking Approve", effect: "approve" },
  { targetId: "composer", badge: "AI-E • Typing…", effect: "note" },
];

export function scriptFor(mode: "guide" | "takeover"): readonly AgentStep[] {
  return mode === "guide" ? GUIDE_SCRIPT : TAKEOVER_SCRIPT;
}
