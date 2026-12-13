import { ollamaBaseUrl, probeOllama } from "./ollama";
import { productionSnapshot } from "./production";
import { isStudioDemo } from "./data-dir";
import { readStudioState } from "./studio-state";
import { loadToolConfig } from "./tools/config";
import { locateTools } from "./tools/detect";
import { reportTools } from "./tools/registry";
import type { LocalToolReport } from "./tools/types";
import { builtinWorkers } from "./workers";
import { detectGpuLabel } from "./workers/runtime";

export async function collectWorkerStatus(dataDir: string) {
  const state = await readStudioState(dataDir);
  const demo = isStudioDemo();
  const context = {
    dataDir,
    demo,
    ffmpegPath: state.settings.ffmpegPath,
    ffprobePath: state.settings.ffprobePath,
    blenderPath: state.settings.blenderPath,
    log: () => undefined,
  };
  const ollamaPromise = demo
    ? Promise.resolve({ available: false, detail: "Demo mode uses deterministic bot replies.", models: [] as string[] })
    : probeOllama(ollamaBaseUrl(state.settings));
  const [adapters, ollama] = await Promise.all([
    Promise.all(
      builtinWorkers().map(async (adapter) => {
        const availability = await adapter.checkAvailability(context);
        return { id: adapter.id, module: adapter.module, label: adapter.label, ...availability };
      }),
    ),
    ollamaPromise,
  ]);
  let localTools: LocalToolReport[] = [];
  try {
    const toolConfig = await loadToolConfig(dataDir);
    const located = await locateTools({
      config: toolConfig,
      blenderPath: state.settings.blenderPath,
      ffmpegPath: state.settings.ffmpegPath,
    });
    localTools = reportTools(located);
  } catch {
    localTools = [];
  }
  const gpuName = await detectGpuLabel();
  const production = await productionSnapshot(dataDir, { gpuLabel: gpuName });
  return {
    ok: true as const,
    demo,
    gpu: {
      name: gpuName,
      detail: gpuName === "Local GPU" ? "No specific GPU name was reported by a local tool." : gpuName,
    },
    ollama,
    adapters,
    localTools,
    tools: {
      ffmpeg: adapters.find((adapter) => adapter.id === "video") ?? null,
      blender: adapters.find((adapter) => adapter.id === "3d") ?? null,
      ollama,
      gpu: gpuName,
    },
    production,
  };
}
