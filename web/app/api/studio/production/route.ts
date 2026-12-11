import { NextResponse } from "next/server";

import { isBotModule, type BotModule, type StudioSettings, type WatchFolder } from "@/lib/studio/bot-model";
import { studioDataDir } from "@/lib/studio/data-dir";
import { enqueueTestJob, ensureStudioLayout, productionSnapshot, pumpProduction, runConstantProduction, scanWatchFolders, updateSettings } from "@/lib/studio/production";
import { readBots } from "@/lib/studio/bots-store";
import { readStudioState } from "@/lib/studio/studio-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function payload(dataDir: string) {
  const snapshot = await productionSnapshot(dataDir);
  const state = await readStudioState(dataDir);
  const roster = await readBots(dataDir);
  return { ...snapshot, roster, threads: state.threads };
}

export async function GET() {
  try {
    const dataDir = studioDataDir();
    const state = await readStudioState(dataDir);
    await ensureStudioLayout(dataDir, state.settings.watchFolders);
    return NextResponse.json(await payload(dataDir));
  } catch (error) {
    console.error("[api/studio/production] failed", error);
    return NextResponse.json({ error: "Production status could not be read." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const dataDir = studioDataDir();
    const body = (await request.json()) as {
      action?: string;
      constantProduction?: boolean;
      performanceMode?: "ai" | "game";
      module?: string;
      settings?: Partial<StudioSettings>;
    };
    const action = body.action ?? "pump";

    if (action === "set") {
      await updateSettings(dataDir, {
        constantProduction: body.constantProduction,
        performanceMode: body.performanceMode,
      });
      if (body.constantProduction === true && body.performanceMode !== "game") {
        const current = await readStudioState(dataDir);
        if (current.settings.performanceMode !== "game") await runConstantProduction(dataDir, { limit: 1 });
      }
      return NextResponse.json(await payload(dataDir));
    }

    if (action === "settings") {
      const settings = body.settings ?? {};
      const watchFolders = Array.isArray(settings.watchFolders) ? settings.watchFolders.filter(isFolder) : undefined;
      await updateSettings(dataDir, { ...settings, watchFolders });
      const next = await readStudioState(dataDir);
      await ensureStudioLayout(dataDir, next.settings.watchFolders);
      return NextResponse.json(await payload(dataDir));
    }

    if (action === "scan") {
      await scanWatchFolders(dataDir);
      const state = await readStudioState(dataDir);
      if (state.settings.constantProduction && state.settings.performanceMode === "ai") await pumpProduction(dataDir, { limit: 1 });
      return NextResponse.json(await payload(dataDir));
    }

    if (action === "enqueue-test") {
      if (!isBotModule(body.module) || body.module === "coordinator") {
        return NextResponse.json({ error: "Choose a worker module." }, { status: 400 });
      }
      await enqueueTestJob(dataDir, body.module as BotModule);
      const state = await readStudioState(dataDir);
      if (state.settings.constantProduction && state.settings.performanceMode === "ai") await pumpProduction(dataDir, { limit: 1 });
      return NextResponse.json(await payload(dataDir));
    }

    if (action === "pump") {
      await pumpProduction(dataDir, { limit: 1 });
      return NextResponse.json(await payload(dataDir));
    }

    return NextResponse.json({ error: "Unknown production action." }, { status: 400 });
  } catch (error) {
    console.error("[api/studio/production] post failed", error);
    return NextResponse.json({ error: "Production could not be updated." }, { status: 500 });
  }
}

function isFolder(value: unknown): value is WatchFolder {
  if (!value || typeof value !== "object") return false;
  const source = value as WatchFolder;
  return typeof source.id === "string" && typeof source.path === "string" && isBotModule(source.module);
}
