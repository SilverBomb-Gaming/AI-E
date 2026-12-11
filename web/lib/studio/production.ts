import fs from "node:fs/promises";
import path from "node:path";

import { captureKindForModule, kindLabelForModule, pillForProduction, toDisplayJob, type BotModule, type BotStatus, type ProductionJob, type StudioBot, type StudioSettings, type WatchFolder } from "./bot-model";
import { pickSpecialist } from "./delegation";
import { readBots, setBotStatus, setManyBotStatuses } from "./bots-store";
import { isStudioDemo } from "./data-dir";
import { isInsideDir, resolveWatchFolder } from "./paths";
import { createId, nextJobCode, readStudioState, updateStudioState, type PersistedStudio } from "./studio-state";
import type { Capture } from "./types";
import { workerFor, type StudioWorkerAdapter, type WorkerResult } from "./workers";

const EXTENSIONS: Record<string, string[]> = {
  video: [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"],
  image: [".png", ".jpg", ".jpeg", ".webp", ".gif"],
  music: [".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aiff"],
  "3d": [".blend", ".glb", ".gltf", ".obj", ".fbx"],
};

const chains = new Map<string, Promise<unknown>>();

export type ProductionSnapshot = {
  ok: true;
  demo: boolean;
  settings: StudioSettings;
  jobs: ProductionJob[];
  displayJobs: ReturnType<typeof toDisplayJob>[];
  watchItems: Capture[];
  queued: number;
  activeJobId: string | null;
  phase: "idle" | "running" | "paused" | "waiting-gpu";
  pill: string;
  gpuLabel?: string;
};

function serial<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(dataDir) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  chains.set(
    dataDir,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

export async function ensureStudioLayout(dataDir: string, folders: WatchFolder[]): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true });
  for (const folder of folders) {
    const resolved = resolveWatchFolder(dataDir, folder.path);
    if (isInsideDir(dataDir, resolved)) await fs.mkdir(resolved, { recursive: true });
  }
  for (const moduleName of ["video", "image", "music", "3d", "research", "custom"]) {
    await fs.mkdir(path.join(dataDir, "outputs", moduleName), { recursive: true });
  }
}

export async function productionSnapshot(dataDir: string, extra: Partial<ProductionSnapshot> = {}): Promise<ProductionSnapshot> {
  const state = await readStudioState(dataDir);
  const active = state.jobs.find((job) => job.status === "rendering");
  const phase = extra.phase ?? (state.settings.performanceMode === "game" ? "paused" : active ? "running" : "idle");
  return {
    ok: true,
    demo: isStudioDemo(),
    settings: state.settings,
    jobs: state.jobs,
    displayJobs: state.jobs.map(toDisplayJob),
    watchItems: state.watchItems,
    queued: state.jobs.filter((job) => job.status === "queued").length,
    activeJobId: active?.id ?? null,
    phase,
    pill:
      extra.pill ??
      pillForProduction({
        performanceMode: state.settings.performanceMode,
        constantProduction: state.settings.constantProduction,
        activeTitle: active?.title,
      }),
    gpuLabel: extra.gpuLabel,
  };
}

export async function updateSettings(dataDir: string, patch: Partial<StudioSettings>): Promise<PersistedStudio> {
  const state = await updateStudioState(dataDir, (draft) => {
    draft.settings = {
      ...draft.settings,
      ...patch,
      watchFolders: patch.watchFolders ?? draft.settings.watchFolders,
      performanceMode: patch.performanceMode === "game" ? "game" : patch.performanceMode === "ai" ? "ai" : draft.settings.performanceMode,
      constantProduction: patch.constantProduction === undefined ? draft.settings.constantProduction : patch.constantProduction === true,
    };
  });
  await syncPausedBots(dataDir, state);
  return state;
}

async function syncPausedBots(dataDir: string, state: PersistedStudio): Promise<void> {
  const bots = await readBots(dataDir);
  const updates: Record<string, BotStatus> = {};
  const queuedBots = new Set(state.jobs.filter((job) => job.status === "queued" || job.status === "rendering").map((job) => job.botId));
  if (state.settings.performanceMode === "game") {
    for (const bot of bots) {
      if (bot.status === "waiting" && queuedBots.has(bot.id)) updates[bot.id] = "paused";
    }
  } else {
    for (const bot of bots) {
      if (bot.status === "paused" && queuedBots.has(bot.id)) updates[bot.id] = "waiting";
    }
  }
  if (Object.keys(updates).length > 0) await setManyBotStatuses(dataDir, updates);
}

