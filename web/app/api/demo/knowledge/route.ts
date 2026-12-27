import { NextResponse } from "next/server";

import { corpusStats, emptyKnowledge, ingestDocument, searchKnowledge, searchRecipes, type KnowledgeState } from "@/lib/demo/knowledge";
import type { KnowledgeDocument } from "@/lib/demo/corpus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readState(value: unknown): KnowledgeState {
  if (!value || typeof value !== "object" || !Array.isArray((value as KnowledgeState).documents)) {
    return emptyKnowledge();
  }
  return { documents: (value as KnowledgeState).documents as KnowledgeDocument[] };
}

export async function GET() {
  const state = emptyKnowledge();
  return NextResponse.json({ ok: true, state, stats: corpusStats(state) });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: string;
      state?: unknown;
      query?: string;
      title?: string;
      body?: string;
      project?: string;
    };
    const state = readState(body.state);
    const project = String(body.project ?? "demo");

    if (body.action === "search") {
      const result = searchKnowledge(state, { query: String(body.query ?? ""), project });
      return NextResponse.json({ ok: true, state, ...result, stats: corpusStats(state) });
    }
    if (body.action === "ingest") {
      const ingested = ingestDocument(state, {
        title: String(body.title ?? ""),
        body: String(body.body ?? ""),
        project,
      });
      return NextResponse.json({
        ok: true,
        state: ingested.state,
        document: ingested.document,
        stats: corpusStats(ingested.state),
      });
    }
    if (body.action === "recipes") {
      return NextResponse.json({ ok: true, recipes: searchRecipes(String(body.query ?? ""), project) });
    }

    return NextResponse.json({ error: "Unknown knowledge action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Knowledge demo failed." }, { status: 400 });
  }
}
