"use client";

import { useEffect, useState } from "react";

type ThemeName = "dark" | "light";

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeName>("dark");

  useEffect(() => {
    const stored = window.localStorage.getItem("aie-demo-theme");
    const next = stored === "light" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
  }, []);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("aie-demo-theme", next);
  }

  return (
    <button
      type="button"
      className="rounded-full border border-[var(--color-border)] px-3 py-2 text-sm font-semibold"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
    >
      {theme === "dark" ? "Light" : "Dark"}
    </button>
  );
}