export async function enqueueJob(
  dataDir: string,
  input: {
    module: BotModule;
    title: string;
    bot?: StudioBot | null;
    inputPath?: string;
    watchFolderId?: string;
    fingerprint?: string;
  },
): Promise<{ job: ProductionJob; bot: StudioBot | null; state: PersistedStudio }> {
  const bots = await readBots(dataDir);
  const bot = input.bot !== undefined ? input.bot : pickSpecialist(bots, input.module);
  let created: ProductionJob | null = null;
  const state = await updateStudioState(dataDir, (draft) => {
    created = {
      id: createId("prod"),
      code: nextJobCode(draft.jobs),
      botId: bot?.id ?? "coordinator",
      module: input.module,
      kindLabel: kindLabelForModule(input.module),
      title: input.title,
      status: "queued",
      progress: 0,
      inputPath: input.inputPath,
      watchFolderId: input.watchFolderId,
      fingerprint: input.fingerprint,
      outputPaths: [],
      logs: ["Queued"],
      summary: "",
      simulated: false,
      createdAt: new Date().toISOString(),
    };
    draft.jobs.push(created);
  });
  if (bot) {
    const nextStatus: BotStatus = state.settings.performanceMode === "game" ? "paused" : "waiting";
    await setBotStatus(dataDir, bot.id, nextStatus);
  }
  return { job: created as unknown as ProductionJob, bot, state };
}

export async function enqueueTestJob(dataDir: string, module: BotModule): Promise<{ job: ProductionJob; bot: StudioBot | null }> {
  await ensureStudioLayout(dataDir, (await readStudioState(dataDir)).settings.watchFolders);
  const result = await enqueueJob(dataDir, { module, title: `${kindLabelForModule(module)} test` });
  return { job: result.job, bot: result.bot };
}

export async function scanWatchFolders(dataDir: string): Promise<ProductionJob[]> {
  const state = await readStudioState(dataDir);
  await ensureStudioLayout(dataDir, state.settings.watchFolders);
  const bots = await readBots(dataDir);
  const enqueued: ProductionJob[] = [];
  for (const folder of state.settings.watchFolders) {
    if (!folder.enabled) continue;
    const extensions = EXTENSIONS[folder.module];
    if (!extensions) continue;
    const eligible = bots.filter((bot) => bot.allowedWatchFolderIds.length === 0 || bot.allowedWatchFolderIds.includes(folder.id));
    const specialist = pickSpecialist(eligible, folder.module);
    if (!specialist) continue;
    const root = resolveWatchFolder(dataDir, folder.path);
    let names: string[] = [];
    try {
      names = await fs.readdir(root);
    } catch {
      continue;
    }
    let rootReal = root;
    try {
      rootReal = await fs.realpath(root);
    } catch {
      continue;
    }
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const ext = path.extname(name).toLowerCase();
      if (!extensions.includes(ext)) continue;
      const full = path.join(root, name);
      let real = full;
      try {
        const stat = await fs.lstat(full);
        if (!stat.isFile()) continue;
        real = await fs.realpath(full);
        if (!isInsideDir(rootReal, real)) continue;
        const fileStat = await fs.stat(real);
        if (fileStat.size > 2_000_000_000) continue;
        const fingerprint = `${real}|${Math.round(fileStat.mtimeMs)}|${fileStat.size}`;
        const known = state.jobs.some((job) => job.fingerprint === fingerprint) || state.processed.some((entry) => entry.fingerprint === fingerprint) || enqueued.some((job) => job.fingerprint === fingerprint);
        if (known) continue;
        const result = await enqueueJob(dataDir, {
          module: folder.module,
          title: `${kindLabelForModule(folder.module)} · ${name}`,
          bot: specialist,
          inputPath: real,
          watchFolderId: folder.id,
          fingerprint,
        });
        enqueued.push(result.job);
        state.jobs.push(result.job);
      } catch {
        continue;
      }
    }
  }
  return enqueued;
}

async function readGpuGuard(url: string): Promise<"ready" | "busy" | "unknown"> {
  const trimmed = url.trim();
  if (!trimmed) return "ready";
  try {
    const response = await fetch(trimmed, { signal: AbortSignal.timeout(2000) });
    const text = await response.text();
    if (/"busy"\s*:\s*true/i.test(text) || /"status"\s*:\s*"busy"/i.test(text)) return "busy";
    return "ready";
  } catch {
    return "unknown";
  }
}

function watchCapture(job: ProductionJob, result: WorkerResult): Capture {
  const kind = captureKindForModule(job.module);
  return {
    id: `out-${job.id}`,
    code: job.code,
    title: job.title,
    kind,
    badge: result.simulated ? "DRY RUN" : "LOCAL OUTPUT",
    resolution: result.resolution ?? "Local",
    aspect: result.aspect ?? "—",
    fps: "—",
    playheadSec: 0,
    durationSec: Math.max(1, Math.round(result.durationSec ?? 1)),
    status: "pending",
    frame: "50% 50%",
    visual: kind === "audio" ? "waveform" : "still",
    note: result.summary,
  };
}

