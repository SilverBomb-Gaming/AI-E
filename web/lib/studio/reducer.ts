import { DEFAULT_THEME_ID, resolveTheme } from "@/design-system/themes";

import { attachmentLabel } from "./attachments";
import { builtinStudioBots } from "./bot-model";
import { authorFor, BOTS, INITIAL_CAPTURES, INITIAL_JOBS, INITIAL_THREADS, INITIAL_TIMELINE, kindLabelFor } from "./catalog";
import { backgroundActivityLabel, computeGpu, DEFAULT_BACKGROUND_LABEL } from "./format";
import { applyPerformanceModeToQueue, buildQueuedJob } from "./jobs";
import { scriptFor } from "./scripts";
import type { Capture, ChatLine, Job, StudioAction, StudioState, TimelineBar } from "./types";

function cloneThreads(): StudioState["threads"] {
  const threads: Record<string, ChatLine[]> = {};
  for (const [id, lines] of Object.entries(INITIAL_THREADS)) {
    threads[id] = lines.map((line) => ({ ...line }));
  }
  return threads;
}

export function createInitialState(): StudioState {
  const elapsedSec = 102;
  const performanceMode = "ai" as const;
  const autoRefresh = true;
  return {
    workspaceId: "watch",
    botId: "coordinator",
    dockCollapsed: false,
    bottomCollapsed: false,
    themeId: DEFAULT_THEME_ID,
    controlMode: "user",
    overlay: null,
    agentStep: 0,
    captures: INITIAL_CAPTURES.map((capture) => ({ ...capture })),
    activeCaptureId: "cap-0016",
    revisionOpen: false,
    revisionDraft: "",
    revisionAttachmentName: null,
    revisionAttachmentUrl: null,
    jobs: INITIAL_JOBS.map((job) => ({ ...job })),
    timeline: INITIAL_TIMELINE.map((bar) => ({ ...bar })),
    threads: cloneThreads(),
    roster: builtinStudioBots(),
    productionOn: false,
    gpuLabel: "Local GPU",
    composer: "",
    filter: "all",
    playing: false,
    gpuUtil: computeGpu(performanceMode, elapsedSec, autoRefresh),
    gpuName: "Demo GPU",
    gpuLive: false,
    runtimeMode: "demo",
    performanceMode,
    autoRefresh,
    backgroundLabel: DEFAULT_BACKGROUND_LABEL,
    elapsedSec,
    backgroundFocused: false,
    chatMode: "demo",
    seq: 100,
    mobileSheet: "closed",
  };
}

export function visibleCaptures(state: Pick<StudioState, "captures" | "filter">): Capture[] {
  if (state.filter === "all") return state.captures;
  return state.captures.filter((capture) => capture.kind === state.filter);
}

export function displayedCapture(state: Pick<StudioState, "captures" | "filter" | "activeCaptureId">): Capture | null {
  const visible = visibleCaptures(state);
  if (visible.length === 0) return null;
  return visible.find((capture) => capture.id === state.activeCaptureId) ?? visible[0];
}

function pushLine(state: StudioState, botId: string, input: Omit<ChatLine, "id"> & { id?: string }): StudioState {
  const id = input.id ?? `m-${state.seq + 1}`;
  const existing = state.threads[botId] ?? [];
  if (existing.some((line) => line.id === id)) return state;
  return {
    ...state,
    seq: state.seq + 1,
    threads: {
      ...state.threads,
      [botId]: [...existing, { ...input, id }],
    },
  };
}

function mergeLines(local: ChatLine[] | undefined, remote: ChatLine[]): ChatLine[] {
  const remoteIds = new Set(remote.map((line) => line.id));
  return [...remote, ...(local ?? []).filter((line) => !remoteIds.has(line.id))];
}

function mergeJobs(local: Job[], incoming: Job[]): Job[] {
  const incomingIds = new Set(incoming.map((job) => job.id));
  return [...local.filter((job) => !incomingIds.has(job.id)), ...incoming];
}

function mergeCaptures(local: Capture[], incoming: Capture[]): Capture[] {
  const seen = new Set(local.map((capture) => capture.id));
  return [...local, ...incoming.filter((capture) => !seen.has(capture.id))];
}

