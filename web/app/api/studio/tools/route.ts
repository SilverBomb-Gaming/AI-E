import { NextResponse } from "next/server";

import { isStudioDemo, studioDataDir } from "@/lib/studio/data-dir";
import { readStudioState } from "@/lib/studio/studio-state";
import { applyToolEnv, readStoredToolConfig, saveToolConfig } from "@/lib/studio/tools/config";
import { locateTools } from "@/lib/studio/tools/detect";
import { executeToolAction, executeToolHealth } from "@/lib/studio/tools/run";
import { reportTools } from "@/lib/studio/tools/registry";
import { LOCAL_TOOL_IDS, type LocalToolId, type ToolActionRequest } from "@/lib/studio/tools/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function snapshot(dataDir: string) {
  const state = await readStudioState(dataDir);
  const stored = await readStoredToolConfig(dataDir);
  const effective = applyToolEnv(stored, process.env);
  const located = await locateTools({
    config: effective,
    blenderPath: state.settings.blenderPath,
    ffmpegPath: state.settings.ffmpegPath,
  });
  return {
    ok: true as const,
    demo: isStudioDemo(),
    config: stored,
    tools: reportTools(located),
  };
}

export async function GET() {
  try {
    return NextResponse.json(await snapshot(studioDataDir()));
  } catch (error) {
    console.error("[api/studio/tools] failed", error);
    return NextResponse.json({ error: "Local tools could not be checked." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const dataDir = studioDataDir();
    const body = (await request.json()) as {
      action?: string;
      config?: unknown;
      toolId?: string;
      request?: ToolActionRequest;
    };
    const action = body.action ?? "invoke";
    if (action === "save") {
      await saveToolConfig(dataDir, body.config);
      return NextResponse.json(await snapshot(dataDir));
    }
    if (!isToolId(body.toolId) && !isToolId(body.request?.toolId)) {
      return NextResponse.json({ error: "Choose a local tool." }, { status: 400 });
    }
    const state = await readStudioState(dataDir);
    const toolId = (isToolId(body.toolId) ? body.toolId : body.request?.toolId) as LocalToolId;
    if (action === "health") {
      const health = await executeToolHealth({
        dataDir,
        toolId,
        locate: { blenderPath: state.settings.blenderPath, ffmpegPath: state.settings.ffmpegPath, config: await readStoredToolConfig(dataDir) },
      });
      return NextResponse.json({ ...health, plan: undefined, ok: health.ok, summary: health.summary, logs: health.logs, simulated: health.simulated });
    }
    if (action === "invoke") {
      const toolRequest = body.request ?? { toolId };
      const execution = await executeToolAction({
        dataDir,
        request: { ...toolRequest, toolId },
        demo: isStudioDemo(),
        gpuGuardUrl: state.settings.gpuGuardUrl,
        locate: { blenderPath: state.settings.blenderPath, ffmpegPath: state.settings.ffmpegPath, config: await readStoredToolConfig(dataDir) },
      });
      return NextResponse.json({
        ok: execution.ok,
        simulated: execution.simulated,
        summary: execution.summary,
        logs: execution.logs,
        outputPath: execution.outputPath ?? null,
      });
    }
    return NextResponse.json({ error: "Unknown tool action." }, { status: 400 });
  } catch (error) {
    console.error("[api/studio/tools] post failed", error);
    return NextResponse.json({ error: "The local tool action could not be completed." }, { status: 500 });
  }
}

function isToolId(value: unknown): value is LocalToolId {
  return typeof value === "string" && (LOCAL_TOOL_IDS as readonly string[]).includes(value);
}
