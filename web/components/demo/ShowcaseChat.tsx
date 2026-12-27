"use client";

import { FormEvent, useMemo, useRef, useState } from "react";

import { emptyShowcaseSession, type PipelineStep, type ShowcaseSession, type ShowcaseTurnResult } from "@/lib/demo/pipeline";
import { SHOWCASE_CHIPS, SHOWCASE_GROUPS } from "@/lib/demo/showcase";

import { InspectorDrawer } from "./InspectorDrawer";
import { ProgressTrace } from "./ProgressTrace";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: PipelineStep[];
  badges?: string[];
  live?: boolean;
};

async function readNdjson(
  response: Response,
  onEvent: (event: { type: string; step?: PipelineStep; result?: ShowcaseTurnResult; error?: string }) => void,
) {
  if (!response.body) {
    throw new Error("The live sample returned an empty stream.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) {
        onEvent(JSON.parse(line) as { type: string; step?: PipelineStep; result?: ShowcaseTurnResult; error?: string });
      }
    }
  }
}

export function ShowcaseChat() {
  const [session, setSession] = useState<ShowcaseSession>(emptyShowcaseSession);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "This is a live sample of AI-E. Click a showcase chip or type a request. Every turn runs a deterministic local pipeline and shows the step trace.",
    },
  ]);
  const endRef = useRef<HTMLDivElement>(null);
  const chipsByGroup = useMemo(
    () => SHOWCASE_GROUPS.map((group) => ({ group, chips: SHOWCASE_CHIPS.filter((chip) => chip.group === group) })),
    [],
  );

  async function send(prompt: string) {
    const trimmed = prompt.trim();
    if (!trimmed || pending) {
      return;
    }

    const assistantId = `assistant-${Date.now()}`;
    setTurns((current) => [
      ...current,
      { id: `user-${Date.now()}`, role: "user", content: trimmed },
      { id: assistantId, role: "assistant", content: "Running the local pipeline…", steps: [], badges: [], live: true },
    ]);
    setInput("");
    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/demo/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed, session, paceMs: 70 }),
      });
      if (!response.ok) {
        throw new Error("The live sample could not complete that turn.");
      }

      await readNdjson(response, (event) => {
        if (event.type === "step" && event.step) {
          setTurns((current) =>
            current.map((turn) =>
              turn.id === assistantId ? { ...turn, steps: [...(turn.steps ?? []), event.step!], live: true } : turn,
            ),
          );
        }
        if (event.type === "error") {
          throw new Error(event.error || "The live sample could not complete that turn.");
        }
        if (event.type === "done" && event.result) {
          setSession(event.result.session);
          setTurns((current) =>
            current.map((turn) =>
              turn.id === assistantId
                ? {
                    ...turn,
                    content: event.result!.reply,
                    steps: event.result!.steps,
                    badges: event.result!.badges,
                    live: false,
                  }
                : turn,
            ),
          );
        }
      });
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The live sample could not complete that turn.");
      setTurns((current) => current.filter((turn) => turn.id !== assistantId));
    } finally {
      setPending(false);
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  return (
    <div className="relative">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm body-muted">One chat. Every working capability. Zero paid cloud APIs.</p>
        <button
          type="button"
          className="rounded-full border border-[var(--color-border)] px-4 py-2 text-sm font-semibold"
          onClick={() => setInspectorOpen(true)}
        >
          Open inspector
        </button>
      </div>

      <section className="glass-card flex min-h-[38rem] flex-col rounded-[1.75rem]">
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {turns.map((turn) => (
            <article key={turn.id} className={turn.role === "user" ? "ml-6 sm:ml-16" : "mr-2 sm:mr-10"}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-ocean)]">
                {turn.role === "user" ? "You" : "AI-E"}
              </p>
              <div
                className={`mt-2 rounded-2xl px-4 py-3 text-sm leading-6 ${
                  turn.role === "user" ? "user-bubble" : "bg-[var(--color-surface-2)]"
                }`}
              >
                <p className="whitespace-pre-wrap">{turn.content}</p>
                {turn.role === "assistant" && (turn.steps?.length || turn.live) ? (
                  <ProgressTrace steps={turn.steps ?? []} badges={turn.badges ?? []} live={turn.live} />
                ) : null}
              </div>
            </article>
          ))}
          <div ref={endRef} />
        </div>

        <div className="space-y-3 border-t border-[var(--color-border)] px-4 py-4 sm:px-6">
          <div className="space-y-3">
            {chipsByGroup.map(({ group, chips }) => (
              <div key={group}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-slate)]">{group}</p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={pending}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-left text-xs font-semibold disabled:opacity-60"
                      onClick={() => void send(chip.prompt)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <form className="flex flex-col gap-3 sm:flex-row" onSubmit={onSubmit}>
            <label className="sr-only" htmlFor="showcase-input">
              Message
            </label>
            <input
              id="showcase-input"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask AI-E to plan, recall, retrieve, or run a guarded tool"
              className="min-w-0 flex-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3 text-sm outline-none"
              disabled={pending}
            />
            <button
              type="submit"
              className="rounded-full bg-[var(--color-coral)] px-5 py-3 text-sm font-semibold text-[#06201c] disabled:opacity-60"
              disabled={pending}
            >
              Send
            </button>
          </form>
          {error ? <p className="text-sm text-[var(--color-ember)]">{error}</p> : null}
        </div>
      </section>

      <InspectorDrawer
        open={inspectorOpen}
        session={session}
        onClose={() => setInspectorOpen(false)}
        onSessionChange={setSession}
      />
    </div>
  );
}
