import { NextResponse } from "next/server";

import { backgroundActivityLabel } from "@/lib/studio/format";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { presentQueue, setStoredPerformanceMode } from "@/lib/studio/local/state-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Mode must be JSON." }, { status: 400 });
  }
  const mode = (body as { mode?: unknown }).mode;
  if (mode !== "ai" && mode !== "game") {
    return NextResponse.json({ ok: false, error: "Mode must be ai or game." }, { status: 400 });
  }
  const state = await setStoredPerformanceMode(mode);
  const queue = presentQueue(state);
  return NextResponse.json({
    ok: true,
    performanceMode: state.performanceMode,
    backgroundLabel: backgroundActivityLabel(state.performanceMode, queue.jobs),
    jobs: queue.jobs,
    timeline: queue.timeline,
  });
}
