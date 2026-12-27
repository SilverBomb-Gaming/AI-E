"use client";

import { FormEvent, useState } from "react";

import { listSkills, loadConstitution } from "@/lib/demo/adk";
import type { ShowcaseSession } from "@/lib/demo/pipeline";
import { visibleNotes } from "@/lib/demo/memory";
import { ingestDocument } from "@/lib/demo/knowledge";

export function InspectorDrawer({
  open,
  session,
  onClose,
  onSessionChange,
}: {
  open: boolean;
  session: ShowcaseSession;
  onClose: () => void;
  onSessionChange: (session: ShowcaseSession) => void;
}) {
  const [title, setTitle] = useState("Session retrieval note");
  const [body, setBody] = useState("Hybrid retrieval should keep every cited passage inside the untrusted fence.");
  const [error, setError] = useState<string | null>(null);
  const notes = visibleNotes(session.memory, "demo");
  const constitution = loadConstitution();
  const skills = listSkills(session.pluginEnabled);

  function onIngest(event: FormEvent) {
    event.preventDefault();
    try {
      const ingested = ingestDocument(session.knowledge, { title, body, project: "demo" });
      onSessionChange({ ...session, knowledge: ingested.state });
      setError(null);
    } catch (ingestError) {
      setError(ingestError instanceof Error ? ingestError.message : "Could not ingest that document.");
    }
  }

  return (
    <>
      {open ? <button type="button" className="fixed inset-0 z-30 bg-black/40 lg:hidden" aria-label="Close inspector" onClick={onClose} /> : null}
      <aside
        className={`fixed inset-y-0 right-0 z-40 w-[min(24rem,100vw)] overflow-y-auto border-l border-[var(--color-border)] bg-[var(--color-surface)] p-5 transition-transform ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="section-label">Inspector</p>
            <h2 className="headline text-2xl font-semibold">Session artifacts</h2>
          </div>
          <button type="button" className="rounded-full border border-[var(--color-border)] px-3 py-1 text-sm font-semibold" onClick={onClose}>
            Close
          </button>
        </div>

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Plugins and skills</h3>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={session.pluginEnabled}
              onChange={(event) => onSessionChange({ ...session, pluginEnabled: event.target.checked })}
            />
            Enable example-kit plugin
          </label>
          <ul className="space-y-2 text-sm body-muted">
            {skills.map((skill) => (
              <li key={skill.name}>
                {skill.name} · {skill.context}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Session memory</h3>
          {notes.length === 0 ? <p className="text-sm body-muted">No visible notes yet.</p> : null}
          {notes.map((note) => (
            <article key={note.id} className="rounded-xl border border-[var(--color-border)] p-3 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-ocean)]">
                {note.agent} · {note.kind}
              </p>
              <p className="mt-1">{note.text}</p>
            </article>
          ))}
        </section>

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Constitution</h3>
          {Object.entries(constitution).map(([section, rules]) => (
            <article key={section}>
              <p className="text-sm font-semibold">{section}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm body-muted">
                {rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        <form className="mt-6 space-y-3" onSubmit={onIngest}>
          <h3 className="text-sm font-semibold">Ingest a session document</h3>
          <input
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <textarea
            className="min-h-[6rem] w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm"
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <button type="submit" className="rounded-full bg-[var(--color-coral)] px-4 py-2 text-sm font-semibold text-[#06201c]">
            Ingest document
          </button>
          <p className="text-xs body-muted">{session.knowledge.documents.length} documents in this session.</p>
          {error ? <p className="text-sm text-[var(--color-ember)]">{error}</p> : null}
        </form>
      </aside>
    </>
  );
}