function keepProductionJobs(current: Job[], next: Job[]): Job[] {
  const incomingIds = new Set(next.map((job) => job.id));
  const kept = current.filter((job) => job.id.startsWith("prod-") && !incomingIds.has(job.id));
  return [...next, ...kept];
}

function keepOutputCaptures(current: Capture[], next: Capture[]): Capture[] {
  const extras = current.filter((capture) => capture.id.startsWith("out-") && !next.some((item) => item.id === capture.id));
  return [...next, ...extras];
}

function barsForJobs(timeline: TimelineBar[], jobs: Job[]): TimelineBar[] {
  const codes = new Set(timeline.map((bar) => bar.code));
  const extra = jobs
    .filter((job) => job.id.startsWith("prod-") && !codes.has(job.code))
    .map((job, index) => ({
      id: `bar-${job.id}`,
      code: job.code,
      start: 52 + (index % 4) * 6,
      dur: job.durationMin,
      status: job.status === "failed" ? ("queued" as const) : job.status,
      lane: index % 4,
    }));
  return extra.length === 0 ? timeline : [...timeline, ...extra];
}

function withGpu(state: StudioState): StudioState {
  if (state.gpuLive) return state;
  return {
    ...state,
    gpuUtil: computeGpu(state.performanceMode, state.elapsedSec, state.autoRefresh),
  };
}

function approveDisplayed(state: StudioState): StudioState {
  const current = displayedCapture(state);
  if (!current || current.status === "approved") return state;
  const captures = state.captures.map((capture) =>
    capture.id === current.id ? { ...capture, status: "approved" as const } : capture,
  );
  const draft: StudioState = { ...state, captures, revisionOpen: false, playing: false };
  const visible = visibleCaptures(draft);
  const next = visible.find((capture) => capture.status === "pending" && capture.id !== current.id);
  return pushLine(
    { ...draft, activeCaptureId: next?.id ?? current.id },
    state.botId,
    {
      role: "assistant",
      author: authorFor(state.botId),
      text: `Approved ${current.code}. Executed engine work: no.`,
    },
  );
}

function applyTakeoverEffect(state: StudioState, effect: "none" | "approve" | "note"): StudioState {
  if (effect === "approve") return approveDisplayed(state);
  if (effect === "note") {
    return pushLine(state, state.botId, {
      role: "assistant",
      author: authorFor(state.botId),
      text: "Take Over logged the review on this machine. The center workspace is still yours if you take back control.",
    });
  }
  return state;
}

function overlayFrom(step: { targetId: string; badge: string } | undefined): StudioState["overlay"] {
  if (!step) return null;
  return { targetId: step.targetId, badge: step.badge, ripple: true };
}

