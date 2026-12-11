import { NextResponse } from "next/server";

import { expectedStudioToken, studioSessionCookie, tokensMatch } from "@/lib/studio/local/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Session must be JSON." }, { status: 400 });
  }
  const token = body && typeof body === "object" && typeof (body as { token?: unknown }).token === "string"
    ? (body as { token: string }).token.trim()
    : "";
  const expected = await expectedStudioToken();
  if (!expected || !tokensMatch(expected, token)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": studioSessionCookie(token, secure) } },
  );
}
