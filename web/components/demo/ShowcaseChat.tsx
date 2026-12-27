"use client";

import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { emptyShowcaseSession, type PipelineStep, type ShowcaseSession, type ShowcaseTurnResult } from "@/lib/demo/pipeline";
import { SHOWCASE_CHIPS, SHOWCASE_GROUPS } from "@/lib/demo/showcase";

import { InspectorDrawer } from "./InspectorDrawer";
import { ProgressTrace } from "./ProgressTrace";
import { ThemeToggle } from "./ThemeToggle";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: PipelineStep[];
  badges?: string[];
  live?: boolean;
};

const EMPTY_PILLS = SHOWCASE_CHIPS.filter((chip) =>
  ["plan-unity", "hook-rm", "knowledge-search", "memory-write", "mcp-ping", "team-review"].includes(chip.id),
);

async function readNdjson(
  response: Response,
  onEvent: (event: { type: string; step?: PipelineStep; result?: ShowcaseTurnResult; error?: string }) => void,
) {
  if (!response.body) {
    throw new Error("The chat stream was empty.");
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
  const [promptMenuOpen, setPromptMenuOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chipsByGroup = useMemo(
    () => SHOWCASE_GROUPS.map((group) => ({ group, chips: SHOWCASE_CHIPS.filter((chip) => chip.group === group) })),
    [],
  );

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) {
      return;
    }
    thread.scrollTop = thread.scrollHeight;
  }, [turns, pending]);

  useEffect(() => {
    const field = textareaRef.current;
    if (!field) {
      return;
    }
    field.style.height = "0px";
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    if (!promptMenuOpen) {
      return;
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setPromptMenuOpen(false);
      }
    }
    function onPointer(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-prompt-menu]") || target?.closest("[data-prompt-toggle]")) {
        return;
      }
      setPromptMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [promptMenuOpen]);

  function resetChat() {
    setTurns([]);
    setSession(emptyShowcaseSession());
    setInput("");
    setError(null);
    setPending(false);
    setPromptMenuOpen(false);
    setInspectorOpen(false);
  }

  async function send(prompt: string) {
    const trimmed = prompt.trim();
    if (!trimmed || pending) {
      return;
    }

    const assistantId = `assistant-${Date.now()}`;
    setTurns((current) => [
      ...current,
      { id: `user-${Date.now()}`, role: "user", content: trimmed },
      { id: assistantId, role: "assistant", content: "", steps: [], badges: [], live: true },
    ]);
    setInput("");
    setPending(true);
    setError(null);
    setPromptMenuOpen(false);

    try {
      const response = await fetch("/api/demo/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed, session, paceMs: 70 }),
      });
      if (!response.ok) {
        throw new Error("AI-E could not complete that turn.");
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
          throw new Error(event.error || "AI-E could not complete that turn.");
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
      setError(sendError instanceof Error ? sendError.message : "AI-E could not complete that turn.");
      setTurns((current) => current.filter((turn) => turn.id !== assistantId));
    } finally {
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send(input);
    }
  }

  const empty = turns.length === 0;

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
        <p className="headline text-lg font-semibold tracking-tight">AI-E</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-sm font-semibold"
            onClick={resetChat}
          >
            New chat
          </button>
          <button
            type="button"
            className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-sm font-semibold"
            onClick={() => setInspectorOpen(true)}
          >
            Inspector
          </button>
          <ThemeToggle />
        </div>
      </header>

      <div ref={threadRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-6">
          {empty ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <h1 className="headline text-4xl font-semibold">AI-E</h1>
              <p className="mt-3 max-w-xl text-sm leading-6 body-muted">
                Local-first agent runtime · bounded planning, hooks, memory & citations
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {EMPTY_PILLS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs font-semibold"
                    onClick={() => void send(chip.prompt)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {turns.map((turn) => (
                <article key={turn.id} className={turn.role === "user" ? "ml-8" : "mr-4"}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-ocean)]">
                    {turn.role === "user" ? "You" : "AI-E"}
                  </p>
                  {turn.role === "assistant" ? (
                    <ProgressTrace steps={turn.steps ?? []} badges={turn.badges ?? []} live={turn.live} />
                  ) : null}
                  {turn.content ? (
                    <div
                      className={`mt-2 rounded-2xl px-4 py-3 text-sm leading-6 ${
                        turn.role === "user" ? "user-bubble" : "bg-[var(--color-surface-2)]"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{turn.content}</p>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="relative shrink-0 border-t border-[var(--color-border)] px-4 py-3">
        {promptMenuOpen ? (
          <div data-prompt-menu className="absolute bottom-[calc(100%+0.5rem)] left-4 right-4 z-20 mx-auto max-h-72 max-w-3xl overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-float">
            {chipsByGroup.map(({ group, chips }) => (
              <div key={group} className="mb-3 last:mb-0">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-slate)]">{group}</p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={pending}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                      onClick={() => void send(chip.prompt)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <form className="mx-auto flex w-full max-w-3xl items-end gap-2" onSubmit={onSubmit}>
          <button
            type="button"
            data-prompt-toggle
            className="rounded-full border border-[var(--color-border)] px-3 py-2 text-sm font-semibold"
            aria-expanded={promptMenuOpen}
            onClick={() => setPromptMenuOpen((value) => !value)}
          >
            Prompts
          </button>
          <label className="sr-only" htmlFor="showcase-input">
            Message
          </label>
          <textarea
            id="showcase-input"
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onComposerKey}
            placeholder="Message AI-E"
            className="max-h-40 min-h-[2.75rem] min-w-0 flex-1 resize-none rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3 text-sm outline-none"
            disabled={pending}
          />
          <button
            type="submit"
            className="rounded-full bg-[var(--color-coral)] px-4 py-2 text-sm font-semibold text-[#06201c] disabled:opacity-60"
            disabled={pending}
          >
            Send
          </button>
        </form>
        {error ? <p className="mx-auto mt-2 max-w-3xl text-sm text-[var(--color-ember)]">{error}</p> : null}
      </div>

      <InspectorDrawer
        open={inspectorOpen}
        session={session}
        onClose={() => setInspectorOpen(false)}
        onSessionChange={setSession}
      />
    </div>
  );
}
