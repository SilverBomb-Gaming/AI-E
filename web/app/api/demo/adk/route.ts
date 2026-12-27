import { NextResponse } from "next/server";

import { ADK_PROMPTS, listSkills, loadConstitution, runAdkSession, runAgentTeam, runMockMcp } from "@/lib/demo/adk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    constitution: loadConstitution(),
    skills: listSkills(false),
    prompts: ADK_PROMPTS,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: string;
      prompt?: string;
      pluginEnabled?: boolean;
      method?: string;
      params?: Record<string, unknown>;
      task?: string;
    };

    if (body.action === "session") {
      return NextResponse.json({
        ok: true,
        result: runAdkSession({ prompt: String(body.prompt ?? ""), pluginEnabled: Boolean(body.pluginEnabled) }),
      });
    }
    if (body.action === "mcp") {
      return NextResponse.json({
        ok: true,
        result: runMockMcp({ method: String(body.method ?? "ping"), params: body.params }),
      });
    }
    if (body.action === "team") {
      return NextResponse.json({ ok: true, result: runAgentTeam(String(body.task ?? body.prompt ?? "")) });
    }

    return NextResponse.json({ error: "Unknown ADK action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "ADK demo failed." }, { status: 400 });
  }
}