export async function pumpProduction(
  dataDir: string,
  options: {
    limit?: number;
    adapters?: StudioWorkerAdapter[];
    force?: boolean;
    guard?: (url: string) => Promise<"ready" | "busy" | "unknown">;
  } = {},
): Promise<ProductionSnapshot> {
  return serial(dataDir, async () => {
    const limit = options.limit ?? 1;
    let ran = 0;
    let phase: ProductionSnapshot["phase"] = "idle";
    while (ran < limit) {
      const state = await readStudioState(dataDir);
      if (state.settings.performanceMode === "game") {
        await syncPausedBots(dataDir, state);
        phase = "paused";
        break;
      }
      if (!state.settings.constantProduction && !options.force) break;
      const next = state.jobs.find((job) => job.status === "queued");
      if (!next) break;
      const guard = await (options.guard ?? readGpuGuard)(state.settings.gpuGuardUrl);
      if (guard === "busy") {
        phase = "waiting-gpu";
        await updateStudioState(dataDir, (draft) => {
          const job = draft.jobs.find((entry) => entry.id === next.id);
          if (job && !job.logs.includes("GPU guard is busy; waiting")) job.logs.push("GPU guard is busy; waiting");
        });
        break;
      }
      await runOne(dataDir, next.id, state.settings, options.adapters);
      ran += 1;
      phase = "idle";
    }
    const snapshot = await productionSnapshot(dataDir);
    snapshot.phase = phase === "waiting-gpu" || phase === "paused" ? phase : snapshot.phase;
    if (phase === "paused") snapshot.pill = "GAME MODE • PAUSED";
    if (phase === "waiting-gpu") snapshot.pill = "Constant Production · GPU busy";
    return snapshot;
  });
}

async function runOne(dataDir: string, jobId: string, settings: StudioSettings, adapters?: StudioWorkerAdapter[]): Promise<void> {
  const state = await readStudioState(dataDir);
  const job = state.jobs.find((entry) => entry.id === jobId);
  if (!job || job.status !== "queued") return;
  const started = new Date();
  await updateStudioState(dataDir, (draft) => {
    const current = draft.jobs.find((entry) => entry.id === jobId);
    if (!current || current.status !== "queued") return;
    current.status = "rendering";
    current.progress = 15;
    current.startedAt = started.toISOString();
    current.logs.push("Started");
  });
  await setBotStatus(dataDir, job.botId, "working");

  const folder = settings.watchFolders.find((entry) => entry.id === job.watchFolderId);
  const adapter = workerFor(job.module, adapters);
  const logs: string[] = [];
  let result: WorkerResult;
  try {
    result = await adapter.execute(
      {
        id: job.id,
        botId: job.botId,
        module: job.module,
        title: job.title,
        inputPath: job.inputPath,
        watchFolderPath: folder ? resolveWatchFolder(dataDir, folder.path) : undefined,
      },
      {
        dataDir,
        demo: isStudioDemo(),
        ffmpegPath: settings.ffmpegPath,
        ffprobePath: settings.ffprobePath,
        blenderPath: settings.blenderPath,
        log: (line) => logs.push(line),
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Worker failed";
    await finishJob(dataDir, jobId, job.botId, {
      ok: false,
      summary: message,
      logs: [...logs, message],
      outputs: [],
      simulated: false,
    });
    return;
  }
  await finishJob(dataDir, jobId, job.botId, { ...result, logs: [...result.logs, ...logs] });
}

async function finishJob(dataDir: string, jobId: string, botId: string, result: WorkerResult): Promise<void> {
  const finished = new Date();
  await updateStudioState(dataDir, (draft) => {
    const job = draft.jobs.find((entry) => entry.id === jobId);
    if (!job) return;
    const startedMs = job.startedAt ? Date.parse(job.startedAt) : finished.getTime();
    job.status = result.ok ? "completed" : "failed";
    job.progress = result.ok ? 100 : job.progress;
    job.finishedAt = finished.toISOString();
    job.elapsedMs = Math.max(0, finished.getTime() - startedMs);
    job.summary = result.summary;
    job.simulated = result.simulated;
    job.outputPaths = result.outputs.map((output) => output.path);
    job.logs = [...job.logs, ...result.logs].slice(-200);
    job.resolution = result.resolution;
    job.aspect = result.aspect;
    job.durationSec = result.durationSec;
    job.error = result.ok ? undefined : result.summary;
    if (result.ok) {
      if (job.fingerprint && !draft.processed.some((entry) => entry.fingerprint === job.fingerprint)) {
        draft.processed.push({ fingerprint: job.fingerprint, path: job.inputPath ?? "", jobId: job.id });
      }
      const capture = watchCapture(job, result);
      if (!draft.watchItems.some((item) => item.id === capture.id)) draft.watchItems.push(capture);
    }
  });
  const latest = await readStudioState(dataDir);
  const more = latest.jobs.some((job) => job.botId === botId && (job.status === "queued" || job.status === "rendering"));
  const status: BotStatus = result.ok ? (more ? "waiting" : "idle") : "error";
  const paused = latest.settings.performanceMode === "game" && status === "waiting" ? "paused" : status;
  await setBotStatus(dataDir, botId, paused);
}

export async function runConstantProduction(dataDir: string, options: { limit?: number; adapters?: StudioWorkerAdapter[] } = {}): Promise<ProductionSnapshot> {
  const state = await readStudioState(dataDir);
  if (state.settings.performanceMode === "game") return productionSnapshot(dataDir, { phase: "paused", pill: "GAME MODE • PAUSED" });
  if (!state.settings.constantProduction) return productionSnapshot(dataDir);
  await scanWatchFolders(dataDir);
  return pumpProduction(dataDir, options);
}
