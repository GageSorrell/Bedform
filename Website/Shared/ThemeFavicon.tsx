"use client";

import { useSyncExternalStore } from "react";

import darkIcon from "../../Application/Launcher/Host/icons/icon-dark.ico";
import lightIcon from "../../Application/Launcher/Host/icons/icon.ico";

const DarkScheme = "(prefers-color-scheme: dark)";

function subscribe(onChange: () => void): () => void {
  const preference = window.matchMedia(DarkScheme);
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}

function prefersDark(): boolean {
  return window.matchMedia(DarkScheme).matches;
}

function serverPrefersDark(): boolean {
  return false;
}

export function ThemeFavicon() {
  const dark = useSyncExternalStore(subscribe, prefersDark, serverPrefersDark);
  const href = dark ? darkIcon.src : lightIcon.src;

  return <link key={href} rel="icon" href={href} type="image/x-icon" sizes="any" />;
}
