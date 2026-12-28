"use client";

import { FormEvent, useMemo, useState } from "react";

import type { MemoryNote, MemoryState } from "@/lib/demo/memory";

type MemoryResponse = {
  ok?: boolean;
  error?: string;
  state?: MemoryState;
  notes?: MemoryNote[];
  summary?: MemoryNote | null;
};

const EMPTY: MemoryState = { notes: [] };

export function MemoryPanel() {
  const [state, setState] = useState<MemoryState>(EMPTY);
  const [notes, setNotes] = useState<MemoryNote[]>([]);
  const [project, setProject] = useState("demo");
  const [agent, setAgent] = useState("planner");
  const [text, setText] = useState("Preview width is 640.");
  const [query, setQuery] = useState("preview");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("Session memory is empty. Write a note to start.");

  const visibleCount = useMemo(() => notes.length, [notes]);

  async function run(action: string, extra: Record<string, string> = {}) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/demo/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, state, project, agent, text, query, ...extra }),
      });
      const payload = (await response.json()) as MemoryResponse;
      if (!response.ok || payload.error) {
        throw new Error(payload.error || "Memory demo failed.");
      }
      if (payload.state) {
        setState(payload.state);
      }
      setNotes(payload.notes ?? []);
      if (action === "write") {
        setStatus("Note stored in this browser session.");
      } else if (action === "search") {
        setStatus(`Search returned ${payload.notes?.length ?? 0} note(s).`);
      } else if (action === "forget") {
        setStatus("Note hidden from default search.");
      } else if (action === "compact") {
        setStatus(payload.summary ? "Older notes folded into an extractive digest." : "Not enough notes to compact yet.");
      } else if (action === "list") {
        setStatus(`Listed ${payload.notes?.length ?? 0} visible note(s) for this project.`);
      }
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Memory demo failed.");
    } finally {
      setPending(false);
    }
  }

  function onWrite(event: FormEvent) {
    event.preventDefault();
    void run("write");
  }

  return (
    <section className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <form className="glass-card space-y-4 rounded-[1.75rem] p-6 shadow-float" onSubmit={onWrite}>
        <p className="section-label">Shared memory</p>
        <h2 className="headline text-3xl font-semibold">Write, search, forget, compact.</h2>
        <p className="text-sm leading-7 body-muted">
          Notes stay in this browser session and never leave the demo. Search is project-scoped. Forget hides a note without inventing a cloud database.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">
            Project
            <input className="mt-2 w-full rounded-full border border-ink/10 bg-white px-4 py-3 text-sm" value={project} onChange={(event) => setProject(event.target.value)} />
          </label>
          <label className="text-sm font-semibold">
            Agent
            <input className="mt-2 w-full rounded-full border border-ink/10 bg-white px-4 py-3 text-sm" value={agent} onChange={(event) => setAgent(event.target.value)} />
          </label>
        </div>
        <label className="block text-sm font-semibold">
          Note
          <textarea className="mt-2 min-h-[7rem] w-full rounded-[1.25rem] border border-ink/10 bg-white px-4 py-3 text-sm" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold">
          Search
          <input className="mt-2 w-full rounded-full border border-ink/10 bg-white px-4 py-3 text-sm" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-full bg-coral px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={pending} type="submit">
            Write note
          </button>
          <button className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={pending} type="button" onClick={() => void run("search")}>
            Search
          </button>
          <button className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={pending} type="button" onClick={() => void run("list")}>
            List project
          </button>
          <button className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={pending} type="button" onClick={() => void run("compact")}>
            Compact agent
          </button>
        </div>
        {error ? <p className="text-sm text-ember">{error}</p> : <p className="text-sm body-muted">{status}</p>}
      </form>

      <div className="glass-card rounded-[1.75rem] p-6 shadow-float">
        <div className="flex items-center justify-between gap-3">
          <h3 className="headline text-2xl font-semibold">Visible notes</h3>
          <span className="rounded-full bg-mist px-3 py-1 text-xs font-semibold text-ocean">{visibleCount} shown</span>
        </div>
        <div className="mt-4 space-y-3">
          {notes.length === 0 ? <p className="text-sm body-muted">No visible notes for this project yet.</p> : null}
          {notes.map((note) => (
            <article key={note.id} className="rounded-[1.25rem] border border-ink/10 bg-white/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ocean">
                  {note.project}/{note.agent} · {note.kind}
                </p>
                <button
                  className="rounded-full border border-ink/10 px-3 py-1 text-xs font-semibold"
                  type="button"
                  disabled={pending}
                  onClick={() => void run("forget", { id: note.id })}
                >
                  Forget
                </button>
              </div>
              <p className="mt-2 text-sm leading-6 text-ink">{note.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
