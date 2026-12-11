import { randomBytes } from "node:crypto";

import { INITIAL_JOBS, INITIAL_TIMELINE } from "../catalog";
import { applyPerformanceModeToQueue } from "../jobs";
import type { Job, PerformanceMode, TimelineBar } from "../types";
import { readJsonFile, withStudioLock, writeJsonFile } from "./io";
import { stateFilePath } from "./paths";
import type { ReviewDecision } from "./watch";

export type StudioPersistedState = {
  version: 1;
  performanceMode: PerformanceMode;
  decisions: Record<string, ReviewDecision>;
  queueInitialized: boolean;
  jobs: Job[];
  timeline: TimelineBar[];
};

const MAX_JOBS = 300;
const MAX_DECISIONS = 500;

export function emptyStudioState(): StudioPersistedState {
  return {
    version: 1,
    performanceMode: "ai",
    decisions: {},
    queueInitialized: false,
    jobs: [],
    timeline: [],
  };
}

function cloneDemoQueue(mode: PerformanceMode): { jobs: Job[]; timeline: TimelineBar[] } {
  const createdAt = "1970-01-01T00:00:00.000Z";
  const jobs = applyPerformanceModeToQueue(
    INITIAL_JOBS.map((job) => ({ ...job, createdAt })),
    mode,
  );
  const timeline = applyPerformanceModeToQueue(
    INITIAL_TIMELINE.map((bar) => ({ ...bar })),
    mode,
  );
  return { jobs, timeline };
}

function normalizeState(value: unknown): StudioPersistedState {
  const empty = emptyStudioState();
  if (!value || typeof value !== "object") return empty;
  const source = value as Partial<StudioPersistedState>;
  const performanceMode = source.performanceMode === "game" ? "game" : "ai";
  const decisions: Record<string, ReviewDecision> = {};
  if (source.decisions && typeof source.decisions === "object") {
    for (const [id, decision] of Object.entries(source.decisions)) {
      if (!decision || typeof decision !== "object") continue;
      const status = decision.status;
      if (status !== "pending" && status !== "approved" && status !== "revise") continue;
      if (!/^[A-Za-z0-9_-]{1,256}$/.test(id)) continue;
      decisions[id] = {
        status,
        note: typeof decision.note === "string" ? decision.note.slice(0, 2000) : undefined,
        updatedAt: typeof decision.updatedAt === "string" ? decision.updatedAt : new Date(0).toISOString(),
      };
    }
  }
  return {
    version: 1,
    performanceMode,
    decisions,
    queueInitialized: source.queueInitialized === true,
    jobs: Array.isArray(source.jobs) ? source.jobs.slice(0, MAX_JOBS) : [],
    timeline: Array.isArray(source.timeline) ? source.timeline.slice(0, MAX_JOBS) : [],
  };
}

function seedQueue(state: StudioPersistedState): void {
  if (state.queueInitialized) return;
  const seeded = cloneDemoQueue(state.performanceMode);
  state.queueInitialized = true;
  state.jobs = seeded.jobs;
  state.timeline = seeded.timeline;
}

function trimDecisions(state: StudioPersistedState): void {
  const entries = Object.entries(state.decisions);
  if (entries.length <= MAX_DECISIONS) return;
  entries.sort((left, right) => left[1].updatedAt.localeCompare(right[1].updatedAt));
  state.decisions = Object.fromEntries(entries.slice(entries.length - MAX_DECISIONS));
}

export function presentQueue(state: StudioPersistedState): { jobs: Job[]; timeline: TimelineBar[] } {
  if (!state.queueInitialized) return cloneDemoQueue(state.performanceMode);
  return {
    jobs: state.jobs.map((job) => ({ ...job })),
    timeline: state.timeline.map((bar) => ({ ...bar })),
  };
}

export async function readStudioState(): Promise<StudioPersistedState> {
  return withStudioLock(async () => normalizeState(await readJsonFile<unknown>(stateFilePath())));
}

async function persist(state: StudioPersistedState): Promise<StudioPersistedState> {
  trimDecisions(state);
  await writeJsonFile(stateFilePath(), state);
  return state;
}

export async function mutateStudioState(change: (state: StudioPersistedState) => void): Promise<StudioPersistedState> {
  return withStudioLock(async () => {
    const state = normalizeState(await readJsonFile<unknown>(stateFilePath()));
    change(state);
    return persist(state);
  });
}

