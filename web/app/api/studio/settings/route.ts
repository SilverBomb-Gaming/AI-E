import { NextResponse } from "next/server";

import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { ensureRemoteToken, tokenSource } from "@/lib/studio/local/auth";
import { readStudioSettings, settingsView, validateStudioSettings, writeStudioSettings } from "@/lib/studio/local/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  const settings = await readStudioSettings();
  return NextResponse.json({
    ok: true,
    settings: settingsView(settings, await tokenSource()),
  });
}

export async function PUT(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Settings must be JSON." }, { status: 400 });
  }
  const validated = validateStudioSettings(body);
  if (!validated.ok) {
    return NextResponse.json({ ok: false, error: validated.error }, { status: 400 });
  }
  await writeStudioSettings(validated.value);
  await ensureRemoteToken(validated.value.remoteAccess.enabled);
  const settings = await readStudioSettings();
  return NextResponse.json({
    ok: true,
    settings: settingsView(settings, await tokenSource()),
  });
}
