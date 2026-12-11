import path from "node:path";

import { INITIAL_THREADS } from "./catalog";
import {
  defaultStudioSettings,
  type ProductionJob,
  type StudioSettings,
  type TeamChatEntry,
  type WatchFolder,
} from "./bot-model";
import type { Capture, ChatLine } from "./types";
import { isBotModule } from "./bot-model";
import { readJsonFile, withFileLock, writeJson } from "./json-file";

export type ProcessedFile = {
  fingerprint: string;
  path: string;
  jobId: string;
};

export type PersistedStudio = {
  version: 1;
  threads: Record<string, ChatLine[]>;
  teamChat: TeamChatEntry[];
  jobs: ProductionJob[];
  watchItems: Capture[];
  processed: ProcessedFile[];
  settings: StudioSettings;
};

function fileFor(dataDir: string): string {
  return path.join(dataDir, "studio-production.json");
}

function seedThreads(): Record<string, ChatLine[]> {
  const threads: Record<string, ChatLine[]> = {};
  for (const [id, lines] of Object.entries(INITIAL_THREADS)) {
    if (id === "team") continue;
    threads[id] = lines.map((line) => ({ ...line }));
  }
  return threads;
}

function seedTeam(): TeamChatEntry[] {
  return (INITIAL_THREADS.team ?? []).map((line) => ({
    ...line,
    at: "seed",
    kind: line.role === "system" ? "system" : "message",
  }));
}

export function freshStudioState(): PersistedStudio {
  const teamChat = seedTeam();
  return {
    version: 1,
    threads: { ...seedThreads(), team: teamChat.map((entry) => ({ ...entry })) },
    teamChat,
    jobs: [],
    watchItems: [],
    processed: [],
    settings: defaultStudioSettings(),
  };
}

function asWatchFolder(value: unknown): WatchFolder | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const id = typeof source.id === "string" ? source.id.trim() : "";
  const folderPath = typeof source.path === "string" ? source.path.trim() : "";
  if (!id || !folderPath || !isBotModule(source.module)) return null;
  return {
    id,
    label: typeof source.label === "string" && source.label.trim() ? source.label.trim().slice(0, 80) : id,
    path: folderPath.slice(0, 500),
    module: source.module,
    enabled: source.enabled !== false,
  };
}

function mergeSettings(value: unknown): StudioSettings {
  const defaults = defaultStudioSettings();
  if (!value || typeof value !== "object") return defaults;
  const source = value as Partial<StudioSettings>;
  const folders = Array.isArray(source.watchFolders) ? source.watchFolders.map(asWatchFolder).filter((folder): folder is WatchFolder => folder !== null) : [];
  return {
    constantProduction: source.constantProduction === true,
    performanceMode: source.performanceMode === "game" ? "game" : "ai",
    ollamaModel: typeof source.ollamaModel === "string" && source.ollamaModel.trim() ? source.ollamaModel.trim().slice(0, 120) : defaults.ollamaModel,
    ollamaBaseUrl: typeof source.ollamaBaseUrl === "string" ? source.ollamaBaseUrl.trim().slice(0, 300) : "",
    gpuGuardUrl: typeof source.gpuGuardUrl === "string" ? source.gpuGuardUrl.trim().slice(0, 300) : "",
    ffmpegPath: typeof source.ffmpegPath === "string" ? source.ffmpegPath.trim().slice(0, 500) : "",
    ffprobePath: typeof source.ffprobePath === "string" ? source.ffprobePath.trim().slice(0, 500) : "",
    blenderPath: typeof source.blenderPath === "string" ? source.blenderPath.trim().slice(0, 500) : "",
    watchFolders: folders.length > 0 ? folders : defaults.watchFolders,
  };
}

function normalizeState(raw: Partial<PersistedStudio> | null): PersistedStudio {
  const fresh = freshStudioState();
  if (!raw) return fresh;
  const threads = raw.threads && typeof raw.threads === "object" ? { ...fresh.threads, ...raw.threads } : fresh.threads;
  const teamChat = Array.isArray(raw.teamChat) && raw.teamChat.length > 0 ? raw.teamChat : fresh.teamChat;
  threads.team = teamChat.map((entry) => ({ ...entry }));
  return {
    version: 1,
    threads,
    teamChat,
    jobs: Array.isArray(raw.jobs) ? raw.jobs : [],
    watchItems: Array.isArray(raw.watchItems) ? raw.watchItems : [],
    processed: Array.isArray(raw.processed) ? raw.processed : [],
    settings: mergeSettings(raw.settings),
  };
}

export async function readStudioState(dataDir: string): Promise<PersistedStudio> {
  return withFileLock(`state:${dataDir}`, async () => {
    const existing = await readJsonFile<PersistedStudio>(fileFor(dataDir));
    const state = normalizeState(existing);
    if (!existing) await writeJson(fileFor(dataDir), state);
    return state;
  });
}

export async function updateStudioState(dataDir: string, mutate: (state: PersistedStudio) => void): Promise<PersistedStudio> {
  return withFileLock(`state:${dataDir}`, async () => {
    const existing = await readJsonFile<PersistedStudio>(fileFor(dataDir));
    const state = normalizeState(existing);
    mutate(state);
    state.threads.team = state.teamChat.map((entry) => ({ ...entry }));
    await writeJson(fileFor(dataDir), state);
    return state;
  });
}

export function nextJobCode(jobs: { code: string }[], now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  let highest = 1000;
  for (const job of jobs) {
    const match = job.code.match(/_(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `WL-${day}_${String(highest + 1).padStart(4, "0")}`;
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