export function studioReducer(state: StudioState, action: StudioAction): StudioState {
  switch (action.type) {
    case "selectWorkspace":
      return { ...state, workspaceId: action.workspaceId, mobileSheet: "closed" };
    case "selectBot":
      return { ...state, botId: action.botId, dockCollapsed: false, mobileSheet: "closed" };
    case "setDockCollapsed":
      return {
        ...state,
        dockCollapsed: action.collapsed,
        backgroundFocused: action.collapsed ? false : state.backgroundFocused,
        mobileSheet: action.collapsed && state.mobileSheet === "chat" ? "closed" : state.mobileSheet,
      };
    case "toggleMobileSheet": {
      const opening = state.mobileSheet !== action.sheet;
      return {
        ...state,
        mobileSheet: opening ? action.sheet : "closed",
        dockCollapsed: opening && action.sheet === "chat" ? false : state.dockCollapsed,
      };
    }
    case "openMobileSheet":
      return {
        ...state,
        mobileSheet: action.sheet,
        dockCollapsed: action.sheet === "chat" ? false : state.dockCollapsed,
      };
    case "closeMobileSheet":
      return { ...state, mobileSheet: "closed" };
    case "toggleBottom":
      return { ...state, bottomCollapsed: !state.bottomCollapsed };
    case "focusBackground":
      if (state.dockCollapsed) {
        return { ...state, dockCollapsed: false, backgroundFocused: true };
      }
      return { ...state, backgroundFocused: !state.backgroundFocused };
    case "setTheme":
      return { ...state, themeId: resolveTheme(action.themeId) };
    case "setFilter": {
      const next = { ...state, filter: action.filter, revisionOpen: false };
      const shown = displayedCapture(next);
      return { ...next, activeCaptureId: shown?.id ?? state.activeCaptureId };
    }
    case "selectCapture":
      if (!state.captures.some((capture) => capture.id === action.captureId)) return state;
      return { ...state, activeCaptureId: action.captureId, playing: false, revisionOpen: false };
    case "stepCapture": {
      const visible = visibleCaptures(state);
      if (visible.length === 0) return state;
      const index = visible.findIndex((capture) => capture.id === state.activeCaptureId);
      const start = index < 0 ? 0 : index;
      const next = visible[(start + action.delta + visible.length) % visible.length];
      return { ...state, activeCaptureId: next.id, playing: false, revisionOpen: false };
    }
    case "togglePlay":
      if (!displayedCapture(state)) return state;
      return { ...state, playing: !state.playing };
    case "tickPlayback": {
      if (!state.playing) return state;
      const current = displayedCapture(state);
      if (!current) return state;
      if (current.mediaUrl && (current.kind === "video" || current.kind === "audio")) return state;
      const playheadSec = Math.min(current.durationSec, current.playheadSec + 1);
      return {
        ...state,
        playing: playheadSec < current.durationSec,
        captures: state.captures.map((capture) =>
          capture.id === current.id ? { ...capture, playheadSec } : capture,
        ),
      };
    }
    case "setPerformanceMode": {
      const jobs = applyPerformanceModeToQueue(state.jobs, action.mode);
      const timeline = applyPerformanceModeToQueue(state.timeline, action.mode);
      const backgroundLabel =
        action.mode === "game"
          ? backgroundActivityLabel(action.mode, jobs)
          : state.productionOn
            ? "Constant Production · Auto-Run"
            : backgroundActivityLabel(action.mode, jobs);
      return withGpu({
        ...state,
        performanceMode: action.mode,
        jobs,
        timeline,
        backgroundLabel,
      });
    }
    case "setProduction":
      return {
        ...state,
        productionOn: action.on,
        backgroundLabel:
          state.performanceMode === "game"
            ? backgroundActivityLabel("game", state.jobs)
            : action.on
              ? "Constant Production · Auto-Run"
              : backgroundActivityLabel(state.performanceMode, state.jobs),
      };
    case "setGpuLabel":
      return { ...state, gpuLabel: action.label.trim() || state.gpuName || "Local GPU" };
    case "toggleAutoRefresh":
      return withGpu({ ...state, autoRefresh: !state.autoRefresh });
    case "setComposer":
      return { ...state, composer: action.value };
    case "commitUserMessage": {
      const text = action.text.trim();
      if (!text) return state;
      return pushLine({ ...state, composer: "" }, state.botId, { role: "user", author: "You", text });
    }
    case "appendLine":
      return pushLine(state, action.botId, {
        role: action.role,
        author: action.author,
        text: action.text,
        id: action.id,
      });
    case "approveActive":
      return approveDisplayed(state);
    case "openRevise":
      if (!displayedCapture(state)) return state;
      return { ...state, revisionOpen: true };
    case "closeRevise":
      return {
        ...state,
        revisionOpen: false,
        revisionDraft: "",
        revisionAttachmentName: null,
        revisionAttachmentUrl: null,
      };
    case "setRevisionDraft":
      return { ...state, revisionDraft: action.value };
    case "attachScreenshot":
      return {
        ...state,
        revisionAttachmentName: attachmentLabel(action.name),
        revisionAttachmentUrl: action.url,
      };
    case "clearAttachment":
      return { ...state, revisionAttachmentName: null, revisionAttachmentUrl: null };
    case "queueRevision": {
      const current = displayedCapture(state);
      const note = state.revisionDraft.trim();
      if (!current || !note) return state;
      const seq = state.seq + 1;
      const queuedStatus = state.performanceMode === "game" ? ("paused" as const) : ("queued" as const);
      const job = {
        id: `job-${seq}`,
        code: `${current.code}-redo`,
        kindLabel: kindLabelFor(current.kind),
        status: queuedStatus,
        progress: 0,
        startMin: 56 + (state.jobs.length % 4) * 5,
        durationMin: 12,
        lane: state.jobs.length % 4,
        frame: current.frame,
        note,
        captureId: current.id,
        pausedFrom: queuedStatus === "paused" ? ("queued" as const) : undefined,
      };
      const captures = state.captures.map((capture) =>
        capture.id === current.id
          ? {
              ...capture,
              status: "revision" as const,
              note,
              attachmentName: state.revisionAttachmentName ?? undefined,
            }
          : capture,
      );
      const draft: StudioState = {
        ...state,
        seq,
        captures,
        jobs: [...state.jobs, job],
        timeline: [
          ...state.timeline,
          {
            id: `bar-${seq}`,
            code: job.code,
            start: job.startMin,
            dur: job.durationMin,
            status: queuedStatus,
            lane: job.lane,
            pausedFrom: job.pausedFrom,
          },
        ],
        revisionOpen: false,
        revisionDraft: "",
        revisionAttachmentName: null,
        revisionAttachmentUrl: null,
        playing: false,
      };
      const visible = visibleCaptures(draft);
      const next = visible.find((capture) => capture.status === "pending" && capture.id !== current.id);
      const attachment = state.revisionAttachmentName ? ` Screenshot: ${state.revisionAttachmentName}.` : "";
      return pushLine({ ...draft, activeCaptureId: next?.id ?? current.id }, state.botId, {
        role: "assistant",
        author: authorFor(state.botId),
        text: `Revision queued for ${current.code}. ${note}${attachment} Local redo only.`,
      });
    }
    case "startGuide":
    case "startTakeover": {
      const mode = action.type === "startGuide" ? "guide" : "takeover";
      const step = scriptFor(mode)[0];
      return {
        ...state,
        controlMode: mode,
        agentStep: 0,
        overlay: overlayFrom(step),
        dockCollapsed: false,
      };
    }
    case "startBackground": {
      const activity = backgroundActivityLabel(state.performanceMode, state.jobs);
      const text = `${activity} Background mode leaves the workspace with you. No control is being driven.`;
      const next: StudioState = {
        ...state,
        controlMode: "background",
        overlay: null,
        agentStep: 0,
        backgroundLabel: activity,
        backgroundFocused: true,
        dockCollapsed: false,
      };
      const last = state.threads[state.botId].at(-1);
      if (state.controlMode === "background" && last?.text === text) return next;
      return pushLine(next, state.botId, { role: "system", author: "AI-E", text });
    }
    case "tickAgent": {
      if (state.controlMode !== "guide" && state.controlMode !== "takeover") return state;
      const script = scriptFor(state.controlMode);
      if (state.controlMode === "guide") {
        const nextIndex = state.agentStep + 1;
        if (nextIndex >= script.length) return state;
        return { ...state, agentStep: nextIndex, overlay: overlayFrom(script[nextIndex]) };
      }
      const current = script[state.agentStep];
      if (!current) return state;
      const applied = applyTakeoverEffect(state, current.effect);
      const nextIndex = state.agentStep + 1;
      const upcoming = script[nextIndex];
      return {
        ...applied,
        agentStep: nextIndex,
        controlMode: "takeover",
        overlay: overlayFrom(upcoming ?? current),
      };
    }
    case "takeBackControl":
      return { ...state, controlMode: "user", overlay: null, agentStep: 0 };
    case "enqueueKind": {
      const built = buildQueuedJob(state, action.kindLabel);
      return {
        ...state,
        seq: state.seq + 1,
        jobs: [...state.jobs, built.job],
        timeline: [...state.timeline, built.bar],
      };
    }
    case "focusJob": {
      const job = state.jobs.find((entry) => entry.id === action.jobId);
      if (!job) return state;
      const capture = state.captures.find((entry) => job.code.startsWith(entry.code));
      return {
        ...state,
        workspaceId: "watch",
        filter: "all",
        activeCaptureId: capture?.id ?? state.activeCaptureId,
        revisionOpen: false,
      };
    }
    case "tickClock":
      return withGpu({ ...state, elapsedSec: state.elapsedSec + 1 });
    case "replaceJobs": {
      const performanceMode = action.performanceMode ?? state.performanceMode;
      const jobs = keepProductionJobs(state.jobs, action.jobs);
      const next: StudioState = {
        ...state,
        jobs,
        timeline: action.timeline,
        performanceMode,
        backgroundLabel: state.productionOn && performanceMode === "ai" ? "Constant Production · Auto-Run" : backgroundActivityLabel(performanceMode, jobs),
      };
      return next.gpuLive ? next : withGpu(next);
    }
    case "syncLive": {
      if (state.revisionOpen) {
        return {
          ...state,
          runtimeMode: action.runtimeMode ?? state.runtimeMode,
          gpuName: action.gpuName ?? state.gpuName,
          gpuLive: action.gpuLive ?? state.gpuLive,
          gpuUtil: action.gpuLive && typeof action.gpuUtil === "number" ? action.gpuUtil : state.gpuUtil,
        };
      }
      const performanceMode = action.performanceMode ?? state.performanceMode;
      const jobs = keepProductionJobs(state.jobs, action.jobs ?? state.jobs);
      const timeline = action.timeline ?? state.timeline;
      const gpuLive = action.gpuLive ?? state.gpuLive;
      return {
        ...state,
        runtimeMode: action.runtimeMode ?? state.runtimeMode,
        gpuName: action.gpuName ?? state.gpuName,
        gpuLive,
        gpuUtil: gpuLive && typeof action.gpuUtil === "number" ? action.gpuUtil : state.gpuUtil,
        performanceMode,
        jobs,
        timeline,
        backgroundLabel: state.productionOn && performanceMode === "ai" ? state.backgroundLabel : backgroundActivityLabel(performanceMode, jobs),
      };
    }
    case "applySnapshot": {
      const performanceMode = action.performanceMode ?? state.performanceMode;
      const jobs = keepProductionJobs(state.jobs, action.jobs ?? state.jobs);
      const timeline = action.timeline ?? state.timeline;
      const captures = keepOutputCaptures(state.captures, action.captures ?? state.captures);
      const gpuLive = action.gpuLive ?? state.gpuLive;
      const activeStillThere = captures.some((capture) => capture.id === state.activeCaptureId);
      const next: StudioState = {
        ...state,
        chatMode: action.chatMode,
        runtimeMode: action.runtimeMode ?? state.runtimeMode,
        performanceMode,
        jobs,
        timeline,
        captures,
        activeCaptureId: activeStillThere ? state.activeCaptureId : (captures[0]?.id ?? state.activeCaptureId),
        revisionOpen: activeStillThere ? state.revisionOpen : false,
        gpuLive,
        gpuName: action.gpuName ?? state.gpuName,
        gpuUtil: typeof action.gpuUtil === "number" ? action.gpuUtil : state.gpuUtil,
        backgroundLabel: action.backgroundLabel ?? backgroundActivityLabel(performanceMode, jobs),
      };
      return gpuLive ? next : withGpu(next);
    }
    case "applyServer": {
      const patch = action.patch;
      const threads = { ...state.threads };
      if (patch.threads) {
        for (const [botId, lines] of Object.entries(patch.threads)) {
          threads[botId] = mergeLines(threads[botId], lines);
        }
      }
      const captures = patch.captures ? mergeCaptures(state.captures, patch.captures) : state.captures;
      const jobs = patch.jobs ? mergeJobs(state.jobs, patch.jobs) : state.jobs;
      const performanceMode = patch.hydrateMode && patch.performanceMode ? patch.performanceMode : state.performanceMode;
      const productionOn = patch.productionOn ?? state.productionOn;
      return {
        ...state,
        roster: patch.roster ?? state.roster,
        threads,
        captures,
        jobs,
        timeline: patch.jobs ? barsForJobs(state.timeline, jobs) : state.timeline,
        activeCaptureId:
          patch.focusCaptureId && !state.revisionOpen && !state.playing ? patch.focusCaptureId : state.activeCaptureId,
        productionOn,
        gpuLabel: patch.gpuLabel?.trim() || state.gpuLabel,
        performanceMode,
        backgroundLabel: patch.pill ?? state.backgroundLabel,
        gpuUtil: computeGpu(performanceMode, state.elapsedSec, state.autoRefresh),
      };
    }
    default: {
      const neverAction: never = action;
      return neverAction;
    }
  }
}

export function topBots(): typeof BOTS {
  return BOTS.filter((bot) => bot.topPill);
}
