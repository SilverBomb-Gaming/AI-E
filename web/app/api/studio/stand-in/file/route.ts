import { readFile, stat } from "node:fs/promises";

import { NextResponse } from "next/server";

import { studioDataDir } from "@/lib/studio/data-dir";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { resolveStandinOutput, STANDIN_OUTPUTS } from "@/lib/studio/standin/launch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 40 * 1024 * 1024;

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const job = url.searchParams.get("job") ?? "";
  const name = url.searchParams.get("name") ?? "";
  const filePath = resolveStandinOutput(studioDataDir(), job, name);
  if (!filePath) return NextResponse.json({ error: "That stand-in file is not available." }, { status: 404 });
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size <= 0 || info.size > MAX_BYTES) {
      return NextResponse.json({ error: "That stand-in file is not available." }, { status: 404 });
    }
    const bytes = new Uint8Array(await readFile(filePath));
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": STANDIN_OUTPUTS[name] ?? "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "That stand-in file is not available." }, { status: 404 });
  }
}
