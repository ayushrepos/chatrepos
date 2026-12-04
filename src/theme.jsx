import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const THEME_STORAGE_KEY = "chatrepos_theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export const THEME_MODES = ["system", "light", "dark"];

function systemPrefersDark() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.(DARK_QUERY).matches);
}

export function getStoredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "system" || saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage can be unavailable in strict privacy modes.
  }
  return "system";
}

export function resolveTheme(mode) {
  if (mode === "light" || mode === "dark") return mode;
  return systemPrefersDark() ? "dark" : "light";
}

export function applyTheme(mode) {
  const resolved = resolveTheme(mode);
  document.documentElement.setAttribute("data-theme-mode", mode);
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.style.colorScheme = resolved;
  return resolved;
}

export function storeTheme(mode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // The visual theme still applies for this page view.
  }
}

export function nextThemeMode(mode) {
  if (mode === "light") return "dark";
  if (mode === "dark") return "system";
  return "light";
}

export function applyStoredTheme() {
  applyTheme(getStoredTheme());
}

function subscribeSystemTheme(onChange) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getSystemTheme() {
  return systemPrefersDark() ? "dark" : "light";
}

export function useThemeMode() {
  const [mode, setMode] = useState(getStoredTheme);
  const systemTheme = useSyncExternalStore(subscribeSystemTheme, getSystemTheme, () => "light");
  const resolved = mode === "system" ? systemTheme : mode;

  useEffect(() => {
    applyTheme(mode);
    storeTheme(mode);
  }, [mode, resolved]);

  const cycleTheme = useCallback(() => {
    setMode((current) => nextThemeMode(current));
  }, []);

  return { mode, resolved, setMode, cycleTheme };
}
