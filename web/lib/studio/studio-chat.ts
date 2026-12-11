import { toDisplayJob, type StudioBot, type StudioSettings } from "./bot-model";
import { readBots } from "./bots-store";
import { isStudioDemo } from "./data-dir";
import { detectDelegation, handoffText, pickSpecialist } from "./delegation";
import { ollamaBaseUrl, ollamaReply, resolveOllamaModel } from "./ollama";
import { enqueueJob, ensureStudioLayout } from "./production";
import { localBotReply } from "./replies";
import { createId, readStudioState, updateStudioState, type PersistedStudio } from "./studio-state";
import type { ChatLine } from "./types";

export type StudioTurn = {
  mode: "demo" | "live";
  reply: string;
  toolCalls: [];
  delegation: null | { jobId: string; code: string; botId: string; botName: string; module: string };
  roster: StudioBot[];
  threads: Record<string, ChatLine[]>;
  jobs: ReturnType<typeof toDisplayJob>[];
  watchItems: PersistedStudio["watchItems"];
  productionOn: boolean;
  performanceMode: "ai" | "game";
  pill: string;
  settings: StudioSettings;
};

function safeMessageId(value: string | undefined): string {
  if (value && /^m-[a-zA-Z0-9-]{1,80}$/.test(value)) return value;
  return createId("m");
}

function deterministic(bot: StudioBot, text: string, demo: boolean): string {
  if (bot.builtIn) return localBotReply(bot.id, text);
  const mode = demo
    ? "Demo mode is on, so this reply stays deterministic."
    : "Ollama is not running, so this reply stays deterministic.";
  return `${bot.name}: ${mode} ${bot.role}`;
}

async function modelReply(bot: StudioBot, history: ChatLine[], text: string, settings: StudioSettings): Promise<string> {
  const demo = isStudioDemo();
  if (!demo) {
    const baseUrl = ollamaBaseUrl(settings);
    const model = await resolveOllamaModel(baseUrl, bot.model, settings.ollamaModel);
    if (model) {
      const messages = history
        .filter((line) => line.role === "user" || line.role === "assistant")
        .slice(-8)
        .map((line) => ({ role: line.role as "user" | "assistant", content: line.text }));
      messages.push({ role: "user", content: text });
      const answer = await ollamaReply({
        baseUrl,
        model,
        systemPrompt: bot.systemPrompt || bot.role,
        messages,
      });
      if (answer) return answer;
    }
  }
  return deterministic(bot, text, demo);
}

function turnFrom(state: PersistedStudio, roster: StudioBot[], reply: string, delegation: StudioTurn["delegation"]): StudioTurn {
  const active = state.jobs.find((job) => job.status === "rendering");
  const pill =
    state.settings.performanceMode === "game"
      ? "GAME MODE • PAUSED"
      : active
        ? `Constant Production · ${active.title}`
        : state.settings.constantProduction
          ? "Constant Production · Auto-Run"
          : "Rendering episode captions...";
  return {
    mode: isStudioDemo() ? "demo" : "live",
    reply,
    toolCalls: [],
    delegation,
    roster,
    threads: state.threads,
    jobs: state.jobs.map(toDisplayJob),
    watchItems: state.watchItems,
    productionOn: state.settings.constantProduction,
    performanceMode: state.settings.performanceMode,
    pill,
    settings: state.settings,
  };
}

export async function handleStudioMessage(
  dataDir: string,
  input: { botId: string; text: string; messageId?: string; module?: string },
): Promise<StudioTurn | { error: string; status: number }> {
  const text = input.text.trim();
  if (!text) return { error: "Send at least one chat message.", status: 400 };
  if (text.length > 4000) return { error: "Message is too long.", status: 400 };

  const bots = await readBots(dataDir);
  const speaker = input.botId === "team" ? bots.find((bot) => bot.id === "coordinator") : bots.find((bot) => bot.id === input.botId);
  if (!speaker) return { error: "Bot not found.", status: 404 };

  const initial = await readStudioState(dataDir);
  await ensureStudioLayout(dataDir, initial.settings.watchFolders);

  const canDelegate = input.botId === "team" || speaker.id === "coordinator" || speaker.module === "coordinator";
  const intent = canDelegate ? detectDelegation(text, input.module, bots) : null;
  const target = intent ? pickSpecialist(bots, intent.module, intent.botId) : null;
  const userLine: ChatLine = {
    id: safeMessageId(input.messageId),
    role: "user",
    author: "You",
    text,
    at: new Date().toISOString(),
    kind: "message",
  };

  let delegation: StudioTurn["delegation"] = null;
  let reply = "";
  let handoff: ChatLine | null = null;

  if (intent && target) {
    const queued = await enqueueJob(dataDir, {
      module: intent.module,
      title: intent.title,
      bot: target,
    });
    handoff = {
      id: createId("m"),
      role: "assistant",
      author: "AI-E Coordinator",
      text: handoffText(target, intent.title, queued.job.code),
      at: new Date().toISOString(),
      kind: "handoff",
      jobId: queued.job.id,
      botId: target.id,
    };
    delegation = {
      jobId: queued.job.id,
      code: queued.job.code,
      botId: target.id,
      botName: target.name,
      module: target.module,
    };
    const paused = queued.state.settings.performanceMode === "game";
    reply = `${handoff.text}\n${paused ? "Game Mode is paused, so the job stays in the FIFO queue." : "The specialist is waiting on the local queue."}`;
  } else {
    const history = input.botId === "team" ? initial.teamChat : (initial.threads[input.botId] ?? []);
    reply = await modelReply(speaker, history, text, initial.settings);
  }

  const assistant: ChatLine = {
    id: createId("m"),
    role: "assistant",
    author: input.botId === "team" ? "AI-E Coordinator" : speaker.name,
    text: reply,
    at: new Date().toISOString(),
    kind: handoff ? "handoff" : "message",
    jobId: delegation?.jobId,
    botId: delegation?.botId,
  };

  const state = await updateStudioState(dataDir, (draft) => {
    if (input.botId === "team") {
      draft.teamChat.push({ ...userLine, kind: "message", at: userLine.at ?? new Date().toISOString() });
      if (handoff) draft.teamChat.push({ ...handoff, kind: "handoff", at: handoff.at ?? new Date().toISOString() });
      else draft.teamChat.push({ ...assistant, kind: "message", at: assistant.at ?? new Date().toISOString() });
    } else {
      const bucket = draft.threads[input.botId] ?? [];
      bucket.push(userLine, assistant);
      draft.threads[input.botId] = bucket;
      if (handoff) draft.teamChat.push({ ...handoff, kind: "handoff", at: handoff.at ?? new Date().toISOString() });
    }
    draft.threads.team = draft.teamChat.map((entry) => ({ ...entry }));
  });

  return turnFrom(state, await readBots(dataDir), reply, delegation);
}
