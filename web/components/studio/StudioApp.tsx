"use client";

import { useEffect, useLayoutEffect, useReducer, useRef } from "react";

import { THEME_STORAGE_KEY, resolveTheme } from "@/design-system/themes";
import type { ChatResponse } from "@/lib/aie/spine/types";
import { authorFor, isBotId, isWorkspaceId, kindLabelFor } from "@/lib/studio/catalog";
import { localBotReply } from "@/lib/studio/replies";
import { createInitialState, studioReducer } from "@/lib/studio/reducer";
import { sheetForOverlayTarget } from "@/lib/studio/responsive";
import { applySnapshotAction, syncLiveAction, type StudioSnapshotPayload } from "@/lib/studio/snapshot-client";
import type { BotId, CaptureStatus, Job, PerformanceMode, TimelineBar } from "@/lib/studio/types";

import { AgentDock } from "./AgentDock";
import { BottomPane } from "./BottomPane";
import { HighlightOverlay } from "./HighlightOverlay";
import { Sidebar } from "./Sidebar";
import { StudioContext } from "./studio-context";
import { TopBar } from "./TopBar";
import { WatchList } from "./WatchList";
import { CommandWorkspace, ImageWorkspace, MusicWorkspace, PipelineWorkspace, VideoWorkspace } from "./Workspaces";

type QueuePayload = StudioSnapshotPayload & {
  jobs?: Job[];
  timeline?: TimelineBar[];
  performanceMode?: string;
};

async function readJson(response: Response): Promise<QueuePayload> {
  return (await response.json()) as QueuePayload;
}

function applyQueue(dispatch: (action: Parameters<typeof studioReducer>[1]) => void, data: QueuePayload) {
  if (!Array.isArray(data.jobs) || !Array.isArray(data.timeline)) return;
  dispatch({
    type: "replaceJobs",
    jobs: data.jobs,
    timeline: data.timeline,
    performanceMode: data.performanceMode === "game" ? "game" : "ai",
  });
}

async function deliver(botId: BotId, text: string, dispatch: (action: Parameters<typeof studioReducer>[1]) => void) {
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: text }],
        studio: { botId },
      }),
    });
    if (response.ok) {
      const data = (await response.json()) as ChatResponse;
      const tool = data.toolCalls?.[0];
      const extra = tool ? `\n\n${tool.name} · ${tool.result.status} · executed: no` : "";
      dispatch({
        type: "appendLine",
        botId,
        role: "assistant",
        author: authorFor(botId),
        text: `${data.reply}${extra}`,
      });
      return;
    }
  } catch {
    // The local reply below keeps the dock usable with no network.
  }
  dispatch({
    type: "appendLine",
    botId,
    role: "assistant",
    author: authorFor(botId),
    text: localBotReply(botId, text),
  });
}

async function postDecision(
  dispatch: (action: Parameters<typeof studioReducer>[1]) => void,
  body: { id: string; decision: "approved" | "revise"; note?: string; code?: string; kindLabel?: string },
) {
  try {
    const response = await fetch("/api/studio/watchlist/decision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) return;
    applyQueue(dispatch, await readJson(response));
  } catch {
    // The on-screen review still stands if the local store is unreachable.
  }
}

async function postJob(dispatch: (action: Parameters<typeof studioReducer>[1]) => void, kindLabel: string) {
  try {
    const response = await fetch("/api/studio/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kindLabel }),
    });
    if (!response.ok) return;
    applyQueue(dispatch, await readJson(response));
  } catch {
    // The optimistic queue entry remains visible.
  }
}

