"use client";

import { useEffect, useRef, useState } from "react";

import { THEME_STORAGE_KEY, THEMES, themeById } from "@/design-system/themes";
import type { ThemeId } from "@/design-system/themes";

import { useStudio } from "./studio-context";
import { useAnchoredOverlay, useDismissOnOutside } from "./useAnchoredOverlay";

export function ThemeSwitcher() {
  const { state, dispatch } = useStudio();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuStyle = useAnchoredOverlay(open, triggerRef, { width: 268, align: "end", height: 220 });
  const current = themeById(state.themeId);

  useDismissOnOutside(open, rootRef, () => setOpen(false));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("panel") === "theme") setOpen(true);
  }, []);

  function choose(themeId: ThemeId) {
    dispatch({ type: "setTheme", themeId });
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    setOpen(false);
  }

  return (
    <div className="aie-theme" ref={rootRef} data-theme-root data-testid="theme-switcher">
      <button
        type="button"
        ref={triggerRef}
        className="aie-theme-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span
          className="aie-swatch"
          style={{ ["--swatch-bg" as string]: current.swatch.bg, ["--swatch-accent" as string]: current.swatch.accent }}
        />
        Theme
      </button>
      {open ? (
        <div className="aie-theme-menu" role="listbox" aria-label="Appearance" data-testid="theme-menu" style={menuStyle}>
          {THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              role="option"
              className="aie-theme-option"
              aria-selected={theme.id === state.themeId}
              data-testid={`theme-option-${theme.id}`}
              onClick={() => choose(theme.id)}
            >
              <span
                className="aie-swatch"
                style={{ ["--swatch-bg" as string]: theme.swatch.bg, ["--swatch-accent" as string]: theme.swatch.accent }}
              />
              <span>
                <strong>{theme.label}</strong>
                <small>{theme.description}</small>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
