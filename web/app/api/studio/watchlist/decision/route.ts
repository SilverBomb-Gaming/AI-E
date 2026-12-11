import { NextResponse } from "next/server";

import { backgroundActivityLabel } from "@/lib/studio/format";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { presentQueue, saveStoredDecision } from "@/lib/studio/local/state-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Decision must be JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Decision must be a JSON object." }, { status: 400 });
  }
  const source = body as Record<string, unknown>;
  const id = typeof source.id === "string" ? source.id.trim() : "";
  const decision = source.decision === "approved" || source.decision === "revise" ? source.decision : null;
  if (!decision) {
    return NextResponse.json({ ok: false, error: "Decision must be approved or revise." }, { status: 400 });
  }
  const saved = await saveStoredDecision({
    id,
    decision,
    note: typeof source.note === "string" ? source.note : undefined,
    code: typeof source.code === "string" ? source.code : undefined,
    kindLabel: typeof source.kindLabel === "string" ? source.kindLabel : undefined,
  });
  if (!saved.ok) {
    return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
  }
  const queue = presentQueue(saved.state);
  return NextResponse.json({
    ok: true,
    performanceMode: saved.state.performanceMode,
    backgroundLabel: backgroundActivityLabel(saved.state.performanceMode, queue.jobs),
    decisions: saved.state.decisions,
    jobs: queue.jobs,
    timeline: queue.timeline,
  });
}
