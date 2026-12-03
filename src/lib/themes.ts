export const THEMES = {
  legacy: "Legacy",
  "midnight-cinema": "Midnight Cinema",
  "vhs-neon": "VHS Neon",
  criterion: "Criterion",
  industrial: "Industrial",
  technicolor: "Technicolor",
  "video-nasty": "Video Nasty",
} as const;

export type Theme = keyof typeof THEMES;
export const DEFAULT_THEME: Theme = "legacy";
export const THEME_STORAGE_KEY = "movie-box-theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && Object.hasOwn(THEMES, value);
}

// A synchronous head script applies the saved palette before the first paint.
export const themeBootstrap = `try {
  const theme = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
  if (${JSON.stringify(Object.keys(THEMES))}.includes(theme)) {
    document.documentElement.dataset.theme = theme;
  }
} catch {}`;
