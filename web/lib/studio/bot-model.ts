import type { Capture, ChatLine, Job, JobStatus } from "./types";

export type BotModule = "coordinator" | "video" | "music" | "image" | "3d" | "research" | "custom";

export type BotStatus = "idle" | "working" | "waiting" | "paused" | "error";

export type StudioBot = {
  id: string;
  name: string;
  role: string;
  module: BotModule;
  systemPrompt: string;
  model: string;
  allowedWatchFolderIds: string[];
  enabled: boolean;
  status: BotStatus;
  builtIn: boolean;
};

export type WatchFolder = {
  id: string;
  label: string;
  path: string;
  module: BotModule;
  enabled: boolean;
};

export type StudioSettings = {
  constantProduction: boolean;
  performanceMode: "ai" | "game";
  ollamaModel: string;
  ollamaBaseUrl: string;
  gpuGuardUrl: string;
  ffmpegPath: string;
  ffprobePath: string;
  blenderPath: string;
  watchFolders: WatchFolder[];
};

export type ProductionJobStatus = "queued" | "rendering" | "completed" | "failed";

export type ProductionJob = {
  id: string;
  code: string;
  botId: string;
  module: BotModule;
  kindLabel: string;
  title: string;
  status: ProductionJobStatus;
  progress: number;
  inputPath?: string;
  watchFolderId?: string;
  fingerprint?: string;
  outputPaths: string[];
  logs: string[];
  summary: string;
  simulated: boolean;
  resolution?: string;
  aspect?: string;
  durationSec?: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  elapsedMs?: number;
  error?: string;
};

export type TeamChatEntry = ChatLine & {
  at: string;
  kind: "message" | "handoff" | "system";
  jobId?: string;
  botId?: string;
};

export const BOT_MODULES: readonly BotModule[] = [
  "coordinator",
  "video",
  "music",
  "image",
  "3d",
  "research",
  "custom",
];

export const BOT_STATUSES: readonly BotStatus[] = ["idle", "working", "waiting", "paused", "error"];

const PROMPTS: Record<string, string> = {
  coordinator:
    "You are AI-E Coordinator. Route local studio work to the specialist bot that owns it. Stay bounded: do not claim files were changed unless a worker result says so. Prefer a short handoff over doing the specialist's pass yourself.",
  video:
    "You are Video Bot. You inspect and preview local video on this machine with the user's own ffmpeg. Never modify or delete the source file. Describe the pass in plain language.",
  music:
    "You are Music Bot. You inspect local audio cues on this machine. Never upload stems and never overwrite the source file.",
  image:
    "You are Image Bot. You inspect local stills and write preview copies beside the studio data directory. Never modify or delete the original image.",
  babylon:
    "You are the 3D / BABYLON Bot. You inspect local scenes with the user's own Blender CLI when it is installed. Do not edit, export, or overwrite scene files.",
  github:
    "You are GitHub Scout. Give bounded read-only notes. Do not push, merge, or write repository files.",
};

export function builtinStudioBots(): StudioBot[] {
  return [
    {
      id: "coordinator",
      name: "AI-E Coordinator",
      role: "Routes work across the local bot team",
      module: "coordinator",
      systemPrompt: PROMPTS.coordinator,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "waiting",
      builtIn: true,
    },
    {
      id: "video",
      name: "Video Bot",
      role: "Local video preview, probe, and thumbnail passes",
      module: "video",
      systemPrompt: PROMPTS.video,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "working",
      builtIn: true,
    },
    {
      id: "music",
      name: "Music Bot",
      role: "Local audio inspection and cue notes",
      module: "music",
      systemPrompt: PROMPTS.music,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "idle",
      builtIn: true,
    },
    {
      id: "image",
      name: "Image Bot",
      role: "Local still inspection and preview copies",
      module: "image",
      systemPrompt: PROMPTS.image,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "idle",
      builtIn: true,
    },
    {
      id: "babylon",
      name: "3D / BABYLON Bot",
      role: "Local 3D inspection when Blender is installed",
      module: "3d",
      systemPrompt: PROMPTS.babylon,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "waiting",
      builtIn: true,
    },
    {
      id: "github",
      name: "GitHub Scout",
      role: "Bounded read-only research notes",
      module: "research",
      systemPrompt: PROMPTS.github,
      model: "auto",
      allowedWatchFolderIds: [],
      enabled: true,
      status: "idle",
      builtIn: true,
    },
  ];
}

