import { backgroundActivityLabel } from "../format";
import { buildStudioSnapshot } from "../snapshot";
import type { PerformanceMode } from "../types";
import { probeGpu, type GpuReport } from "./gpu";
import { probeGpuGuard, probeOllama, type GpuGuardReport, type OllamaReport } from "./ollama";
import { readStudioSettings, type StudioSettings } from "./settings";
import { getRuntimeCache, setRuntimeCache } from "./studio-cache";
import { presentQueue, readStudioState } from "./state-store";
import { isHostedDemoEnvironment, loadWatchlist } from "./watch";

const CACHE_TTL_MS = 2000;

export type RuntimeReport = {
  mode: "local" | "demo";
  hosted: boolean;
  gpu: GpuReport;
  ollama: OllamaReport;
  gpuGuard: GpuGuardReport;
  guidance: string[];
};

function unreachableOllama(settings: StudioSettings, error: string): OllamaReport {
  return {
    reachable: false,
    baseUrl: settings.ollamaBaseUrl,
    models: [],
    selectedModel: settings.selectedModel,
    effectiveModel: null,
    error,
  };
}

export function guidanceFor(settings: StudioSettings, gpu: GpuReport, ollama: OllamaReport, hosted: boolean): string[] {
  if (hosted) {
    return ["This preview has no local GPU, Ollama, or folders. Run AI-E Studio on your PC for live hardware and watch folders."];
  }
  const notes: string[] = [];
  if (gpu.source !== "nvidia-smi") {
    notes.push("nvidia-smi did not report a GPU. The meter stays on CPU Only until one is available.");
  }
  if (!ollama.reachable) {
    notes.push("Ollama is not responding. Install it, pull a model, and confirm the base URL. Chat keeps the deterministic fallback until then.");
  } else if (ollama.models.length === 0) {
    notes.push("Ollama is up, but no models are installed yet. Pull a model, then pick it here.");
  }
  if (settings.watchFolders.length === 0) {
    notes.push("No watch folders are configured. Add one to review local media. Watch List keeps the demo captures until then.");
  }
  if (settings.gpuGuardUrl && notes.length === 0) {
    notes.push("GPU guard URL is checked with a read-only GET. It never sends a job or changes a process.");
  }
  return notes;
}

export async function inspectRuntime(settings?: StudioSettings): Promise<RuntimeReport> {
  const cached = getRuntimeCache<RuntimeReport>(CACHE_TTL_MS);
  if (cached) return cached;
  const resolved = settings ?? (await readStudioSettings());
  if (isHostedDemoEnvironment()) {
    const gpu = {
      available: false,
      name: "Demo GPU",
      util: 67,
      memoryUsedMb: null,
      memoryTotalMb: null,
      temperatureC: null,
      source: "demo" as const,
    };
    const report: RuntimeReport = {
      mode: "demo",
      hosted: true,
      gpu,
      ollama: unreachableOllama(resolved, "Hosted preview does not call a local Ollama."),
      gpuGuard: { configured: Boolean(resolved.gpuGuardUrl.trim()), reachable: false },
      guidance: guidanceFor(resolved, gpu, unreachableOllama(resolved, ""), true),
    };
    setRuntimeCache(report);
    return report;
  }

  const [gpu, ollama, gpuGuard] = await Promise.all([
    probeGpu(),
    probeOllama(resolved),
    probeGpuGuard(resolved.gpuGuardUrl),
  ]);
  const report: RuntimeReport = {
    mode: "local",
    hosted: false,
    gpu,
    ollama,
    gpuGuard,
    guidance: guidanceFor(resolved, gpu, ollama, false),
  };
  setRuntimeCache(report);
  return report;
}

export async function loadStudioSnapshot(input: { chatMode: "demo" | "live"; llmConfigured: boolean }) {
  const settings = await readStudioSettings();
  const [runtime, persisted] = await Promise.all([inspectRuntime(settings), readStudioState()]);
  const queue = presentQueue(persisted);
  const watch = await loadWatchlist(settings, persisted.decisions);
  const guidance = [...runtime.guidance];
  if (watch.guidance && !guidance.includes(watch.guidance)) guidance.push(watch.guidance);
  const performanceMode: PerformanceMode = persisted.performanceMode;
  return buildStudioSnapshot({
    chatMode: input.chatMode,
    llmConfigured: input.llmConfigured,
    runtime: runtime.mode,
    gpu: {
      name: runtime.gpu.name,
      util: runtime.gpu.util,
      source: runtime.gpu.source,
    },
    performanceMode,
    backgroundLabel: backgroundActivityLabel(performanceMode, queue.jobs),
    captures: watch.captures,
    jobs: queue.jobs,
    timeline: queue.timeline,
    guidance,
    ollama: {
      reachable: runtime.ollama.reachable,
      models: runtime.ollama.models,
      selectedModel: runtime.ollama.selectedModel,
      effectiveModel: runtime.ollama.effectiveModel,
    },
    watchSource: watch.source,
  });
}
