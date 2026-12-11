"use client";

import { useState } from "react";

import { TIMELINE_END_MIN, TIMELINE_NOW_MIN, TIMELINE_START_MIN } from "@/lib/studio/catalog";
import { formatAxisLabel, jobSummary, shortCode } from "@/lib/studio/format";

import { useStudio } from "./studio-context";
import { WorkersPanel } from "./WorkersPanel";

const AXIS = [15, 30, 45, 60, 75, 90];
const SPAN = TIMELINE_END_MIN - TIMELINE_START_MIN;

function leftPercent(minute: number): number {
  return ((minute - TIMELINE_START_MIN) / SPAN) * 100;
}

function jobLabel(status: string): string {
  if (status === "completed") return "COMPLETED";
  if (status === "rendering") return "RENDERING";
  if (status === "failed") return "FAILED";
  return "QUEUED";
}

export function BottomPane() {
  const { state, dispatch } = useStudio();
  const summary = jobSummary(state.jobs);
  const game = state.performanceMode === "game";
  const [workersOpen, setWorkersOpen] = useState(false);
  const productionLabel = game ? "GAME MODE • PAUSED" : state.productionOn ? "Auto-Run" : "Paused";

  async function toggleProduction() {
    if (game) return;
    const next = !state.productionOn;
    dispatch({ type: "setProduction", on: next });
    try {
      const response = await fetch("/api/studio/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set", constantProduction: next, performanceMode: state.performanceMode }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        roster?: typeof state.roster;
        threads?: typeof state.threads;
        displayJobs?: typeof state.jobs;
        watchItems?: typeof state.captures;
        settings?: { constantProduction?: boolean };
        pill?: string;
      };
      dispatch({
        type: "applyServer",
        patch: {
          roster: data.roster,
          threads: data.threads,
          jobs: data.displayJobs,
          captures: data.watchItems,
          focusCaptureId: data.watchItems?.at(-1)?.id,
          productionOn: data.settings?.constantProduction,
          pill: data.pill,
        },
      });
    } catch {
      // The switch already shows the local choice.
    }
  }

  return (
    <>
      <section className="aie-bottom" aria-label="Local renders">
        <div className="aie-queue" data-testid="job-queue">
          <div className="aie-pane-head">
            <h2>
              JOB QUEUE <span>({summary.total})</span>
            </h2>
            <p className="aie-kicker">Local Renders</p>
            <div className="aie-queue-controls">
              <label className="aie-refresh">
                <span data-testid="production-label">{productionLabel}</span>
                <button
                  type="button"
                  className="aie-switch"
                  role="switch"
                  data-testid="constant-production"
                  data-on={state.productionOn && !game ? "true" : "false"}
                  aria-checked={state.productionOn && !game}
                  aria-label="Constant Production"
                  disabled={game}
                  onClick={() => void toggleProduction()}
                >
                  <span />
                </button>
              </label>
              <button type="button" className="aie-btn" data-testid="open-workers" onClick={() => setWorkersOpen(true)}>
                Workers
              </button>
              <label className="aie-refresh">
                Auto-refresh
                <button
                  type="button"
                  className="aie-switch"
                  role="switch"
                  data-on={state.autoRefresh ? "true" : "false"}
                  aria-checked={state.autoRefresh}
                  aria-label="Auto-refresh job queue"
                  onClick={() => dispatch({ type: "toggleAutoRefresh" })}
                >
                  <span />
                </button>
              </label>
            </div>
          </div>
          <div className="aie-jobs">
            {state.jobs.map((job) => (
              <button key={job.id} type="button" className="aie-job" title={job.note} data-testid={`job-${job.id}`} onClick={() => dispatch({ type: "focusJob", jobId: job.id })}>
                <span
                  className="aie-thumb"
                  style={{ backgroundImage: "url(/studio/capture-gothic-city.jpg)", backgroundPosition: job.frame }}
                />
                <span className="aie-job-copy">
                  <strong>{job.code}</strong>
                  <small>{job.kindLabel}</small>
                </span>
                <span className="aie-status" data-status={job.status}>
                  {jobLabel(job.status)}
                </span>
                <span className="aie-bar" data-status={job.status} aria-hidden="true">
                  <span style={{ width: `${job.status === "queued" ? 100 : job.progress}%` }} />
                </span>
                <span className="aie-pct">{job.progress}%</span>
              </button>
            ))}
          </div>
        </div>
        <div className="aie-timeline" data-testid="render-timeline">
          <div className="aie-pane-head">
            <h2>RENDER TIMELINE</h2>
            <span className="aie-local-pill" style={{ marginLeft: "auto" }}>
              Today
            </span>
          </div>
          <div className="aie-tl-scroll">
          <div className="aie-tl-chart">
            <div className="aie-axis">
              {AXIS.map((minute) => (
                <span key={minute}>{formatAxisLabel(minute)}</span>
              ))}
            </div>
            <div className="aie-lanes">
              {state.timeline.map((bar) => {
                const width = Math.max(4, (bar.dur / SPAN) * 100);
                return (
                  <div
                    key={bar.id}
                    className="aie-tl-bar"
                    data-status={bar.status}
                    style={{ left: `${leftPercent(bar.start)}%`, width: `${width}%`, top: 8 + bar.lane * 28 }}
                  >
                    {shortCode(bar.code)}
                  </div>
                );
              })}
              <div className="aie-now" style={{ left: `${leftPercent(TIMELINE_NOW_MIN)}%` }}>
                <span>{formatAxisLabel(TIMELINE_NOW_MIN)}</span>
              </div>
            </div>
          </div>
          </div>
        </div>
      </section>
      <footer className="aie-footer">
        <span>Local render engine · {state.gpuLabel}</span>
        <span className="aie-footer-stats">
          <span>{summary.total} JOBS</span>
          <span className="aie-foot-ok">{summary.completed} COMPLETED</span>
          <span className="aie-foot-queue">{summary.queued} QUEUED</span>
        </span>
      </footer>
      {workersOpen ? (
        <WorkersPanel
          workspaceId={state.workspaceId}
          onClose={() => setWorkersOpen(false)}
          onUpdated={() => {
            void fetch("/api/studio/production")
              .then((response) => response.json())
              .then((data: { roster?: typeof state.roster; threads?: typeof state.threads; displayJobs?: typeof state.jobs; watchItems?: typeof state.captures; settings?: { constantProduction?: boolean }; pill?: string }) => {
                dispatch({
                  type: "applyServer",
                  patch: {
                    roster: data.roster,
                    threads: data.threads,
                    jobs: data.displayJobs,
                    captures: data.watchItems,
                    productionOn: data.settings?.constantProduction,
                    pill: data.pill,
                    focusCaptureId: data.watchItems?.at(-1)?.id,
                  },
                });
              })
              .catch(() => undefined);
          }}
        />
      ) : null}
    </>
  );
}