export function defaultWatchFolders(): WatchFolder[] {
  return [
    { id: "wf-video", label: "Video inbox", path: "inbox/video", module: "video", enabled: true },
    { id: "wf-image", label: "Image inbox", path: "inbox/image", module: "image", enabled: true },
    { id: "wf-music", label: "Music inbox", path: "inbox/music", module: "music", enabled: true },
    { id: "wf-3d", label: "3D inbox", path: "inbox/3d", module: "3d", enabled: true },
  ];
}

export function defaultStudioSettings(): StudioSettings {
  return {
    constantProduction: false,
    performanceMode: "ai",
    ollamaModel: "auto",
    ollamaBaseUrl: "",
    gpuGuardUrl: "",
    ffmpegPath: "",
    ffprobePath: "",
    blenderPath: "",
    watchFolders: defaultWatchFolders(),
  };
}

export function isBotModule(value: unknown): value is BotModule {
  return typeof value === "string" && (BOT_MODULES as readonly string[]).includes(value);
}

export function isBotStatus(value: unknown): value is BotStatus {
  return typeof value === "string" && (BOT_STATUSES as readonly string[]).includes(value);
}

export function botPresence(bot: Pick<StudioBot, "id" | "status">): {
  presence: "active" | "working" | "idle" | "error";
  label: string;
} {
  switch (bot.status) {
    case "working":
      return { presence: "working", label: bot.id === "video" ? "Alive" : "Working" };
    case "waiting":
      return { presence: "active", label: "Active" };
    case "paused":
      return { presence: "idle", label: "Paused" };
    case "error":
      return { presence: "error", label: "Error" };
    default:
      return { presence: "idle", label: "Idle" };
  }
}

export function isPinnedBot(id: string): boolean {
  return id === "coordinator" || id === "video";
}

export function displayAuthor(botId: string, roster: Pick<StudioBot, "id" | "name">[]): string {
  if (botId === "team") return "Team";
  return roster.find((bot) => bot.id === botId)?.name ?? "AI-E";
}

export function createBotId(name: string, existing: string[]): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "bot";
  const taken = new Set(existing);
  let id = `bot-${slug}`;
  let n = 2;
  while (taken.has(id)) {
    id = `bot-${slug}-${n}`;
    n += 1;
  }
  return id;
}

export function kindLabelForModule(module: BotModule): string {
  switch (module) {
    case "video":
      return "Video pass";
    case "music":
      return "Music pass";
    case "image":
      return "Image pass";
    case "3d":
      return "3D inspection";
    case "research":
      return "Research note";
    case "coordinator":
      return "Coordinator note";
    default:
      return "Custom pass";
  }
}

export function captureKindForModule(module: BotModule): Capture["kind"] {
  switch (module) {
    case "video":
      return "video";
    case "music":
      return "audio";
    case "3d":
      return "3d";
    default:
      return "image";
  }
}

export function toDisplayJob(job: ProductionJob): Job {
  const status: JobStatus =
    job.status === "rendering" ? "rendering" : job.status === "completed" ? "completed" : job.status === "failed" ? "failed" : "queued";
  return {
    id: job.id,
    code: job.code,
    kindLabel: job.kindLabel,
    status,
    progress: job.progress,
    startMin: 52,
    durationMin: Math.max(1, Math.round((job.elapsedMs ?? 0) / 60000) || 8),
    lane: 0,
    frame: "50% 50%",
    note: job.error || job.summary || job.logs.at(-1),
  };
}

export function pillForProduction(input: {
  performanceMode: "ai" | "game";
  constantProduction: boolean;
  activeTitle?: string;
}): string {
  if (input.performanceMode === "game") return "GAME MODE • PAUSED";
  if (input.activeTitle) return `Constant Production · ${input.activeTitle}`;
  if (input.constantProduction) return "Constant Production · Auto-Run";
  return "Rendering episode captions...";
}
