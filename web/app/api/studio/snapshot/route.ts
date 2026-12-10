import { NextResponse } from "next/server";

import { isLlmConfigured, resolveChatMode } from "@/lib/aie/spine/mode";
import { buildStudioSnapshot } from "@/lib/studio/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    buildStudioSnapshot({
      chatMode: resolveChatMode(),
      llmConfigured: isLlmConfigured(),
    }),
  );
}
