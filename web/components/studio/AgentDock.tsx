"use client";

import { FormEvent, useEffect, useRef } from "react";

import { displayAuthor } from "@/lib/studio/bot-model";
import { formatElapsed } from "@/lib/studio/format";
import type { ControlMode, WorkspaceId } from "@/lib/studio/types";

import { IconBackground, IconClose, IconCollapse, IconGuide, IconLogo, IconSend, IconTakeover } from "./icons";
import { useStudio } from "./studio-context";
import { useStackedStudio } from "./useStackedStudio";

function GpuMeter({ value }: { value: number }) {
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, value)) / 100) * circumference;
  return (
    <svg className="aie-meter" viewBox="0 0 72 72" role="img" aria-label={`GPU utilization ${value} percent`}>
      <circle className="aie-meter-track" cx="36" cy="36" r={radius} />
      <circle className="aie-meter-value" cx="36" cy="36" r={radius} strokeDasharray={circumference} strokeDashoffset={offset} />
      <text className="aie-meter-pct" x="36" y="34" textAnchor="middle">
        {value}%
      </text>
      <text className="aie-meter-util" x="36" y="46" textAnchor="middle">
        UTIL
      </text>
    </svg>
  );
}

const DELEGATE: Partial<Record<WorkspaceId, { label: string; text: string; module: string }>> = {
  command: { label: "Delegate Job", text: "Run video pass on the newest watch-folder clip", module: "video" },
  watch: { label: "Delegate Job", text: "Run video pass on the newest watch-folder clip", module: "video" },
  video: { label: "Delegate Job", text: "Run video pass on the newest watch-folder clip", module: "video" },
  music: { label: "Delegate Job", text: "Queue a music cue from the watch folder", module: "music" },
  image: { label: "Delegate Job", text: "Queue an image still from the watch folder", module: "image" },
  pipeline: { label: "Delegate Job", text: "Review the 3D scene in the watch folder", module: "3d" },
};

const MODE_NOTE: Partial<Record<ControlMode, string>> = {
  guide: "Guide Me highlights the next control and does not commit it. Escape or Take Back Control returns the wheel to you.",
  takeover: "Take Over will approve the current capture, then log a note. Take Back Control stops the next step.",
  background: "Background keeps the caption render running. The center workspace stays with you.",
};

