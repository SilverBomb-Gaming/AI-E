import type { PerformanceMode } from "../types";
import { isHostedDemoEnvironment } from "./watch";
import { completeOllamaChat, probeOllama, studioSystemPrompt } from "./ollama";
import { readStudioSettings } from "./settings";
import { readStudioState } from "./state-store";

type StudioTurn = { role: "user" | "assistant"; content: string };

export async function tryStudioOllamaReply(botId: string, messages: StudioTurn[], performanceMode?: PerformanceMode): Promise<string | null> {
  if (isHostedDemoEnvironment()) return null;
  const settings = await readStudioSettings();
  const mode = performanceMode ?? (await readStudioState()).performanceMode;
  const probe = await probeOllama(settings);
  if (!probe.reachable || !probe.effectiveModel) return null;
  const history = messages
    .filter((message) => message.content.trim())
    .slice(-8)
    .map((message) => ({ role: message.role, content: message.content }));
  if (history.length === 0) return null;
  return completeOllamaChat({
    baseUrl: probe.baseUrl,
    model: probe.effectiveModel,
    messages: [{ role: "system", content: studioSystemPrompt(botId, mode) }, ...history],
  });
}
