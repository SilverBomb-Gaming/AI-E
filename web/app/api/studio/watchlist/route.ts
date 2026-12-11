import { NextResponse } from "next/server";

import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { readStudioSettings } from "@/lib/studio/local/settings";
import { readStudioState } from "@/lib/studio/local/state-store";
import { loadWatchlist } from "@/lib/studio/local/watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const [settings, state] = await Promise.all([readStudioSettings(), readStudioState()]);
  const watch = await loadWatchlist(settings, state.decisions);
  return NextResponse.json({ ok: true, ...watch });
}
