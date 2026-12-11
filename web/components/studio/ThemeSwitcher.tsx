"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { THEME_STORAGE_KEY, THEMES, themeById } from "@/design-system/themes";
import type { ThemeId } from "@/design-system/themes";

import { useStudio } from "./studio-context";

export function ThemeSwitcher() {
  const { state, dispatch } = useStudio();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>(undefined);
  const current = themeById(state.themeId);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(undefined);
      return;
    }
    const place = () => {
      if (window.innerWidth >= 1024) {
        setMenuStyle(undefined);
        return;
      }
      const rect = triggerRef.current?.getBoundingClientRect();
      const width = Math.min(268, Math.max(160, window.innerWidth - 16));
      const left = Math.max(8, Math.min(rect ? rect.right - width : window.innerWidth - width - 8, window.innerWidth - width - 8));
      const top = Math.min((rect?.bottom ?? 56) + 6, Math.max(8, window.innerHeight - 160));
      setMenuStyle({
        position: "fixed",
        top,
        left,
        width,
        right: "auto",
        maxHeight: Math.max(120, window.innerHeight - top - 8),
        overflow: "auto",
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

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
