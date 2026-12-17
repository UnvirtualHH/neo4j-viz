import { createSignal } from "solid-js";

export type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "neo4j-viz-theme";
const media = window.matchMedia?.("(prefers-color-scheme: dark)");

function readMode(): ThemeMode {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

// Plain variables next to the signals: in Solid 2 a signal read right after
// its setter still returns the old value, and the class must change at once.
let mode = readMode();
let systemDark = media?.matches ?? false;
const resolve = () => mode === "dark" || (mode === "system" && systemDark);

const [themeMode, setThemeModeSignal] = createSignal<ThemeMode>(mode);
const [isDark, setIsDark] = createSignal(resolve());

function apply() {
  const dark = resolve();
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  setIsDark(dark);
}

export function setThemeMode(next: ThemeMode) {
  mode = next;
  if (next === "system") localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, next);
  setThemeModeSignal(next);
  apply();
}

media?.addEventListener("change", (event) => {
  systemDark = event.matches;
  apply();
});

// Runs on import, before the first render, so the page does not flash.
apply();

export { isDark, themeMode };
