import type { Job, StudioState, TimelineBar } from "./types";

export function buildQueuedJob(state: StudioState, kindLabel: string): { job: Job; bar: TimelineBar } {
  const ordinal = state.jobs.length + 1;
  const suffix = String(19 + ordinal).padStart(4, "0");
  const code = `WL-2024-05-18_${suffix}`;
  const id = `job-${state.seq + 1}`;
  const start = 52 + (ordinal % 4) * 6;
  const lane = ordinal % 4;
  const job: Job = {
    id,
    code,
    kindLabel,
    status: "queued",
    progress: 0,
    startMin: start,
    durationMin: 12,
    lane,
    frame: `${20 + (ordinal % 5) * 12}% ${30 + (ordinal % 3) * 15}%`,
  };
  const bar: TimelineBar = {
    id: `bar-${state.seq + 1}`,
    code,
    start,
    dur: 12,
    status: "queued",
    lane,
  };
  return { job, bar };
}
