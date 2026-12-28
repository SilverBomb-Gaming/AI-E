"use client";

import { useState } from "react";

import type { PipelineStep } from "@/lib/demo/pipeline";
import { liveTraceLabel, summarizeTrace } from "@/lib/demo/traceSummary";

export function ProgressTrace({
  steps,
  badges,
  live,
}: {
  steps: PipelineStep[];
  badges: string[];
  live?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (steps.length === 0 && !live) {
    return null;
  }

  if (live) {
    return (
      <p className="mt-2 text-xs font-semibold text-[var(--color-ocean)]" aria-live="polite">
        {liveTraceLabel(steps)}
      </p>
    );
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-xs font-semibold"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {summarizeTrace(steps, badges)} {open ? "▴" : "▾"}
      </button>
      {open ? (
        <ol className="mt-2 space-y-2">
          {steps.map((step) => {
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
                  <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--color-page)] p-3 text-[11px] leading-5">
                    {JSON.stringify(step.detail, null, 2)}
                  </pre>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
