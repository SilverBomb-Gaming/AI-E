"use client";

import { FormEvent, useEffect, useState } from "react";

import type { KnowledgeRecipe } from "@/lib/demo/corpus";
import type { KnowledgeHit, KnowledgeState } from "@/lib/demo/knowledge";

type KnowledgeResponse = {
  error?: string;
  state?: KnowledgeState;
  hits?: KnowledgeHit[];
  fence?: string;
  recipes?: KnowledgeRecipe[];
  stats?: { documents: number; chunks: number; recipes: number };
};

export function KnowledgePanel() {
  const [state, setState] = useState<KnowledgeState | null>(null);
  const [query, setQuery] = useState("untrusted citation fence");
  const [title, setTitle] = useState("Session retrieval note");
  const [body, setBody] = useState("Hybrid retrieval should keep every cited passage inside the untrusted fence.");
  const [hits, setHits] = useState<KnowledgeHit[]>([]);
  const [fence, setFence] = useState("");
  const [recipes, setRecipes] = useState<KnowledgeRecipe[]>([]);
  const [stats, setStats] = useState({ documents: 0, chunks: 0, recipes: 0 });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("Search the sample corpus or ingest a session document.");

  useEffect(() => {
    void fetch("/api/demo/knowledge")
      .then(async (response) => {
        const payload = (await response.json()) as KnowledgeResponse;
        if (!response.ok || payload.error) {
          throw new Error(payload.error || "Could not load the sample corpus.");
        }
        setState(payload.state ?? null);
        setStats(payload.stats ?? { documents: 0, chunks: 0, recipes: 0 });
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load the sample corpus.");
      });
  }, []);

  async function run(action: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/demo/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, state, query, title, body, project: "demo" }),
      });
      const payload = (await response.json()) as KnowledgeResponse;
      if (!response.ok || payload.error) {
        throw new Error(payload.error || "Knowledge demo failed.");
      }
      if (payload.state) {
        setState(payload.state);
      }
      if (payload.stats) {
        setStats(payload.stats);
      }
      if (action === "search") {
        setHits(payload.hits ?? []);
        setFence(payload.fence ?? "");
        setStatus(`Search returned ${payload.hits?.length ?? 0} cited passage(s).`);
      }
      if (action === "recipes") {
        setRecipes(payload.recipes ?? []);
        setStatus(`Recipe search returned ${payload.recipes?.length ?? 0} match(es).`);
      }
      if (action === "ingest") {
        setStatus("Document ingested into this browser session. Search again to retrieve it.");
      }
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "Knowledge demo failed.");
    } finally {
      setPending(false);
    }
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    void run("search");
  }

  return (
    <section className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="min-w-0 space-y-5">
        <form className="glass-card space-y-4 rounded-[1.75rem] p-6 shadow-float" onSubmit={onSearch}>
          <p className="section-label">Knowledge retrieval</p>
          <h2 className="headline text-3xl font-semibold">Hybrid search with cited, fenced passages.</h2>
          <p className="text-sm leading-7 body-muted">
            The sample corpus covers the planner, memory, knowledge layer, and ADK. Search fuses BM25 with a hashing vector, then reranks by token overlap.
          </p>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ocean">
            {stats.documents} documents · {stats.chunks} chunks · {stats.recipes} recipes
          </p>
          <label className="block text-sm font-semibold">
            Query
            <input className="mt-2 w-full rounded-full border border-ink/10 bg-white px-4 py-3 text-sm" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-full bg-coral px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={pending || !state} type="submit">
              Search corpus
            </button>
            <button className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={pending} type="button" onClick={() => void run("recipes")}>
              Search recipes
            </button>
          </div>
        </form>

        <form
          className="glass-card space-y-4 rounded-[1.75rem] p-6 shadow-float"
          onSubmit={(event) => {
            event.preventDefault();
            void run("ingest");
          }}
        >
          <h3 className="headline text-2xl font-semibold">Ingest a session document</h3>
          <label className="block text-sm font-semibold">
            Title
            <input className="mt-2 w-full rounded-full border border-ink/10 bg-white px-4 py-3 text-sm" value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="block text-sm font-semibold">
            Body
            <textarea className="mt-2 min-h-[7rem] w-full rounded-[1.25rem] border border-ink/10 bg-white px-4 py-3 text-sm" value={body} onChange={(event) => setBody(event.target.value)} />
          </label>
          <button className="rounded-full border border-ink/10 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={pending || !state} type="submit">
            Ingest into this session
          </button>
          {error ? <p className="text-sm text-ember">{error}</p> : <p className="text-sm body-muted">{status}</p>}
        </form>
      </div>

      <div className="min-w-0 space-y-5">
        <div className="glass-card min-w-0 rounded-[1.75rem] p-6 shadow-float">
          <h3 className="headline text-2xl font-semibold">Ranked citations</h3>
          <div className="mt-4 space-y-3">
            {hits.length === 0 ? <p className="text-sm body-muted">Run a search to see ranked passages.</p> : null}
            {hits.map((hit) => (
              <article key={hit.id} className="min-w-0 rounded-[1.25rem] border border-ink/10 bg-white/80 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ocean">
                  {hit.title} / {hit.heading}
                </p>
                <p className="mt-2 break-words text-sm leading-6 text-ink">{hit.text}</p>
                <p className="mt-2 text-xs body-muted">score {hit.score.toFixed(3)} · bm25 {hit.bm25.toFixed(3)} · vector {hit.vector.toFixed(3)}</p>
              </article>
            ))}
          </div>
        </div>
        {fence ? (
          <pre className="glass-card max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-[1.75rem] p-6 text-xs leading-6 text-ink shadow-float">{fence}</pre>
        ) : null}
        {recipes.length > 0 ? (
          <div className="glass-card rounded-[1.75rem] p-6 shadow-float">
            <h3 className="headline text-2xl font-semibold">Recipes</h3>
            <div className="mt-4 space-y-3">
              {recipes.map((recipe) => (
                <article key={recipe.id} className="rounded-[1.25rem] border border-ink/10 bg-white/80 p-4">
                  <p className="font-semibold">{recipe.title}</p>
                  <p className="mt-1 text-xs body-muted">Trigger: {recipe.trigger}</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6">
                    {recipe.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
