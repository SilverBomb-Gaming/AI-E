import { NextResponse } from "next/server";

import { studioDataDir } from "@/lib/studio/data-dir";
import { collectWorkerStatus } from "@/lib/studio/worker-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await collectWorkerStatus(studioDataDir());
    return NextResponse.json(status);
  } catch (error) {
    console.error("[api/studio/workers] failed", error);
    return NextResponse.json({ error: "Worker status could not be read." }, { status: 500 });
  }
}
