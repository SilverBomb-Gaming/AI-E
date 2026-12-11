import { NextResponse } from "next/server";

import { tokenSource } from "@/lib/studio/local/auth";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { inspectRuntime } from "@/lib/studio/local/runtime";
import { resolveStudioDataDir } from "@/lib/studio/local/paths";
import { readStudioSettings, settingsView } from "@/lib/studio/local/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const settings = await readStudioSettings();
  const runtime = await inspectRuntime(settings);
  return NextResponse.json({
    ok: true,
    ...runtime,
    settings: settingsView(settings, await tokenSource()),
    dataDir: resolveStudioDataDir(),
  });
}
