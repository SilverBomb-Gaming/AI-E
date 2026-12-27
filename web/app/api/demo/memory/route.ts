import { NextResponse } from "next/server";

import {
  compactNotes,
  emptyMemory,
  forgetNote,
  searchNotes,
  visibleNotes,
  writeNote,
  type MemoryState,
} from "@/lib/demo/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readState(value: unknown): MemoryState {
  if (!value || typeof value !== "object" || !Array.isArray((value as MemoryState).notes)) {
    return emptyMemory();
  }
  return { notes: (value as MemoryState).notes };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: string;
      state?: unknown;
      project?: string;
      agent?: string;
      text?: string;
      query?: string;
      id?: string;
    };
    const state = readState(body.state);
    const project = String(body.project ?? "demo");

    if (body.action === "write") {
      const written = writeNote(state, { project, agent: body.agent, text: String(body.text ?? "") });
      return NextResponse.json({ ok: true, state: written.state, note: written.note, notes: visibleNotes(written.state, project) });
    }
    if (body.action === "search") {
      const notes = searchNotes(state, { project, agent: body.agent, query: String(body.query ?? "") });
      return NextResponse.json({ ok: true, state, notes });
    }
    if (body.action === "forget") {
      const next = forgetNote(state, { project, id: String(body.id ?? "") });
      return NextResponse.json({ ok: true, state: next, notes: visibleNotes(next, project) });
    }
    if (body.action === "compact") {
      const compacted = compactNotes(state, { project, agent: body.agent });
      return NextResponse.json({
        ok: true,
        state: compacted.state,
        summary: compacted.summary,
        notes: visibleNotes(compacted.state, project),
      });
    }
    if (body.action === "list") {
      return NextResponse.json({ ok: true, state, notes: visibleNotes(state, project) });
    }

    return NextResponse.json({ error: "Unknown memory action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Memory demo failed." }, { status: 400 });
  }
}
