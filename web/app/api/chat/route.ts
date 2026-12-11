import { NextResponse } from "next/server";

import { runSpineChat } from "@/lib/aie/spine/chat";
import { resolveChatMode } from "@/lib/aie/spine/mode";
import { SPINE_TOOLS } from "@/lib/aie/spine/tools";
import type { ChatMessage } from "@/lib/aie/spine/types";
import { isBotId } from "@/lib/studio/catalog";
import { studioDataDir } from "@/lib/studio/data-dir";
import { tryStudioOllamaReply } from "@/lib/studio/local/studio-chat";
import { handleStudioMessage } from "@/lib/studio/studio-chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_ERROR = "The demo spine could not complete that turn. Please try again.";

function normalizeMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") {
        return null;
      }
      const source = entry as Record<string, unknown>;
      const role = source.role === "assistant" ? "assistant" : source.role === "user" ? "user" : null;
      const content = typeof source.content === "string" ? source.content.trim() : "";
      if (!role || !content) {
        return null;
      }
      return { role, content } satisfies ChatMessage;
    })
    .filter((entry): entry is ChatMessage => entry !== null)
    .slice(-12);
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    mode: resolveChatMode(),
    tools: SPINE_TOOLS,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      messages?: unknown;
      studio?: { botId?: unknown; messageId?: unknown; module?: unknown };
    };
    const messages = normalizeMessages(body.messages);
    if (messages.length === 0) {
      return NextResponse.json({ error: "Send at least one chat message." }, { status: 400 });
    }

    const studioBot = typeof body.studio?.botId === "string" && isBotId(body.studio.botId) ? body.studio.botId : "";
    if (studioBot) {
      const text = messages.at(-1)?.content ?? "";
      const result = await handleStudioMessage(studioDataDir(), {
        botId: studioBot,
        text,
        messageId: typeof body.studio?.messageId === "string" ? body.studio.messageId : undefined,
        module: typeof body.studio?.module === "string" ? body.studio.module : undefined,
      });
      if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
      if (result.delegation) return NextResponse.json(result);

      if (studioBot === "coordinator" || studioBot === "team") {
        const ollamaReply = await tryStudioOllamaReply(studioBot, messages);
        if (ollamaReply) {
          return NextResponse.json({ ...result, mode: "live", reply: ollamaReply, toolCalls: [], source: "ollama" });
        }
        const spine = await runSpineChat(messages);
        return NextResponse.json({ ...result, ...spine });
      }
      return NextResponse.json({ ...result, source: result.mode === "live" ? "ollama" : "local" });
    }

    const result = await runSpineChat(messages);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[api/chat] failed", error);
    return NextResponse.json({ error: SAFE_ERROR }, { status: 500 });
  }
}
