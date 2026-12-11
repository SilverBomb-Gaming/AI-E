import { NextResponse } from "next/server";

import { createBot, readBots, type BotWrite } from "@/lib/studio/bots-store";
import { studioDataDir } from "@/lib/studio/data-dir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const bots = await readBots(studioDataDir());
    return NextResponse.json({ ok: true, bots });
  } catch (error) {
    console.error("[api/studio/bots] failed", error);
    return NextResponse.json({ error: "The bot roster could not be read." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { bot?: BotWrite };
    const created = await createBot(studioDataDir(), body.bot ?? {});
    if ("error" in created) return NextResponse.json({ error: created.error }, { status: 400 });
    return NextResponse.json({ ok: true, bot: created.bot, bots: created.bots });
  } catch (error) {
    console.error("[api/studio/bots] create failed", error);
    return NextResponse.json({ error: "The bot could not be created." }, { status: 500 });
  }
}
