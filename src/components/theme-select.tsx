"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, isTheme, THEMES, THEME_STORAGE_KEY, type Theme } from "@/lib/themes";

const themeChangeEvent = "movie-box-theme-change";

function getTheme(): Theme {
  const theme = document.documentElement.dataset.theme;
  return isTheme(theme) ? theme : DEFAULT_THEME;
}

function subscribe(listener: () => void) {
  function syncTheme(event: StorageEvent) {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    document.documentElement.dataset.theme = isTheme(event.newValue) ? event.newValue : DEFAULT_THEME;
    listener();
  }
  window.addEventListener("storage", syncTheme);
  window.addEventListener(themeChangeEvent, listener);
  return () => {
    window.removeEventListener("storage", syncTheme);
    window.removeEventListener(themeChangeEvent, listener);
  };
}

export function ThemeSelect() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => DEFAULT_THEME);

  return (
    <select
      aria-label="Colour theme"
      className="h-9 max-w-full rounded-md border border-input bg-card px-2 text-sm text-foreground"
      value={theme}
      onChange={(event) => {
        const next = event.target.value;
        if (!isTheme(next)) return;
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {
          // Switching remains available when the browser blocks storage.
        }
        window.dispatchEvent(new Event(themeChangeEvent));
      }}
    >
      {Object.entries(THEMES).map(([value, label]) => (
        <option key={value} value={value}>{label}</option>
      ))}
    </select>
  );
}
