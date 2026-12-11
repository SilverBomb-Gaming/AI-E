import { NextResponse } from "next/server";

import { studioDataDir } from "@/lib/studio/data-dir";
import { handleStudioMessage } from "@/lib/studio/studio-chat";
import { readStudioState } from "@/lib/studio/studio-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = await readStudioState(studioDataDir());
    return NextResponse.json({ ok: true, entries: state.teamChat, threads: state.threads });
  } catch (error) {
    console.error("[api/studio/team-chat] failed", error);
    return NextResponse.json({ error: "Team chat could not be read." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { text?: unknown; messageId?: unknown; module?: unknown };
    const text = typeof body.text === "string" ? body.text : "";
    const result = await handleStudioMessage(studioDataDir(), {
      botId: "team",
      text,
      messageId: typeof body.messageId === "string" ? body.messageId : undefined,
      module: typeof body.module === "string" ? body.module : undefined,
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[api/studio/team-chat] post failed", error);
    return NextResponse.json({ error: "Team chat could not be saved." }, { status: 500 });
  }
}
