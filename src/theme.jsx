/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "./icons.jsx";

const THEME_KEY = "chatrepos_theme";
const MODES = ["system", "light", "dark"];

function readTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return MODES.includes(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function paint(mode) {
  const root = document.documentElement;
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
}

export function applyStoredTheme() {
  paint(readTheme());
}

export default function ThemeToggle({ className = "" }) {
  const [mode, setMode] = useState(readTheme);

  useEffect(() => {
    paint(mode);
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // A private browser mode may refuse storage; the in-memory theme still works.
    }
  }, [mode]);

  const nextMode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
  const label =
    mode === "system" ? "System theme" : mode === "light" ? "Light theme" : "Dark theme";
  const Icon = mode === "light" ? SunIcon : mode === "dark" ? MoonIcon : MonitorIcon;

  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      aria-label={`${label}. Switch to ${nextMode} theme.`}
      title={`${label} · click for ${nextMode}`}
      onClick={() => setMode(nextMode)}
    >
      <Icon size={17} />
    </button>
  );
}
