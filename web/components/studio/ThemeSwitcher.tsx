"use client";

import { useEffect, useState } from "react";

import { THEME_STORAGE_KEY, THEMES, themeById } from "@/design-system/themes";
import type { ThemeId } from "@/design-system/themes";

import { useStudio } from "./studio-context";

export function ThemeSwitcher() {
  const { state, dispatch } = useStudio();
  const [open, setOpen] = useState(false);
  const current = themeById(state.themeId);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("panel") === "theme") setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-theme-root]")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(themeId: ThemeId) {
    dispatch({ type: "setTheme", themeId });
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    setOpen(false);
  }

  return (
    <div className="aie-theme" data-theme-root data-testid="theme-switcher">
      <button
        type="button"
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
        <div className="aie-theme-menu" role="listbox" aria-label="Appearance">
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
