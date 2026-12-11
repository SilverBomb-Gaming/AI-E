"use client";

import Link from "next/link";
import { useState } from "react";

import { botPresence, displayAuthor, isPinnedBot } from "@/lib/studio/bot-model";
import { formatElapsed } from "@/lib/studio/format";

import { IconChat, IconClose, IconLogo, IconMinus, IconPanels, IconSettings, IconSquare } from "./icons";
import { SettingsDrawer } from "./SettingsDrawer";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { useStudio } from "./studio-context";

export function TopBar() {
  const { state, dispatch } = useStudio();
  const elapsed = formatElapsed(state.elapsedSec);
  const author = displayAuthor(state.botId, state.roster);
  const [settingsOpen, setSettingsOpen] = useState(false);

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    void document.documentElement.requestFullscreen();
  }

  return (
    <header className="aie-topbar">
      <div className="aie-brand">
        <span className="aie-logo">
          <IconLogo size={18} />
        </span>
        <span className="aie-brand-copy">
          <strong>AI-E Studio</strong>
          <small>by SILVERBOMB STUDIOS</small>
        </span>
      </div>
      <button
        type="button"
        className="aie-status-pill"
        data-testid="status-pill"
        aria-pressed={state.backgroundFocused}
        aria-label={`${state.backgroundLabel}. Elapsed ${elapsed}. Focus background activity.`}
        onClick={() => {
          dispatch({ type: "focusBackground" });
          if (window.matchMedia("(max-width: 1023px)").matches) {
            dispatch({ type: "openMobileSheet", sheet: "chat" });
          }
        }}
      >
        <span className="aie-mini-mark">
          <IconLogo size={11} />
        </span>
        <span className="aie-dot" data-presence="accent" />
        <span className="aie-pill-text">{state.backgroundLabel}</span>
        <span className="aie-pill-time">{elapsed}</span>
      </button>
      <div className="aie-live-pills">
        {state.roster.filter((bot) => isPinnedBot(bot.id)).map((bot) => {
          const presence = botPresence(bot);
          return (
            <span key={bot.id} className="aie-live-pill">
              <span className="aie-dot" data-presence={presence.presence} />
              <span>{bot.name}</span>
              <strong data-presence={presence.presence}>{presence.label}</strong>
            </span>
          );
        })}
      </div>
      <div className="aie-top-spacer" />
      <div className="aie-top-tools">
        <span className="aie-runtime-badge" data-runtime={state.runtimeMode} data-testid="runtime-badge">
          {state.runtimeMode === "local" ? "Local" : "Demo"}
        </span>
        <button type="button" className="aie-icon-btn" aria-label="Studio settings" data-testid="open-settings" onClick={() => setSettingsOpen(true)}>
          <IconSettings size={14} />
        </button>
        <ThemeSwitcher />
      </div>
      <div className="aie-window" aria-label="Window">
        <button
          type="button"
          aria-label={state.bottomCollapsed ? "Show job queue" : "Minimize job queue"}
          onClick={() => dispatch({ type: "toggleBottom" })}
        >
          <IconMinus size={14} />
        </button>
        <button type="button" aria-label="Maximize studio" onClick={toggleFullscreen}>
          <IconSquare size={12} />
        </button>
        <Link href="/" className="aie-close" aria-label="Close studio and return to the public demo">
          <IconClose size={14} />
        </Link>
      </div>
      <div className="aie-mobile-nav">
        <button
          type="button"
          className="aie-mobile-toggle"
          data-testid="mobile-nav-toggle"
          aria-expanded={state.mobileSheet === "nav"}
          aria-controls="studio-nav-drawer"
          onClick={() => dispatch({ type: "toggleMobileSheet", sheet: "nav" })}
        >
          <IconPanels size={16} />
          <span className="aie-mobile-toggle-copy">
            <span>Workspaces</span>
            <small>Bot Team</small>
          </span>
        </button>
        <button
          type="button"
          className="aie-mobile-toggle"
          data-testid="mobile-chat-toggle"
          aria-expanded={state.mobileSheet === "chat"}
          aria-controls="studio-chat-drawer"
          onClick={() => dispatch({ type: "toggleMobileSheet", sheet: "chat" })}
        >
          <IconChat size={16} />
          <span className="aie-mobile-toggle-copy">
            <span>Agent Chat</span>
            <small>
              {author} · {state.gpuName}
            </small>
          </span>
        </button>
        <Link href="/" className="aie-mobile-close" aria-label="Close studio and return to the public demo">
          <IconClose size={16} />
        </Link>
      </div>
      {settingsOpen ? <SettingsDrawer onClose={() => setSettingsOpen(false)} /> : null}
    </header>
  );
}
