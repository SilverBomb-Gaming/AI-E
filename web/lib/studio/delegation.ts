import { kindLabelForModule, type BotModule, type StudioBot } from "./bot-model";

export type DelegationIntent = {
  module: BotModule;
  title: string;
  botId?: string;
};

const ACTION = /\b(run|queue|process|render|review|delegate|transcode|inspect|pass|handoff)\b/i;

export function detectDelegation(text: string, explicitModule?: string, bots: StudioBot[] = []): DelegationIntent | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (explicitModule && explicitModule !== "coordinator" && explicitModule !== "custom") {
    const requested = explicitModule as BotModule;
    if (requested === "video" || requested === "music" || requested === "image" || requested === "3d" || requested === "research") {
      return { module: requested, title: kindLabelForModule(requested) };
    }
  }

  const named = bots.find((bot) => bot.enabled && !bot.builtIn && trimmed.toLowerCase().includes(bot.name.toLowerCase()));
  if (named && ACTION.test(trimmed)) {
    const requested = named.module === "coordinator" ? "custom" : named.module;
    return { module: requested, title: `${kindLabelForModule(requested)} · ${named.name}`, botId: named.id };
  }

  if (!ACTION.test(trimmed)) return null;
  if (/\b(video|caption|transcode|clip|thumbnail)\b/i.test(trimmed)) return { module: "video", title: "Video pass" };
  if (/\b(music|audio|stem|score|cue|waveform)\b/i.test(trimmed)) return { module: "music", title: "Music pass" };
  if (/\b(image|still|photo|picture)\b/i.test(trimmed)) return { module: "image", title: "Image pass" };
  if (/\b(3d|babylon|blender|scene)\b/i.test(trimmed)) return { module: "3d", title: "3D inspection" };
  if (/\b(github|research|scout)\b/i.test(trimmed)) return { module: "research", title: "Research note" };
  return null;
}

export function pickSpecialist(bots: StudioBot[], module: BotModule, preferredId?: string): StudioBot | null {
  const enabled = bots.filter((bot) => bot.enabled);
  if (preferredId) {
    const preferred = enabled.find((bot) => bot.id === preferredId);
    if (preferred) return preferred;
  }
  const matches = enabled.filter((bot) => bot.module === module);
  return matches.find((bot) => bot.builtIn) ?? matches[0] ?? null;
}

export function handoffText(bot: StudioBot, title: string, code: string): string {
  return `Handoff → ${bot.name}\n${title}\nJob ${code} is in the local queue.`;
}
