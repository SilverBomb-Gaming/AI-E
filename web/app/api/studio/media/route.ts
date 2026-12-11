import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { NextResponse } from "next/server";

import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { readStudioSettings } from "@/lib/studio/local/settings";
import { contentTypeFor, resolveWatchMedia } from "@/lib/studio/local/watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function webStream(stream: ReturnType<typeof createReadStream>): ReadableStream {
  return Readable.toWeb(stream) as ReadableStream;
}

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const settings = await readStudioSettings();
  const resolved = await resolveWatchMedia(id, settings.watchFolders);
  if (!resolved) {
    return NextResponse.json({ ok: false, error: "Media not found." }, { status: 404 });
  }

  const info = await stat(resolved.filePath);
  const contentType = contentTypeFor(resolved.ext);
  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range.trim());
    const start = match ? Number(match[1]) : Number.NaN;
    const end = match && match[2] ? Number(match[2]) : info.size - 1;
    if (!match || !Number.isFinite(start) || start < 0 || start >= info.size || end < start || end >= info.size) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }
    const stream = createReadStream(resolved.filePath, { start, end });
    return new NextResponse(webStream(stream), {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(end - start + 1),
        "Content-Range": `bytes ${start}-${end}/${info.size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const stream = createReadStream(resolved.filePath);
  return new NextResponse(webStream(stream), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(info.size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
