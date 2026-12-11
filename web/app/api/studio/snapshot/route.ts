import { NextResponse } from "next/server";

import { isLlmConfigured, resolveChatMode } from "@/lib/aie/spine/mode";
import { enforceStudioAuth } from "@/lib/studio/local/route-auth";
import { loadStudioSnapshot } from "@/lib/studio/local/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await enforceStudioAuth(request);
  if (denied) return denied;
  return NextResponse.json(
    await loadStudioSnapshot({
      chatMode: resolveChatMode(),
      llmConfigured: isLlmConfigured(),
    }),
  );
}
