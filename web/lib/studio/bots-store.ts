import path from "node:path";

import {
  builtinStudioBots,
  createBotId,
  isBotModule,
  isBotStatus,
  type BotModule,
  type BotStatus,
  type StudioBot,
} from "./bot-model";
import { readJsonFile, withFileLock, writeJson } from "./json-file";

type BotFile = { version: 1; bots: StudioBot[] };

function fileFor(dataDir: string): string {
  return path.join(dataDir, "studio-bots.json");
}

function cloneBot(bot: StudioBot): StudioBot {
  return {
    ...bot,
    allowedWatchFolderIds: [...bot.allowedWatchFolderIds],
  };
}

function sanitizeIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()).slice(0, 40);
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

const BUILTIN_IDS = new Set(builtinStudioBots().map((bot) => bot.id));

export function normalizeBot(input: StudioBot): StudioBot {
  return {
    id: input.id,
    name: cleanText(input.name, 80),
    role: cleanText(input.role, 160),
    module: isBotModule(input.module) ? input.module : "custom",
    systemPrompt: cleanText(input.systemPrompt, 8000),
    model: cleanText(input.model, 120) || "auto",
    allowedWatchFolderIds: sanitizeIdList(input.allowedWatchFolderIds),
    enabled: input.enabled !== false,
    status: isBotStatus(input.status) ? input.status : "idle",
    builtIn: BUILTIN_IDS.has(input.id) ? true : input.builtIn === true,
  };
}

export async function readBots(dataDir: string): Promise<StudioBot[]> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const existing = await readJsonFile<BotFile>(fileFor(dataDir));
    if (!existing || !Array.isArray(existing.bots) || existing.bots.length === 0) {
      const seeded = builtinStudioBots().map(cloneBot);
      await writeJson(fileFor(dataDir), { version: 1, bots: seeded } satisfies BotFile);
      return seeded.map(cloneBot);
    }
    return existing.bots.map((bot) => normalizeBot(bot));
  });
}

export async function writeBots(dataDir: string, bots: StudioBot[]): Promise<StudioBot[]> {
  const next = bots.map((bot) => normalizeBot(bot));
  await writeJson(fileFor(dataDir), { version: 1, bots: next } satisfies BotFile);
  return next.map(cloneBot);
}

export type BotWrite = {
  name?: unknown;
  role?: unknown;
  module?: unknown;
  systemPrompt?: unknown;
  model?: unknown;
  allowedWatchFolderIds?: unknown;
  enabled?: unknown;
};

export function applyBotWrite(bot: StudioBot, patch: BotWrite): { bot: StudioBot } | { error: string } {
  const name = patch.name === undefined ? bot.name : cleanText(patch.name, 80);
  const role = patch.role === undefined ? bot.role : cleanText(patch.role, 160);
  if (!name) return { error: "Bot name is required." };
  if (!role) return { error: "Bot role is required." };
  let nextModule: BotModule = bot.module;
  if (patch.module !== undefined) {
    if (!isBotModule(patch.module)) return { error: "Unknown bot module." };
    nextModule = patch.module;
  }
  const systemPrompt = patch.systemPrompt === undefined ? bot.systemPrompt : cleanText(patch.systemPrompt, 8000);
  const model = patch.model === undefined ? bot.model : cleanText(patch.model, 120) || "auto";
  const allowedWatchFolderIds = patch.allowedWatchFolderIds === undefined ? bot.allowedWatchFolderIds : sanitizeIdList(patch.allowedWatchFolderIds);
  const enabled = patch.enabled === undefined ? bot.enabled : patch.enabled !== false;
  return {
    bot: {
      ...bot,
      name,
      role,
      module: nextModule,
      systemPrompt,
      model,
      allowedWatchFolderIds,
      enabled,
    },
  };
}

export async function createBot(dataDir: string, patch: BotWrite): Promise<{ bot: StudioBot; bots: StudioBot[] } | { error: string }> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const current = await readBotsUnlocked(dataDir);
    const draft: StudioBot = {
      id: createBotId(cleanText(patch.name, 80) || "bot", current.map((bot) => bot.id)),
      name: "",
      role: "",
      module: "custom",
      systemPrompt: "You are a custom studio bot. Stay on this machine, and never modify source files unless a worker result says a preview was written.",
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "idle",
      builtIn: false,
    };
    const applied = applyBotWrite(draft, patch);
    if ("error" in applied) return applied;
    const bots = [...current, applied.bot];
    await writeJson(fileFor(dataDir), { version: 1, bots } satisfies BotFile);
    return { bot: cloneBot(applied.bot), bots: bots.map(cloneBot) };
  });
}

export async function updateBot(
  dataDir: string,
  id: string,
  patch: BotWrite,
): Promise<{ bot: StudioBot; bots: StudioBot[] } | { error: string; status: number }> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const current = await readBotsUnlocked(dataDir);
    const index = current.findIndex((bot) => bot.id === id);
    if (index < 0) return { error: "Bot not found.", status: 404 };
    const applied = applyBotWrite(current[index], patch);
    if ("error" in applied) return { error: applied.error, status: 400 };
    const bots = current.slice();
    bots[index] = applied.bot;
    await writeJson(fileFor(dataDir), { version: 1, bots } satisfies BotFile);
    return { bot: cloneBot(applied.bot), bots: bots.map(cloneBot) };
  });
}

export async function deleteBot(dataDir: string, id: string): Promise<{ bots: StudioBot[] } | { error: string; status: number }> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const current = await readBotsUnlocked(dataDir);
    const target = current.find((bot) => bot.id === id);
    if (!target) return { error: "Bot not found.", status: 404 };
    if (target.builtIn) return { error: "Built-in bots can be edited but not deleted.", status: 409 };
    const bots = current.filter((bot) => bot.id !== id);
    await writeJson(fileFor(dataDir), { version: 1, bots } satisfies BotFile);
    return { bots: bots.map(cloneBot) };
  });
}

export async function setBotStatus(dataDir: string, id: string, status: BotStatus): Promise<StudioBot[]> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const current = await readBotsUnlocked(dataDir);
    const bots = current.map((bot) => (bot.id === id ? { ...bot, status } : bot));
    await writeJson(fileFor(dataDir), { version: 1, bots } satisfies BotFile);
    return bots.map(cloneBot);
  });
}

export async function setManyBotStatuses(dataDir: string, updates: Record<string, BotStatus>): Promise<StudioBot[]> {
  return withFileLock(`bots:${dataDir}`, async () => {
    const current = await readBotsUnlocked(dataDir);
    const bots = current.map((bot) => (updates[bot.id] ? { ...bot, status: updates[bot.id] } : bot));
    await writeJson(fileFor(dataDir), { version: 1, bots } satisfies BotFile);
    return bots.map(cloneBot);
  });
}

async function readBotsUnlocked(dataDir: string): Promise<StudioBot[]> {
  const existing = await readJsonFile<BotFile>(fileFor(dataDir));
  if (!existing || !Array.isArray(existing.bots) || existing.bots.length === 0) {
    const seeded = builtinStudioBots().map(cloneBot);
    await writeJson(fileFor(dataDir), { version: 1, bots: seeded } satisfies BotFile);
    return seeded;
  }
  return existing.bots.map((bot) => normalizeBot(bot));
}