async function postMode(dispatch: (action: Parameters<typeof studioReducer>[1]) => void, mode: PerformanceMode) {
  try {
    const response = await fetch("/api/studio/mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    if (!response.ok) return;
    applyQueue(dispatch, await readJson(response));
  } catch {
    // The mode switch already updated the local queue.
  }
}

export function StudioApp() {
  const [state, dispatch] = useReducer(studioReducer, undefined, createInitialState);
  const seenDecisions = useRef<Map<string, CaptureStatus>>(new Map());
  const autoRefresh = useRef(state.autoRefresh);
  autoRefresh.current = state.autoRefresh;

  useLayoutEffect(() => {
    const root = document.querySelector(".aie-studio");
    const header = document.querySelector(".aie-topbar");
    if (!(root instanceof HTMLElement) || !(header instanceof HTMLElement)) return;
    const apply = () => {
      root.style.setProperty("--aie-sheet-top", `${Math.ceil(header.getBoundingClientRect().height)}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(header);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const themeParam = params.get("theme");
    if (themeParam || stored) {
      const themeId = resolveTheme(themeParam ?? stored);
      dispatch({ type: "setTheme", themeId });
      if (themeParam) window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    }
    const workspace = params.get("workspace");
    const bot = params.get("bot");
    if (isWorkspaceId(workspace)) dispatch({ type: "selectWorkspace", workspaceId: workspace });
    if (isBotId(bot)) dispatch({ type: "selectBot", botId: bot });
    const mode = params.get("mode");
    if (mode === "guide") dispatch({ type: "startGuide" });
    if (mode === "takeover") dispatch({ type: "startTakeover" });
    if (mode === "background") dispatch({ type: "startBackground" });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let sawSnapshot = false;

    async function pull(initial: boolean) {
      try {
        const response = await fetch("/api/studio/snapshot");
        if (!response.ok) return;
        const data = await readJson(response);
        if (cancelled) return;
        dispatch(initial ? applySnapshotAction(data) : syncLiveAction(data));
        sawSnapshot = true;
      } catch {
        // Deterministic catalog data is already on screen.
      }
    }

    void pull(true);
    const timer = window.setInterval(() => {
      if (!sawSnapshot || !autoRefresh.current) return;
      void pull(false);
    }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    for (const capture of state.captures) {
      const previous = seenDecisions.current.get(capture.id);
      seenDecisions.current.set(capture.id, capture.status);
      if (!previous || previous === capture.status) continue;
      if (capture.status === "approved") {
        void postDecision(dispatch, { id: capture.id, decision: "approved" });
      } else if (capture.status === "revision") {
        void postDecision(dispatch, {
          id: capture.id,
          decision: "revise",
          note: capture.note ?? "",
          code: `${capture.code}-redo`,
          kindLabel: kindLabelFor(capture.kind),
        });
      }
    }
  }, [state.captures]);

  useEffect(() => {
    const timer = window.setInterval(() => dispatch({ type: "tickClock" }), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (state.controlMode !== "guide" && state.controlMode !== "takeover") return;
    const timer = window.setInterval(() => dispatch({ type: "tickAgent" }), 2200);
    return () => window.clearInterval(timer);
  }, [state.controlMode]);

  useEffect(() => {
    if (!state.playing) return;
    const timer = window.setInterval(() => dispatch({ type: "tickPlayback" }), 1000);
    return () => window.clearInterval(timer);
  }, [state.playing]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("[data-testid='settings-drawer']")) return;
      if (state.controlMode === "guide" || state.controlMode === "takeover") {
        dispatch({ type: "takeBackControl" });
        return;
      }
      if (state.mobileSheet !== "closed") dispatch({ type: "closeMobileSheet" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.controlMode, state.mobileSheet]);

  useEffect(() => {
    const targetId = state.overlay?.targetId;
    if (!targetId) return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const next = sheetForOverlayTarget(targetId);
    if (next === "chat") {
      if (state.mobileSheet !== "chat" || state.dockCollapsed) dispatch({ type: "openMobileSheet", sheet: "chat" });
      return;
    }
    if (state.mobileSheet !== "closed") dispatch({ type: "closeMobileSheet" });
  }, [state.overlay, state.mobileSheet, state.dockCollapsed]);

  const workspace = (() => {
    switch (state.workspaceId) {
      case "command":
        return <CommandWorkspace />;
      case "video":
        return <VideoWorkspace />;
      case "music":
        return <MusicWorkspace />;
      case "image":
        return <ImageWorkspace />;
      case "pipeline":
        return <PipelineWorkspace />;
      default:
        return <WatchList />;
    }
  })();

  return (
    <StudioContext.Provider
      value={{
        state,
        dispatch,
        sendMessage: (text: string) => {
          const trimmed = text.trim();
          if (!trimmed) return;
          const botId = state.botId;
          dispatch({ type: "commitUserMessage", text: trimmed });
          void deliver(botId, trimmed, dispatch);
        },
        queueLocalJob: (kindLabel: string) => {
          dispatch({ type: "enqueueKind", kindLabel });
          void postJob(dispatch, kindLabel);
        },
        setPerformanceMode: (mode: PerformanceMode) => {
          dispatch({ type: "setPerformanceMode", mode });
          void postMode(dispatch, mode);
        },
      }}
    >
      <div
        className="aie-studio"
        data-theme={state.themeId}
        data-dock={state.dockCollapsed ? "collapsed" : "open"}
        data-bottom={state.bottomCollapsed ? "collapsed" : "open"}
        data-sheet={state.mobileSheet}
        data-runtime={state.runtimeMode}
        data-testid="studio-root"
      >
        <TopBar />
        <div className="aie-stage">
          <Sidebar />
          <main className="aie-center">{workspace}</main>
          {state.dockCollapsed ? null : <AgentDock />}
        </div>
        <BottomPane />
        {state.mobileSheet !== "closed" ? (
          <button type="button" className="aie-sheet-backdrop" aria-label="Close panel" data-testid="sheet-backdrop" onClick={() => dispatch({ type: "closeMobileSheet" })} />
        ) : null}
        {state.overlay ? (
          <HighlightOverlay overlay={state.overlay} onTakeBack={() => dispatch({ type: "takeBackControl" })} />
        ) : null}
      </div>
    </StudioContext.Provider>
  );
}
