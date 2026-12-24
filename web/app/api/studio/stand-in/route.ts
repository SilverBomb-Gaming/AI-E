import { NextResponse } from "next/server";

import { isStudioDemo, studioDataDir } from "@/lib/studio/data-dir";
import { probeGpuGuard } from "@/lib/studio/gpu-guard";
import { ollamaBaseUrl, probeOllama, resolveOllamaModel } from "@/lib/studio/ollama";
import { readStudioState } from "@/lib/studio/studio-state";
import { generateStandin } from "@/lib/studio/standin/pipeline";
import { readStandinRequest } from "@/lib/studio/standin/request";
import { STANDIN_MAX_ATTEMPTS } from "@/lib/studio/standin/schema";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { loadToolConfig } from "@/lib/studio/tools/config";
import { admitCyclesDevice } from "@/lib/studio/tools/gpu";
import { resolveBinary } from "@/lib/studio/workers/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  try {
    const dataDir = studioDataDir();
    const state = await readStudioState(dataDir);
    const config = await loadToolConfig(dataDir);
    const baseUrl = ollamaBaseUrl(state.settings);
    const [ollama, blender, guard] = await Promise.all([
      probeOllama(baseUrl),
      resolveBinary("blender", state.settings.blenderPath),
      probeGpuGuard(state.settings.gpuGuardUrl),
    ]);
    const model = ollama.available ? await resolveOllamaModel(baseUrl, "auto", state.settings.ollamaModel) : null;
    const cycles = admitCyclesDevice(config.cyclesDevice, state.settings.gpuGuardUrl, guard);
    return NextResponse.json({
      ok: true,
      demo: isStudioDemo(),
      ollama: { available: ollama.available, detail: ollama.detail, model },
      blender: {
        available: Boolean(blender),
        detail: blender
          ? "Blender is available."
          : "Blender was not found. Set the blender path in Workers, or set AIE_BLENDER_PATH, or install blender on PATH.",
      },
      cycles,
      maxAttempts: STANDIN_MAX_ATTEMPTS,
    });
  } catch (error) {
    console.error("[api/studio/stand-in] status failed", error);
    return NextResponse.json({ error: "Stand-in status could not be checked." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  try {
    const parsed = readStandinRequest(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const dataDir = studioDataDir();
    const state = await readStudioState(dataDir);
    const config = await loadToolConfig(dataDir);
    const result = await generateStandin({
      dataDir,
      prompt: parsed.request.prompt,
      seed: parsed.request.seed,
      model: parsed.request.model,
      settings: state.settings,
      demo: isStudioDemo(),
      gpuGuardUrl: state.settings.gpuGuardUrl,
      cyclesDevice: config.cyclesDevice,
      blenderPath: state.settings.blenderPath,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[api/studio/stand-in] failed", error);
    return NextResponse.json({ error: "The stand-in preview could not be completed." }, { status: 500 });
  }
}
