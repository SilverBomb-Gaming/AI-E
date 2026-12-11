import type { Capture, Job, PerformanceMode, RuntimeMode, StudioAction, TimelineBar } from "./types";

export type StudioSnapshotPayload = {
  chatMode?: string;
  runtime?: string;
  gpu?: { name?: string; util?: number; source?: string };
  performanceMode?: string;
  background?: { label?: string };
  captures?: unknown;
  jobs?: unknown;
  timeline?: unknown;
};

function isRecordList(value: unknown): value is Array<Record<string, unknown>> {
  return Array.isArray(value) && value.every((item) => item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string");
}

function snapshotMode(value: string | undefined): PerformanceMode | undefined {
  if (value === "ai" || value === "game") return value;
  return undefined;
}

export function snapshotFields(data: StudioSnapshotPayload): {
  runtimeMode: RuntimeMode;
  gpuName: string;
  gpuUtil?: number;
  gpuLive: boolean;
  performanceMode?: PerformanceMode;
  backgroundLabel?: string;
  captures?: Capture[];
  jobs?: Job[];
  timeline?: TimelineBar[];
} {
  const gpuLive = data.gpu?.source === "nvidia-smi" || data.gpu?.source === "cpu";
  return {
    runtimeMode: data.runtime === "local" ? "local" : "demo",
    gpuName: data.gpu?.name || (data.runtime === "local" ? "CPU Only" : "Demo GPU"),
    gpuUtil: typeof data.gpu?.util === "number" ? data.gpu.util : undefined,
    gpuLive,
    performanceMode: snapshotMode(data.performanceMode),
    backgroundLabel: typeof data.background?.label === "string" ? data.background.label : undefined,
    captures: isRecordList(data.captures) ? (data.captures as Capture[]) : undefined,
    jobs: isRecordList(data.jobs) ? (data.jobs as Job[]) : undefined,
    timeline: isRecordList(data.timeline) ? (data.timeline as TimelineBar[]) : undefined,
  };
}

export function applySnapshotAction(data: StudioSnapshotPayload): StudioAction {
  return {
    type: "applySnapshot",
    chatMode: data.chatMode === "live" ? "live" : "demo",
    ...snapshotFields(data),
  };
}

export function syncLiveAction(data: StudioSnapshotPayload): StudioAction {
  const fields = snapshotFields(data);
  return {
    type: "syncLive",
    runtimeMode: fields.runtimeMode,
    gpuName: fields.gpuName,
    gpuUtil: fields.gpuUtil,
    gpuLive: fields.gpuLive,
    performanceMode: fields.performanceMode,
    jobs: fields.jobs,
    timeline: fields.timeline,
  };
}
