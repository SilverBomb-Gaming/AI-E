"use client";

import { FormEvent, useEffect, useState } from "react";

type Readiness = {
  demo?: boolean;
  ollama?: { available: boolean; detail: string; model: string | null };
  blender?: { available: boolean; detail: string };
  cycles?: { device: string; reason: string };
};

type StandinResponse = {
  ok?: boolean;
  degraded?: boolean;
  simulated?: boolean;
  summary?: string;
  error?: string;
  model?: string | null;
  plan?: unknown;
  script?: string | null;
  scriptSource?: string | null;
  videoUrl?: string | null;
  attempts?: { plan: number; script: number };
  cycles?: { device: string; reason: string };
};

export function StandinPanel() {
  const [prompt, setPrompt] = useState("two characters kick a ball, camera orbits left");
  const [seed, setSeed] = useState("1729");
  const [model, setModel] = useState("");
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [result, setResult] = useState<StandinResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/studio/stand-in")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Readiness | null) => {
        if (!cancelled && data) setReadiness(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLocalError("");
    const parsedSeed = seed.trim() === "" ? 1729 : Number(seed.trim());
    if (!Number.isInteger(parsedSeed) || parsedSeed < 0 || parsedSeed > 2147483647) {
      setLocalError("Seed must be a whole number from 0 to 2147483647.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/studio/stand-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, seed: parsedSeed, model: model.trim() || undefined }),
      });
      const data = (await response.json()) as StandinResponse;
      if (!response.ok) {
        setResult(null);
        setLocalError(data.error || data.summary || "The stand-in preview did not start.");
        return;
      }
      setResult(data);
    } catch {
      setLocalError("The stand-in request did not finish.");
    } finally {
      setBusy(false);
    }
  }

  const readinessText = describeReadiness(readiness);
  const message = localError || result?.summary || "";

  return (
    <section className="aie-panel aie-standin" data-testid="standin-panel" aria-label="Stand-in preview">
      <h2>Stand-in preview</h2>
      <p className="aie-muted" style={{ marginTop: 8 }}>
        A local model writes a shot plan, then a Blender script made of stand-in helpers. Blender renders a rough mp4 on this machine.
      </p>
      <p className="aie-muted" data-testid="standin-readiness" style={{ marginTop: 8 }}>
        {readinessText}
      </p>
      <form onSubmit={(event) => void onSubmit(event)}>
        <label className="aie-field">
          <span>Prompt</span>
          <textarea aria-label="Stand-in prompt" data-testid="standin-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
        </label>
        <label className="aie-field">
          <span>Seed</span>
          <input aria-label="Stand-in seed" inputMode="numeric" value={seed} onChange={(event) => setSeed(event.target.value)} />
        </label>
        <label className="aie-field">
          <span>Ollama model</span>
          <input aria-label="Stand-in model" placeholder="Studio Ollama model" value={model} onChange={(event) => setModel(event.target.value)} />
        </label>
        <div className="aie-inline-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="aie-btn aie-btn-primary" data-testid="standin-submit" disabled={busy || prompt.trim().length === 0}>
            {busy ? "Making stand-in…" : "Make stand-in preview"}
          </button>
        </div>
      </form>
      <p className="aie-muted" data-testid="standin-status" aria-live="polite" style={{ marginTop: 12 }}>
        {message}
      </p>
      {result?.videoUrl ? (
        <video data-testid="standin-video" src={result.videoUrl} controls playsInline />
      ) : null}
      {result?.plan ? (
        <div>
          <h2 style={{ marginTop: 16 }}>Shot plan</h2>
          <pre data-testid="standin-plan">{JSON.stringify(result.plan, null, 2)}</pre>
        </div>
      ) : null}
      {result?.script ? (
        <div>
          <h2 style={{ marginTop: 16 }}>Generated script</h2>
          <pre data-testid="standin-script">{result.script}</pre>
        </div>
      ) : null}
    </section>
  );
}

function describeReadiness(readiness: Readiness | null): string {
  if (!readiness) return "Checking Ollama and Blender.";
  const ollama = readiness.ollama?.available
    ? `Ollama is running${readiness.ollama.model ? ` · ${readiness.ollama.model}` : ""}.`
    : "Ollama is not running. A preview needs a local model.";
  const blender = readiness.blender?.available
    ? "Blender is available."
    : "Blender was not found. A plan and script can still be saved.";
  const demo = readiness.demo ? " Demo mode does not launch Blender." : "";
  const cycles = readiness.cycles ? ` ${readiness.cycles.reason}` : "";
  return `${ollama} ${blender}${demo}${cycles}`;
}
