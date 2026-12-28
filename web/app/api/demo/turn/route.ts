import { emptyKnowledge } from "@/lib/demo/knowledge";
import { emptyMemory } from "@/lib/demo/memory";
import { emptyShowcaseSession, runShowcaseTurn, type ShowcaseSession } from "@/lib/demo/pipeline";
import { listSkills, loadConstitution } from "@/lib/demo/adk";
import { SHOWCASE_CHIPS } from "@/lib/demo/showcase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readSession(value: unknown): ShowcaseSession {
  const fallback = emptyShowcaseSession();
  if (!value || typeof value !== "object") {
    return fallback;
  }
  const source = value as Partial<ShowcaseSession>;
  return {
    memory: source.memory && Array.isArray(source.memory.notes) ? source.memory : emptyMemory(),
    knowledge:
      source.knowledge && Array.isArray(source.knowledge.documents) ? source.knowledge : emptyKnowledge(),
    pluginEnabled: Boolean(source.pluginEnabled),
  };
}

export async function GET() {
  return Response.json({
    ok: true,
    constitution: loadConstitution(),
    skills: listSkills(false),
    chips: SHOWCASE_CHIPS,
  });
}

export async function POST(request: Request) {
  const encoder = new TextEncoder();

  try {
    const body = (await request.json()) as {
      prompt?: string;
      session?: unknown;
      paceMs?: number;
    };
    const prompt = String(body.prompt ?? "");
    const session = readSession(body.session);
    const paceMs = Number.isFinite(body.paceMs) ? Math.max(0, Math.min(Number(body.paceMs), 200)) : 70;

    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: unknown) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          const result = await runShowcaseTurn(
            { prompt, session },
            {
              paceMs,
              onStep: (step) => send({ type: "step", step }),
            },
          );
          send({ type: "done", result });
        } catch (error) {
          send({ type: "error", error: error instanceof Error ? error.message : "The live sample could not complete that turn." });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "The live sample could not complete that turn." },
      { status: 400 },
    );
  }
}
