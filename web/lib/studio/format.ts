import type { Job, JobStatus, PerformanceMode } from "./types";

export const DEFAULT_BACKGROUND_LABEL = "Rendering episode captions...";
export const GAME_MODE_LABEL = "GAME MODE • PAUSED";

export function backgroundActivityLabel(mode: PerformanceMode, jobs: Job[]): string {
  if (mode === "game") return GAME_MODE_LABEL;
  const running = jobs.find((job) => job.status === "rendering");
  if (running) return `Running ${running.code}`;
  return DEFAULT_BACKGROUND_LABEL;
}

export function formatJobStatus(status: JobStatus): "COMPLETED" | "RUNNING" | "PAUSED" | "QUEUED" | "FAILED" {
  if (status === "completed") return "COMPLETED";
  if (status === "rendering") return "RUNNING";
  if (status === "paused") return "PAUSED";
  if (status === "failed") return "FAILED";
  return "QUEUED";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatElapsed(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function formatTimecode(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function formatAxisLabel(minuteFromTen: number): string {
  const total = 10 * 60 + minuteFromTen;
  const hour24 = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

export function shortCode(code: string): string {
  const matches = code.match(/\d{4}/g);
  const tail = matches?.[matches.length - 1] ?? code.slice(-4);
  return code.includes("redo") ? `WL-…${tail} redo` : `WL-…${tail}`;
}

export function jobSummary(jobs: Job[]): { total: number; completed: number; queued: number; rendering: number; paused: number } {
  return {
    total: jobs.length,
    completed: jobs.filter((job) => job.status === "completed").length,
    queued: jobs.filter((job) => job.status === "queued").length,
    rendering: jobs.filter((job) => job.status === "rendering").length,
    paused: jobs.filter((job) => job.status === "paused").length,
  };
}

export function computeGpu(mode: "ai" | "game", elapsedSec: number, autoRefresh: boolean): number {
  const base = mode === "game" ? 38 : 67;
  if (!autoRefresh) return base;
  const wobble = (Math.max(0, Math.floor(elapsedSec)) % 5) - 2;
  return Math.min(96, Math.max(4, base + wobble));
}
