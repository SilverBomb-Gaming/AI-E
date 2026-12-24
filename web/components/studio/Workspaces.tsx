"use client";

import Image from "next/image";
import { FormEvent, useState, type ReactNode } from "react";

import { SUGGESTED_PROMPTS } from "@/lib/aie/spine/prompts";
import { planBoundedRequest } from "@/lib/aie/spine/planner";
import type { BoundedPlan } from "@/lib/aie/spine/types";

import type { BotModule } from "@/lib/studio/bot-model";
import { formatJobStatus } from "@/lib/studio/format";
import type { Capture, ChatLine, Job } from "@/lib/studio/types";

import { StandinPanel } from "./StandinPanel";
import { useStudio } from "./studio-context";

function Frame({
  title,
  subtitle,
  testId,
  children,
}: {
  title: string;
  subtitle: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section className="aie-workspace" aria-label={title} data-testid={testId}>
      <header className="aie-ws-head">
        <div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="aie-ws-tools">
          <span className="aie-local-pill">Local only</span>
        </div>
      </header>
      <div className="aie-workspace-body">{children}</div>
    </section>
  );
}

export function CommandWorkspace() {
  const { state, dispatch } = useStudio();
  const [request, setRequest] = useState<string>(SUGGESTED_PROMPTS[0]);
  const [plan, setPlan] = useState<BoundedPlan | null>(null);

  function run(text: string) {
    const next = planBoundedRequest(text);
    setPlan(next);
    setRequest(text);
  }

  return (
    <Frame title="COMMAND" subtitle="Bounded plans from the local spine. Engine work stays unexecuted." testId="workspace-view-command">
      <div className="aie-panel">
        <h2>plan_bounded_request</h2>
        <p className="aie-muted" style={{ marginTop: 8 }}>
          Spine mode: {state.chatMode}. {state.chatMode === "demo" ? "No private model key is required." : "A configured model may call this same local tool from chat."}
        </p>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            run(request);
          }}
        >
          <label className="aie-field">
            <span>Request</span>
            <textarea value={request} onChange={(event) => setRequest(event.target.value)} />
          </label>
          <div className="aie-inline-actions" style={{ marginTop: 10 }}>
            <button type="submit" className="aie-btn aie-btn-primary">
              Run bounded plan
            </button>
            <button
              type="button"
              className="aie-btn"
              disabled={!plan}
              onClick={() => {
                if (!plan) return;
                dispatch({
                  type: "appendLine",
                  botId: "coordinator",
                  role: "assistant",
                  author: "AI-E Coordinator",
                  text: `${plan.summary}\nStatus ${plan.status}. Executed engine work: no.`,
                });
              }}
            >
              Send summary to coordinator
            </button>
          </div>
        </form>
        <div className="aie-chips">
          {SUGGESTED_PROMPTS.map((prompt) => (
            <button key={prompt} type="button" className="aie-chip" onClick={() => run(prompt)}>
              {prompt}
            </button>
          ))}
        </div>
        {plan ? (
          <div className="aie-plan" data-testid="command-plan">
            <span className="aie-plan-status">{plan.status}</span>
            <p>{plan.summary}</p>
            <p className="aie-muted">Executed engine work: no. Review required: yes.</p>
            <ol>
              {plan.steps.map((step) => (
                <li key={step.id}>
                  <strong>{step.title}.</strong> {step.detail}
                </li>
              ))}
            </ol>
            {plan.blockedItems.length > 0 ? (
              <ul>
                {plan.blockedItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="aie-panel">
        <h2>What this will not do</h2>
        <p className="aie-muted" style={{ marginTop: 8 }}>
          Command does not launch Unity, edit scenes, or ship a build. Unsupported engines and autonomous publish requests come back blocked, the same way the public spine does.
        </p>
      </div>
    </Frame>
  );
}

export function VideoWorkspace() {
  const { queueLocalJob, state } = useStudio();
  const jobs = state.jobs.filter((job) => job.kindLabel === "Video Render");
  return (
    <Frame title="VIDEO AUTOPILOT" subtitle="Queue a local episode render, or make a rough stand-in preview from a prompt." testId="workspace-view-video">
      <form
        className="aie-panel"
        onSubmit={(event) => {
          event.preventDefault();
          queueLocalJob("Video Render");
        }}
      >
        <h2>Render settings</h2>
        <label className="aie-field">
          <span>Resolution</span>
          <input defaultValue="3840×2160" aria-label="Resolution" />
        </label>
        <label className="aie-field">
          <span>Frame rate</span>
          <input defaultValue="59.94" aria-label="Frame rate" />
        </label>
        <label className="aie-check" style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input type="checkbox" defaultChecked />
          Burn in episode captions locally
        </label>
        <div className="aie-inline-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="aie-btn aie-btn-primary">
            Queue local render
          </button>
          <WorkerTestButton module="video" />
        </div>
      </form>
      <div className="aie-panel">
        <h2>Video jobs</h2>
        <div className="aie-stage-list">
          {jobs.map((job) => (
            <div key={job.id} className="aie-stage-row">
              <span>{job.code}</span>
              <span className="aie-status" data-status={job.status}>
                {formatJobStatus(job.status)}
              </span>
            </div>
          ))}
        </div>
      </div>
      <StandinPanel />
    </Frame>
  );
}

export function MusicWorkspace() {
  const { queueLocalJob, state } = useStudio();
  const jobs = state.jobs.filter((job) => job.kindLabel === "Audio Render");
  return (
    <Frame title="MUSIC AUTOPILOT" subtitle="Queue a local score cue. Stems never leave this machine." testId="workspace-view-music">
      <form
        className="aie-panel"
        onSubmit={(event) => {
          event.preventDefault();
          queueLocalJob("Audio Render");
        }}
      >
        <h2>Cue</h2>
        <label className="aie-field">
          <span>Name</span>
          <input defaultValue="Low string approach" aria-label="Cue name" />
        </label>
        <label className="aie-field">
          <span>Length</span>
          <input defaultValue="00:01:36" aria-label="Cue length" />
        </label>
        <div className="aie-inline-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="aie-btn aie-btn-primary">
            Queue stem
          </button>
          <WorkerTestButton module="music" />
        </div>
      </form>
      <div className="aie-panel">
        <h2>Stems</h2>
        {jobs.length === 0 ? <p className="aie-muted" style={{ marginTop: 8 }}>No audio job is queued yet.</p> : null}
        <div className="aie-stage-list">
          {jobs.map((job) => (
            <div key={job.id} className="aie-stage-row">
              <span>{job.code}</span>
              <span className="aie-status" data-status={job.status}>
                {formatJobStatus(job.status)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

export function ImageWorkspace() {
  const { queueLocalJob } = useStudio();
  return (
    <Frame title="IMAGE AUTOPILOT" subtitle="Queue a local still. The preview below is the studio capture, not a cloud generation." testId="workspace-view-image">
      <form
        className="aie-panel"
        onSubmit={(event) => {
          event.preventDefault();
          queueLocalJob("Image Render");
        }}
      >
        <h2>Still</h2>
        <label className="aie-field">
          <span>Prompt</span>
          <textarea defaultValue="Armored explorer, gothic spires, night, amber windows." />
        </label>
        <label className="aie-field">
          <span>Aspect</span>
          <input defaultValue="16:9" aria-label="Aspect" />
        </label>
        <div className="aie-inline-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="aie-btn aie-btn-primary">
            Queue still
          </button>
          <WorkerTestButton module="image" />
        </div>
      </form>
      <div className="aie-panel">
        <h2>Last local still</h2>
        <div className="aie-stage-still" style={{ marginTop: 10, minHeight: 180, borderRadius: 10, overflow: "hidden", position: "relative" }}>
          <Image src="/studio/capture-gothic-city.jpg" alt="Last local still of the gothic city capture" fill sizes="40vw" style={{ objectFit: "cover", objectPosition: "70% 40%" }} />
        </div>
      </div>
    </Frame>
  );
}

const PIPELINE_STAGES = [
  { name: "Blockout", state: "Ready" },
  { name: "Lighting", state: "Ready" },
  { name: "Babylon export", state: "Idle" },
  { name: "Playmode validation", state: "Ready" },
];

export function PipelineWorkspace() {
  const { queueLocalJob } = useStudio();
  return (
    <Frame title="3D PIPELINE" subtitle="Queue a review-gated validation pass. This does not edit Unity or Babylon scenes." testId="workspace-view-pipeline">
      <div className="aie-panel">
        <h2>Stages</h2>
        <div className="aie-stage-list">
          {PIPELINE_STAGES.map((stage) => (
            <div key={stage.name} className="aie-stage-row">
              <span>{stage.name}</span>
              <span className="aie-status" data-status={stage.state === "Idle" ? "queued" : "completed"}>
                {stage.state.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
        <div className="aie-inline-actions" style={{ marginTop: 12 }}>
          <button type="button" className="aie-btn aie-btn-primary" onClick={() => queueLocalJob("3D Pipeline")}>
            Queue validation pass
          </button>
          <WorkerTestButton module="3d" />
        </div>
      </div>
      <div className="aie-panel">
        <h2>Boundary</h2>
        <p className="aie-muted" style={{ marginTop: 8 }}>
          The pass lands in the local job queue for review. AI-E will not mutate a scene, export a prefab, or mark the build shipped from this workstation.
        </p>
      </div>
    </Frame>
  );
}

function WorkerTestButton({ module }: { module: BotModule }) {
  const { dispatch } = useStudio();
  return (
    <button
      type="button"
      className="aie-btn"
      data-testid={`worker-test-${module}`}
      onClick={() => {
        void fetch("/api/studio/production", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "enqueue-test", module }),
        })
          .then((response) => (response.ok ? response.json() : null))
          .then((data: { threads?: Record<string, ChatLine[]>; displayJobs?: Job[]; watchItems?: Capture[]; settings?: { constantProduction?: boolean }; pill?: string } | null) => {
            if (!data) return;
            dispatch({
              type: "applyServer",
              patch: {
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
    >
      Queue worker test
    </button>
  );
}
