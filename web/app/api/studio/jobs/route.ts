import { NextResponse } from "next/server";

import { backgroundActivityLabel } from "@/lib/studio/format";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { addStoredJob, presentQueue, readStudioState } from "@/lib/studio/local/state-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function queuePayload(state: Awaited<ReturnType<typeof readStudioState>>) {
  const queue = presentQueue(state);
  return {
    ok: true as const,
    performanceMode: state.performanceMode,
    backgroundLabel: backgroundActivityLabel(state.performanceMode, queue.jobs),
    jobs: queue.jobs,
    timeline: queue.timeline,
  };
}

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  return NextResponse.json(queuePayload(await readStudioState()));
}

export async function POST(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Job must be JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Job must be a JSON object." }, { status: 400 });
  }
  const source = body as Record<string, unknown>;
  const added = await addStoredJob({
    kindLabel: typeof source.kindLabel === "string" ? source.kindLabel : "",
    code: typeof source.code === "string" ? source.code : undefined,
    note: typeof source.note === "string" ? source.note : undefined,
    captureId: typeof source.captureId === "string" ? source.captureId : undefined,
  });
  if (!added.ok) {
    return NextResponse.json({ ok: false, error: added.error }, { status: 400 });
  }
  return NextResponse.json(queuePayload(added.state));
}