export function AgentDock() {
  const { state, dispatch, sendMessage } = useStudio();
  const stacked = useStackedStudio();
  const threadRef = useRef<HTMLDivElement>(null);
  const thread = state.threads[state.botId] ?? [];
  const author = displayAuthor(state.botId, state.roster);
  const delegate = DELEGATE[state.workspaceId];
  const canDelegate = state.botId === "coordinator" || state.botId === "team";
  const aiOn = state.performanceMode === "ai";
  const drawerOpen = state.mobileSheet === "chat";

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [thread.length, state.botId]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendMessage(state.composer);
  }

  return (
    <aside
      className="aie-dock"
      id="studio-chat-drawer"
      aria-label="AI-E Agent Chat"
      data-testid="chat-drawer"
      inert={stacked && !drawerOpen ? true : undefined}
    >
      <div className="aie-sheet-head">
        <div>
          <p className="aie-kicker">Agent Chat</p>
          <strong>
            {author} · {state.gpuLabel} · {state.gpuUtil}%
          </strong>
        </div>
        <button
          type="button"
          className="aie-sheet-close"
          aria-label="Close agent chat"
          data-testid="chat-drawer-close"
          onClick={() => dispatch({ type: "closeMobileSheet" })}
        >
          <IconClose size={16} />
        </button>
      </div>
      <div className="aie-dock-head">
        <div>
          <h2>AI-E Agent Chat</h2>
          <p>{author}</p>
        </div>
        <button
          type="button"
          className="aie-icon-btn"
          aria-label={stacked ? "Close agent chat" : "Collapse chat into the background status pill"}
          onClick={() => {
            if (window.matchMedia("(max-width: 1023px)").matches) {
              dispatch({ type: "closeMobileSheet" });
              return;
            }
            dispatch({ type: "setDockCollapsed", collapsed: true });
          }}
        >
          <IconCollapse size={14} />
        </button>
      </div>

      <div className="aie-gpu">
        <div>
          <p className="aie-kicker">GPU Status</p>
          <strong>{state.gpuLabel}</strong>
          <div className="aie-mode-row">
            <p className="aie-mode-caption">
              <span data-on={aiOn ? "true" : "false"}>AI MODE</span>
              <span>/</span>
              <span data-on={!aiOn ? "true" : "false"}>GAME MODE</span>
            </p>
            <button
              type="button"
              className="aie-switch"
              role="switch"
              data-on={aiOn ? "true" : "false"}
              aria-checked={aiOn}
              aria-label={aiOn ? "AI Mode" : "Game Mode"}
              data-testid="performance-mode"
              onClick={() => {
                const mode = aiOn ? "game" : "ai";
                dispatch({ type: "setPerformanceMode", mode });
                void fetch("/api/studio/production", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "set", performanceMode: mode, constantProduction: state.productionOn }),
                })
                  .then((response) => (response.ok ? response.json() : null))
                  .then((data: { roster?: typeof state.roster; pill?: string; settings?: { performanceMode?: "ai" | "game" } } | null) => {
                    if (!data) return;
                    dispatch({
                      type: "applyServer",
                      patch: { roster: data.roster, pill: data.pill },
                    });
                  })
                  .catch(() => undefined);
              }}
            >
              <span />
            </button>
          </div>
        </div>
        <GpuMeter value={state.gpuUtil} />
      </div>

      {state.backgroundFocused ? (
        <div className="aie-bg-focus" data-testid="background-focus">
          <span className="aie-dot" data-presence="accent" />
          <div>
            <strong>Background activity</strong>
            <p>
              {state.backgroundLabel} · {formatElapsed(state.elapsedSec)} · Video Bot
            </p>
          </div>
        </div>
      ) : null}

      <div className="aie-thread" ref={threadRef} data-testid="agent-thread">
        {thread.map((line) => (
          <div key={line.id} className="aie-msg-row" data-role={line.role}>
            {line.role === "assistant" ? (
              <span className="aie-avatar" title={line.author}>
                <IconLogo size={12} />
              </span>
            ) : null}
            <div className="aie-msg">{line.text}</div>
          </div>
        ))}
      </div>

      <div className="aie-modes" role="group" aria-label="Agent control mode">
        <button type="button" className="aie-mode" aria-pressed={state.controlMode === "guide"} data-testid="mode-guide" onClick={() => dispatch({ type: "startGuide" })}>
          <IconGuide size={15} />
          Guide Me
        </button>
        <button type="button" className="aie-mode" aria-pressed={state.controlMode === "takeover"} data-testid="mode-takeover" onClick={() => dispatch({ type: "startTakeover" })}>
          <IconTakeover size={15} />
          Take Over
        </button>
        <button type="button" className="aie-mode" aria-pressed={state.controlMode === "background"} data-testid="mode-background" onClick={() => dispatch({ type: "startBackground" })}>
          <IconBackground size={15} />
          Background
        </button>
      </div>
      {MODE_NOTE[state.controlMode] ? <p className="aie-mode-note">{MODE_NOTE[state.controlMode]}</p> : null}
      {canDelegate && delegate ? (
        <div className="aie-delegate">
          <button
            type="button"
            className="aie-btn"
            data-testid="delegate-job"
            onClick={() => sendMessage(delegate.text)}
          >
            {delegate.label}
          </button>
        </div>
      ) : null}

      <form className="aie-composer" data-aie-target="composer" onSubmit={onSubmit}>
        <input
          aria-label={`Message ${author}`}
          placeholder={state.botId === "coordinator" ? "Message AI-E Agent…" : `Message ${author}…`}
          value={state.composer}
          data-testid="agent-composer"
          onChange={(event) => dispatch({ type: "setComposer", value: event.target.value })}
        />
        <button type="submit" className="aie-send" aria-label="Send message">
          <IconSend size={15} />
        </button>
      </form>
    </aside>
  );
}
