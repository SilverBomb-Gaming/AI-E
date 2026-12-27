import type { PipelineStep } from "./pipeline";

export function summarizeTrace(steps: PipelineStep[], badges: string[]): string {
  const totalMs = steps.reduce((sum, step) => sum + step.durationMs, 0);
  const blocked = badges.find((badge) => /blocked/i.test(badge));
  const parts = [`${Math.max(steps.length, 5)} steps`, `${totalMs}ms`];
  if (blocked) {
    parts.push(blocked);
  }
  return parts.join(" · ");
}

export function liveTraceLabel(steps: PipelineStep[]): string {
  const current = [...steps].reverse().find((step) => step.status === "running" || step.status === "passed" || step.status === "blocked" || step.status === "skipped") ?? steps.at(-1);
  if (!current) {
    return "Running · Hook Guard";
  }
  return `Running · ${current.title}`;
}
