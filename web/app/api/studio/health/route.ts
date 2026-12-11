import { NextResponse } from "next/server";

import { tokenFromEnv, tokenSource } from "@/lib/studio/local/auth";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { inspectRuntime } from "@/lib/studio/local/runtime";
import { readStudioSettings } from "@/lib/studio/local/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const [settings, runtime, source] = await Promise.all([readStudioSettings(), inspectRuntime(), tokenSource()]);
  const auth = settings.remoteAccess.enabled || tokenFromEnv() ? "bearer" : "open";
  return NextResponse.json({
    ok: true,
    service: "aie-studio",
    runtime: runtime.mode,
    auth,
    tokenSource: source,
  });
}
