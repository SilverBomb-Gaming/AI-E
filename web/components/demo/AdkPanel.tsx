"use client";

import { FormEvent, useEffect, useState } from "react";

import { ADK_PROMPTS, type AdkSessionResult } from "@/lib/demo/adk";

type AdkResponse = {
  error?: string;
  constitution?: Record<string, string[]>;
  skills?: Array<{ name: string; description: string; context: string }>;
  result?: AdkSessionResult | Record<string, unknown>;
};

export function AdkPanel() {
  const [prompt, setPrompt] = useState<string>(ADK_PROMPTS[0]);
  const [pluginEnabled, setPluginEnabled] = useState(false);
  const [constitution, setConstitution] = useState<Record<string, string[]>>({});
  const [session, setSession] = useState<AdkSessionResult | null>(null);
  const [mcpOutput, setMcpOutput] = useState("");
  const [teamOutput, setTeamOutput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/demo/adk")
      .then(async (response) => {
        const payload = (await response.json()) as AdkResponse;
        if (!response.ok || payload.error) {
          throw new Error(payload.error || "Could not load the ADK demo.");
        }
        setConstitution(payload.constitution ?? {});
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load the ADK demo.");
      });
  }, []);

  async function post(body: Record<string, unknown>) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/demo/adk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as AdkResponse;
      if (!response.ok || payload.error) {
        throw new Error(payload.error || "ADK demo failed.");
      }
      return payload.result;
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "ADK demo failed.");
      return null;
    } finally {
      setPending(false);
    }
  }

  async function onSession(event: FormEvent) {
    event.preventDefault();
    const result = await post({ action: "session", prompt, pluginEnabled });
    if (result && "reply" in result) {
      setSession(result as AdkSessionResult);
    }
  }

  return (
    <section className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <div className="space-y-5">
        <form className="glass-card space-y-4 rounded-[1.75rem] p-6 shadow-float" onSubmit={(event) => void onSession(event)}>
          <p className="section-label">Agent Development Kit</p>
          <h2 className="headline text-3xl font-semibold">Run a mock session through the five layers.</h2>
          <p className="text-sm leading-7 body-muted">
            The public demo uses the deterministic mock backend. It loads the constitution, matches skills, applies hooks, and can delegate to an isolated subagent.
          </p>
          <div className="flex flex-wrap gap-2">
            {ADK_PROMPTS.map((item) => (
              <button
                key={item}
                className="rounded-full border border-ink/10 bg-white px-3 py-2 text-left text-xs font-semibold"
                type="button"
                onClick={() => setPrompt(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <label className="block text-sm font-semibold">
            Request
            <textarea className="mt-2 min-h-[6rem] w-full rounded-[1.25rem] border border-ink/10 bg-white px-4 py-3 text-sm" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input checked={pluginEnabled} onChange={(event) => setPluginEnabled(event.target.checked)} type="checkbox" />
            Enable example-kit plugin
          </label>
          <button className="rounded-full bg-coral px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={pending} type="submit">
            Run mock session
          </button>
        </form>

        <div className="glass-card space-y-3 rounded-[1.75rem] p-6 shadow-float">
          <h3 className="headline text-2xl font-semibold">MCP mock and agent team</h3>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
              disabled={pending}
              type="button"
              onClick={() => {
                void post({ action: "mcp", method: "tools/list" }).then((result) => {
                  if (result) setMcpOutput(JSON.stringify(result, null, 2));
                });
              }}
            >
              List mock MCP tools
            </button>
            <button
              className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
              disabled={pending}
              type="button"
              onClick={() => {
                void post({ action: "mcp", method: "tools/call", params: { name: "echo", arguments: { text: "portable demo" } } }).then((result) => {
                  if (result) setMcpOutput(JSON.stringify(result, null, 2));
                });
              }}
            >
              Call echo
            </button>
            <button
              className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
              disabled={pending}
              type="button"
              onClick={() => {
                void post({ action: "team", task: prompt }).then((result) => {
                  if (result) setTeamOutput(JSON.stringify(result, null, 2));
                });
              }}
            >
              Run agent team
            </button>
          </div>
          {mcpOutput ? <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-[1.25rem] bg-white/80 p-4 text-xs leading-6">{mcpOutput}</pre> : null}
          {teamOutput ? <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-[1.25rem] bg-white/80 p-4 text-xs leading-6">{teamOutput}</pre> : null}
          {error ? <p className="text-sm text-ember">{error}</p> : null}
        </div>
      </div>

      <div className="space-y-5">
        <div className="glass-card rounded-[1.75rem] p-6 shadow-float">
          <h3 className="headline text-2xl font-semibold">Constitution</h3>
          <div className="mt-4 space-y-3">
            {Object.entries(constitution).map(([section, rules]) => (
              <article key={section}>
                <p className="text-sm font-semibold">{section}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6 body-muted">
                  {rules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
        {session ? (
          <div className="glass-card rounded-[1.75rem] p-6 shadow-float">
            <h3 className="headline text-2xl font-semibold">Session trace</h3>
            <p className="mt-3 text-sm leading-7 text-ink">{session.reply}</p>
            <ol className="mt-4 space-y-2">
              {session.trace.map((event, index) => (
                <li key={`${event.title}-${index}`} className="rounded-[1.25rem] border border-ink/10 bg-white/80 p-3 text-sm">
                  <span className="font-semibold">{event.layer}: {event.title}.</span> {event.detail}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}
