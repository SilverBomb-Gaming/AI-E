"use client";

import Link from "next/link";

import { formatElapsed } from "@/lib/studio/format";
import { topBots } from "@/lib/studio/reducer";

import { IconClose, IconLogo, IconMinus, IconSquare } from "./icons";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { useStudio } from "./studio-context";

export function TopBar() {
  const { state, dispatch } = useStudio();
  const elapsed = formatElapsed(state.elapsedSec);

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
        onClick={() => dispatch({ type: "focusBackground" })}
      >
        <span className="aie-mini-mark">
          <IconLogo size={11} />
        </span>
        <span className="aie-dot" data-presence="accent" />
        <span className="aie-pill-text">{state.backgroundLabel}</span>
        <span className="aie-pill-time">{elapsed}</span>
      </button>
      <div className="aie-live-pills">
        {topBots().map((bot) => (
          <span key={bot.id} className="aie-live-pill">
            <span className="aie-dot" data-presence={bot.presence} />
            <span>{bot.label}</span>
            <strong data-presence={bot.presence}>{bot.presenceLabel}</strong>
          </span>
        ))}
      </div>
      <div className="aie-top-spacer" />
      <ThemeSwitcher />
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
    </header>
  );
}
