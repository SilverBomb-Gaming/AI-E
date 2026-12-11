import { NextResponse } from "next/server";

import { deleteBot, updateBot, type BotWrite } from "@/lib/studio/bots-store";
import { studioDataDir } from "@/lib/studio/data-dir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: { id: string } };

export async function PUT(request: Request, context: Context) {
  try {
    const body = (await request.json()) as { bot?: BotWrite };
    const updated = await updateBot(studioDataDir(), decodeURIComponent(context.params.id), body.bot ?? {});
    if ("error" in updated) return NextResponse.json({ error: updated.error }, { status: updated.status });
    return NextResponse.json({ ok: true, bot: updated.bot, bots: updated.bots });
  } catch (error) {
    console.error("[api/studio/bots] update failed", error);
    return NextResponse.json({ error: "The bot could not be updated." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const removed = await deleteBot(studioDataDir(), decodeURIComponent(context.params.id));
    if ("error" in removed) return NextResponse.json({ error: removed.error }, { status: removed.status });
    return NextResponse.json({ ok: true, bots: removed.bots });
  } catch (error) {
    console.error("[api/studio/bots] delete failed", error);
    return NextResponse.json({ error: "The bot could not be deleted." }, { status: 500 });
  }
}
