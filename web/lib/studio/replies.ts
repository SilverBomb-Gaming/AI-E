import { looksLikePlanRequest } from "@/lib/aie/spine/tools";
import { planBoundedRequest } from "@/lib/aie/spine/planner";

import { authorFor } from "./catalog";
import type { BotId } from "./types";

export function localBotReply(botId: BotId, text: string): string {
  const trimmed = text.trim();
  if (botId === "coordinator" || botId === "team") {
    if (looksLikePlanRequest(trimmed)) {
      const plan = planBoundedRequest(trimmed);
      return [
        plan.summary,
        `Status ${plan.status}. Executed engine work: no.`,
        "Local fallback planner. No cloud model was required for this reply.",
      ].join("\n");
    }
    return `${authorFor(botId)} is on the local spine. Ask for a bounded plan, or use Guide Me, Take Over, and Background to review the highlight overlay.`;
  }
  if (botId === "video") {
    return `Video Bot logged that note. Caption and render work stay on this machine. Use Revise on the Watch List to queue a redo.`;
  }
  if (botId === "music") {
    return `Music Bot kept "${trimmed}" as a local cue note. Nothing is uploaded.`;
  }
  if (botId === "image") {
    return `Image Bot kept that note locally. Preview copies never replace the original still.`;
  }
  if (botId === "babylon") {
    return `3D / BABYLON Bot recorded that note. Scene files stay untouched until a reviewed validation job says otherwise.`;
  }
  if (botId === "github") {
    return `GitHub Scout can only give a bounded read from here. Ask about the public spine, not a live push.`;
  }
  return `${authorFor(botId)} saved that note on this machine. No source files were changed.`;
}
