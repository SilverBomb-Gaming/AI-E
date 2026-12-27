"use client";

import { useState } from "react";

import type { PipelineStep } from "@/lib/demo/pipeline";

export function ProgressTrace({
  steps,
  badges,
  live,
}: {
  steps: PipelineStep[];
  badges: string[];
  live?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);

  if (steps.length === 0 && !live) {
    return null;
  }

  const visible = live && steps.length < 5
    ? [
        ...steps,
        ...Array.from({ length: 5 - steps.length }, (_, index) => ({
          id: `pending-${steps.length + index + 1}`,
          index: steps.length + index + 1,
          title: [
            "Layer 3 Hook Guard",
            "Bounded Planner / Router",
            "Memory & Knowledge Retrieval",
            "Subagent / MCP Execution",
            "Verified Response",
          ][steps.length + index] ?? "Step",
          status: (index === 0 ? "running" : "pending") as PipelineStep["status"],
          durationMs: 0,
          summary: index === 0 ? "Running" : "Waiting",
          detail: null,
        })),
      ]
    : steps;

  return (
    <div className="mt-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="section-label">Progress trace</p>
        {badges.map((badge) => (
          <span key={badge} className="rounded-full border border-[var(--color-border)] px-2 py-1 text-[11px] font-semibold text-[var(--color-ink)]">
            {badge}
          </span>
        ))}
      </div>
      <ol className="mt-3 space-y-2">
        {visible.map((step) => {
          const expanded = openId === step.id;
          return (
            <li key={step.id} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <button
                type="button"
                className="flex w-full items-start justify-between gap-3 text-left"
                aria-expanded={expanded}
                onClick={() => setOpenId(expanded ? null : step.id)}
              >
                <span>
                  <span className="block text-sm font-semibold">
                    {step.index}. {step.title}
                  </span>
                  <span className="mt-1 block text-xs body-muted">{step.summary}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px] body-muted">{step.durationMs} ms</span>
                  <span className="status-pill" data-status={step.status}>
                    {step.status}
                  </span>
                </span>
              </button>
              {expanded && step.detail != null ? (
                <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--color-page)] p-3 text-[11px] leading-5">
                  {JSON.stringify(step.detail, null, 2)}
                </pre>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
