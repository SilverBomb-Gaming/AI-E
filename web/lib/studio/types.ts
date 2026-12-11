import type { ThemeId } from "@/design-system/themes";

import type { StudioBot } from "./bot-model";

export type WorkspaceId = "command" | "watch" | "video" | "music" | "image" | "pipeline";

export type BotId = string;

export type BotPresence = "active" | "working" | "idle" | "error";

export type ControlMode = "user" | "guide" | "takeover" | "background";

export type CaptureKind = "video" | "image" | "audio" | "3d";

export type CaptureFilter = "all" | CaptureKind;

export type CaptureStatus = "pending" | "approved" | "revision";

export type JobStatus = "completed" | "queued" | "rendering" | "paused" | "failed";

export type PerformanceMode = "ai" | "game";

export type RuntimeMode = "local" | "demo";

export type ChatRole = "user" | "assistant" | "system";

export type ChatLine = {
  id: string;
  role: ChatRole;
  author: string;
  text: string;
  at?: string;
  kind?: "message" | "handoff" | "system";
  jobId?: string;
  botId?: string;
};

export type Capture = {
  id: string;
  code: string;
  title: string;
  kind: CaptureKind;
  badge: string;
  resolution: string;
  aspect: string;
  fps: string;
  playheadSec: number;
  durationSec: number;
  status: CaptureStatus;
  frame: string;
  visual: "still" | "waveform";
  note?: string;
  attachmentName?: string;
  mediaUrl?: string;
  source?: "demo" | "local";
};

export type Job = {
  id: string;
  code: string;
  kindLabel: string;
  status: JobStatus;
  progress: number;
  startMin: number;
  durationMin: number;
  lane: number;
  frame: string;
  note?: string;
  captureId?: string;
  createdAt?: string;
  pausedFrom?: "queued" | "rendering";
};

export type TimelineBar = {
  id: string;
  code: string;
  start: number;
  dur: number;
  status: JobStatus;
  lane: number;
  pausedFrom?: "queued" | "rendering";
};

export type OverlayState = {
  targetId: string;
  badge: string;
  ripple: true;
};

export type MobileSheet = "closed" | "nav" | "chat";

export type StudioState = {
  workspaceId: WorkspaceId;
  botId: BotId;
  dockCollapsed: boolean;
  bottomCollapsed: boolean;
  themeId: ThemeId;
  controlMode: ControlMode;
  overlay: OverlayState | null;
  agentStep: number;
  captures: Capture[];
  activeCaptureId: string;
  revisionOpen: boolean;
  revisionDraft: string;
  revisionAttachmentName: string | null;
  revisionAttachmentUrl: string | null;
  jobs: Job[];
  timeline: TimelineBar[];
  threads: Record<string, ChatLine[]>;
  roster: StudioBot[];
  productionOn: boolean;
  gpuLabel: string;
  composer: string;
  filter: CaptureFilter;
  playing: boolean;
  gpuUtil: number;
  gpuName: string;
  gpuLive: boolean;
  runtimeMode: RuntimeMode;
  performanceMode: PerformanceMode;
  autoRefresh: boolean;
  backgroundLabel: string;
  elapsedSec: number;
  backgroundFocused: boolean;
  chatMode: "demo" | "live";
  seq: number;
  mobileSheet: MobileSheet;
};

export type StudioAction =
  | { type: "selectWorkspace"; workspaceId: WorkspaceId }
  | { type: "selectBot"; botId: BotId }
  | { type: "setDockCollapsed"; collapsed: boolean }
  | { type: "toggleBottom" }
  | { type: "focusBackground" }
  | { type: "setTheme"; themeId: ThemeId }
  | { type: "setFilter"; filter: CaptureFilter }
  | { type: "selectCapture"; captureId: string }
  | { type: "stepCapture"; delta: -1 | 1 }
  | { type: "togglePlay" }
  | { type: "tickPlayback" }
  | { type: "setPerformanceMode"; mode: PerformanceMode }
  | {
      type: "replaceJobs";
      jobs: Job[];
      timeline: TimelineBar[];
      performanceMode?: PerformanceMode;
    }
  | {
      type: "syncLive";
      runtimeMode?: RuntimeMode;
      gpuName?: string;
      gpuUtil?: number;
      gpuLive?: boolean;
      performanceMode?: PerformanceMode;
      jobs?: Job[];
      timeline?: TimelineBar[];
    }
  | { type: "toggleAutoRefresh" }
  | { type: "setComposer"; value: string }
  | { type: "commitUserMessage"; text: string }
  | { type: "appendLine"; botId: BotId; role: ChatRole; author: string; text: string; id?: string }
  | { type: "approveActive" }
  | { type: "openRevise" }
  | { type: "closeRevise" }
  | { type: "setRevisionDraft"; value: string }
  | { type: "attachScreenshot"; name: string; url: string | null }
  | { type: "clearAttachment" }
  | { type: "queueRevision" }
  | { type: "startGuide" }
  | { type: "startTakeover" }
  | { type: "startBackground" }
  | { type: "tickAgent" }
  | { type: "takeBackControl" }
  | { type: "enqueueKind"; kindLabel: string }
  | { type: "focusJob"; jobId: string }
  | { type: "tickClock" }
  | {
      type: "applySnapshot";
      chatMode: "demo" | "live";
      runtimeMode?: RuntimeMode;
      gpuName?: string;
      gpuUtil?: number;
      gpuLive?: boolean;
      performanceMode?: PerformanceMode;
      backgroundLabel?: string;
      captures?: Capture[];
      jobs?: Job[];
      timeline?: TimelineBar[];
    }
  | { type: "toggleMobileSheet"; sheet: Exclude<MobileSheet, "closed"> }
  | { type: "openMobileSheet"; sheet: Exclude<MobileSheet, "closed"> }
  | { type: "closeMobileSheet" }
  | { type: "setProduction"; on: boolean }
  | { type: "setGpuLabel"; label: string }
  | {
      type: "applyServer";
      patch: {
        roster?: StudioBot[];
        threads?: Record<string, ChatLine[]>;
        jobs?: Job[];
        captures?: Capture[];
        focusCaptureId?: string;
        productionOn?: boolean;
        gpuLabel?: string;
        pill?: string;
        performanceMode?: PerformanceMode;
        hydrateMode?: boolean;
      };
    };