export async function setStoredPerformanceMode(mode: PerformanceMode): Promise<StudioPersistedState> {
  return mutateStudioState((state) => {
    state.performanceMode = mode;
    const initialized = state.queueInitialized;
    seedQueue(state);
    if (initialized) {
      state.jobs = applyPerformanceModeToQueue(state.jobs, mode);
      state.timeline = applyPerformanceModeToQueue(state.timeline, mode);
    }
  });
}

export function cleanJobText(value: string, max: number): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  if (/[\r\n\0]/.test(trimmed) || trimmed.includes("/") || trimmed.includes("\\")) return null;
  return trimmed;
}

export function cleanJobNote(value: string, max: number): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  if (trimmed.includes("\0")) return null;
  return trimmed;
}

export async function addStoredJob(input: {
  kindLabel: string;
  code?: string;
  note?: string;
  captureId?: string;
}): Promise<{ ok: true; state: StudioPersistedState } | { ok: false; error: string }> {
  const kindLabel = cleanJobText(input.kindLabel, 80);
  if (!kindLabel) return { ok: false, error: "Job kind is required." };
  let note: string | undefined;
  if (input.note?.trim()) {
    const cleaned = cleanJobNote(input.note, 2000);
    if (!cleaned) return { ok: false, error: "Job note is not valid." };
    note = cleaned;
  }
  let code: string | undefined;
  if (input.code?.trim()) {
    const cleaned = cleanJobText(input.code, 180);
    if (!cleaned) return { ok: false, error: "Job code is not valid." };
    code = cleaned;
  }
  const captureId = input.captureId?.trim() || undefined;
  if (captureId && !/^[A-Za-z0-9_-]{1,256}$/.test(captureId)) {
    return { ok: false, error: "Capture id is not valid." };
  }

  const state = await mutateStudioState((draft) => {
    seedQueue(draft);
    if (draft.jobs.length >= MAX_JOBS) return;
    const resolvedCode = code || `LOCAL-${String(draft.jobs.length + 1).padStart(4, "0")}`;
    const duplicate = draft.jobs.some(
      (job) => job.code === resolvedCode && job.note === note && job.captureId === captureId && job.kindLabel === kindLabel,
    );
    if (duplicate) return;
    const paused = draft.performanceMode === "game";
    const ordinal = draft.jobs.length + 1;
    const id = `job-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
    const start = 52 + (ordinal % 4) * 6;
    const lane = ordinal % 4;
    const job: Job = {
      id,
      code: resolvedCode,
      kindLabel,
      status: paused ? "paused" : "queued",
      progress: 0,
      startMin: start,
      durationMin: 12,
      lane,
      frame: "50% 50%",
      note,
      captureId,
      createdAt: new Date().toISOString(),
      pausedFrom: paused ? "queued" : undefined,
    };
    draft.jobs = [
      ...draft.jobs,
      job,
    ];
    draft.timeline = [
      ...draft.timeline,
      {
        id: `bar-${id}`,
        code: job.code,
        start,
        dur: 12,
        status: job.status,
        lane,
        pausedFrom: job.pausedFrom,
      },
    ];
  });
  return { ok: true, state };
}

export async function saveStoredDecision(input: {
  id: string;
  decision: "approved" | "revise";
  note?: string;
  code?: string;
  kindLabel?: string;
}): Promise<{ ok: true; state: StudioPersistedState } | { ok: false; error: string }> {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(input.id)) {
    return { ok: false, error: "Capture id is not valid." };
  }
  const note = input.note?.trim() ?? "";
  if (input.decision === "revise" && !note) {
    return { ok: false, error: "A revision note is required." };
  }
  if (note.length > 2000) return { ok: false, error: "Revision note is too long." };

  const state = await mutateStudioState((draft) => {
    draft.decisions[input.id] = {
      status: input.decision,
      note: note || undefined,
      updatedAt: new Date().toISOString(),
    };
  });

  if (input.decision === "revise") {
    const added = await addStoredJob({
      kindLabel: input.kindLabel?.trim() || "Local redo",
      code: input.code,
      note,
      captureId: input.id,
    });
    if (!added.ok) return added;
    return { ok: true, state: added.state };
  }
  return { ok: true, state };
}
