"use client";

import { useState } from "react";

import { DemoChat } from "@/components/DemoChat";

import { AdkPanel } from "./AdkPanel";
import { KnowledgePanel } from "./KnowledgePanel";
import { MemoryPanel } from "./MemoryPanel";

const TABS = [
  { id: "plan", label: "Planner" },
  { id: "memory", label: "Memory" },
  { id: "knowledge", label: "Knowledge" },
  { id: "adk", label: "Agent kit" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function DemoApp() {
  const [tab, setTab] = useState<TabId>("plan");

  return (
    <div className="min-w-0 space-y-8">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Current AI-E demos">
        {TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={active}
              className={
                active
                  ? "rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white"
                  : "rounded-full border border-ink/10 bg-white/70 px-4 py-2 text-sm font-semibold text-ink"
              }
              type="button"
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "plan" ? (
        <section className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div className="space-y-5">
            <p className="section-label">Bounded planner</p>
            <h2 className="headline text-4xl font-semibold">Watch a real plan run, including the refusals.</h2>
            <p className="text-base leading-8 body-muted">
              plan_bounded_request parses a game-dev ask, applies constraint rules, and returns a review-gated plan. It never claims engine work ran.
            </p>
            <ol className="space-y-3 text-sm leading-7 text-ink/90">
              <li>1. Click a suggested prompt, or type your own request.</li>
              <li>2. Confirm the tool card shows status, steps, and Executed engine work: no.</li>
              <li>3. Try the Godot and autonomous-shipping prompts to see honest blocks.</li>
            </ol>
          </div>
          <DemoChat />
        </section>
      ) : null}
      {tab === "memory" ? <MemoryPanel /> : null}
      {tab === "knowledge" ? <KnowledgePanel /> : null}
      {tab === "adk" ? <AdkPanel /> : null}
    </div>
  );
}
