import type { Job, JobStatus, PerformanceMode, StudioState, TimelineBar } from "./types";

type QueueItem = { status: JobStatus; pausedFrom?: "queued" | "rendering" };

export function applyPerformanceModeToQueue<T extends QueueItem>(items: T[], mode: PerformanceMode): T[] {
  if (mode === "game") {
    return items.map((item) => {
      if (item.status !== "queued" && item.status !== "rendering") return item;
      return { ...item, status: "paused", pausedFrom: item.status };
    });
  }
  return items.map((item) => {
    if (item.status !== "paused") return item;
    const resume = item.pausedFrom === "rendering" ? "rendering" : "queued";
    return { ...item, status: resume, pausedFrom: undefined };
  });
}

export function buildQueuedJob(state: StudioState, kindLabel: string): { job: Job; bar: TimelineBar } {
  const ordinal = state.jobs.length + 1;
  const suffix = String(19 + ordinal).padStart(4, "0");
  const code = `WL-2024-05-18_${suffix}`;
  const id = `job-${state.seq + 1}`;
  const start = 52 + (ordinal % 4) * 6;
  const lane = ordinal % 4;
  const status = state.performanceMode === "game" ? "paused" : "queued";
  const job: Job = {
    id,
    code,
    kindLabel,
    status,
    progress: 0,
    startMin: start,
    durationMin: 12,
    lane,
    frame: `${20 + (ordinal % 5) * 12}% ${30 + (ordinal % 3) * 15}%`,
    pausedFrom: status === "paused" ? "queued" : undefined,
  };
  const bar: TimelineBar = {
    id: `bar-${state.seq + 1}`,
    code,
    start,
    dur: 12,
    status,
    lane,
    pausedFrom: status === "paused" ? "queued" : undefined,
  };
  return { job, bar };
}
