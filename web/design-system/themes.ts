export const THEME_STORAGE_KEY = "aie-studio-theme";

export const REQUIRED_TOKENS = [
  "--aie-bg",
  "--aie-bg-elevated",
  "--aie-bg-sunken",
  "--aie-text",
  "--aie-text-muted",
  "--aie-accent",
  "--aie-accent-soft",
  "--aie-accent-glow",
  "--aie-on-accent",
  "--aie-success",
  "--aie-danger",
  "--aie-border",
  "--aie-border-width",
  "--aie-font-sans",
  "--aie-font-mono",
  "--aie-radius-md",
] as const;

export type ThemeId = "pro-studio" | "precision-minimal" | "silverbomb-flagship";

export type ThemePreset = {
  id: ThemeId;
  label: string;
  description: string;
  swatch: {
    bg: string;
    elevated: string;
    accent: string;
    text: string;
  };
};

export const DEFAULT_THEME_ID: ThemeId = "pro-studio";

export const THEMES: readonly ThemePreset[] = [
  {
    id: "pro-studio",
    label: "Pro Studio Workstation",
    description: "Deep matte charcoal, warm amber accents, and refined silver text.",
    swatch: {
      bg: "#141519",
      elevated: "#1B1D23",
      accent: "#E59A2B",
      text: "#E7E5E0",
    },
  },
  {
    id: "precision-minimal",
    label: "Precision Minimal",
    description: "Obsidian field with cyan-blue precision accents.",
    swatch: {
      bg: "#0C0F14",
      elevated: "#131820",
      accent: "#3CB4FF",
      text: "#E7EEF6",
    },
  },
  {
    id: "silverbomb-flagship",
    label: "SilverBomb Flagship",
    description: "Gunmetal panels with crimson-orange flagship accents.",
    swatch: {
      bg: "#141618",
      elevated: "#1C1F22",
      accent: "#E4572E",
      text: "#F3EDE8",
    },
  },
] as const;

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function resolveTheme(value: string | null | undefined): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME_ID;
}

export function themeById(id: ThemeId): ThemePreset {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}
