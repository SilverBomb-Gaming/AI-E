import type { GpuGuardStatus } from "../gpu-guard";
import type { CyclesAdmission } from "./types";

export type { CyclesAdmission };

/**
 * Cycles GPU is admitted only when a guard URL is configured and that probe is ready.
 * An empty guard URL still lets the production queue run (it treats empty as ready)
 * but it does not unlock GPU Cycles. Busy or unread guards stay on CPU.
 */
export function admitCyclesDevice(requested: "CPU" | "GPU", guardUrl: string, probed: GpuGuardStatus): CyclesAdmission {
  if (requested !== "GPU") {
    return { device: "CPU", reason: "Cycles is pinned to CPU." };
  }
  if (!guardUrl.trim()) {
    return { device: "CPU", reason: "No GPU guard URL is configured. Cycles stays on CPU." };
  }
  if (probed === "ready") {
    return { device: "GPU", reason: "GPU guard is ready, so Cycles may use the GPU." };
  }
  if (probed === "busy") {
    return { device: "CPU", reason: "GPU guard is busy. Cycles stays on CPU." };
  }
  return { device: "CPU", reason: "GPU guard could not be read. Cycles stays on CPU." };
}

export function guardBlocksStart(probed: GpuGuardStatus): boolean {
  return probed === "busy";
}
