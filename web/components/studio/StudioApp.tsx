"use client";

import { useEffect, useReducer } from "react";

import { THEME_STORAGE_KEY, resolveTheme } from "@/design-system/themes";
import { authorFor, isBotId, isWorkspaceId } from "@/lib/studio/catalog";
import { localBotReply } from "@/lib/studio/replies";
import { createInitialState, studioReducer } from "@/lib/studio/reducer";
import type { BotId } from "@/lib/studio/types";
import type { ChatResponse } from "@/lib/aie/spine/types";

import { AgentDock } from "./AgentDock";
import { BottomPane } from "./BottomPane";
import { HighlightOverlay } from "./HighlightOverlay";
import { Sidebar } from "./Sidebar";
import { StudioContext } from "./studio-context";
import { TopBar } from "./TopBar";
import { WatchList } from "./WatchList";
import { CommandWorkspace, ImageWorkspace, MusicWorkspace, PipelineWorkspace, VideoWorkspace } from "./Workspaces";

async function deliver(botId: BotId, text: string, dispatch: (action: Parameters<typeof studioReducer>[1]) => void) {
  if (botId === "coordinator" || botId === "team") {
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "user", content: text }] }),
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
  }
  dispatch({
    type: "appendLine",
    botId,
    role: "assistant",
    author: authorFor(botId),
    text: localBotReply(botId, text),
  });
}

export function StudioApp() {
  const [state, dispatch] = useReducer(studioReducer, undefined, createInitialState);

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

    let cancelled = false;
    void fetch("/api/studio/snapshot")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("snapshot"))))
      .then((data: { chatMode?: string }) => {
        if (cancelled) return;
        dispatch({ type: "applySnapshot", chatMode: data.chatMode === "live" ? "live" : "demo" });
      })
      .catch(() => {
        // Deterministic catalog data is already on screen.
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
      if (event.key === "Escape" && (state.controlMode === "guide" || state.controlMode === "takeover")) {
        dispatch({ type: "takeBackControl" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.controlMode]);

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
      }}
    >
      <div
        className="aie-studio"
        data-theme={state.themeId}
        data-dock={state.dockCollapsed ? "collapsed" : "open"}
        data-bottom={state.bottomCollapsed ? "collapsed" : "open"}
        data-testid="studio-root"
      >
        <TopBar />
        <div className="aie-stage">
          <Sidebar />
          <main className="aie-center">{workspace}</main>
          {state.dockCollapsed ? null : <AgentDock />}
        </div>
        <BottomPane />
        {state.overlay ? (
          <HighlightOverlay overlay={state.overlay} onTakeBack={() => dispatch({ type: "takeBackControl" })} />
        ) : null}
      </div>
    </StudioContext.Provider>
  );
}
