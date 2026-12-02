"use client";

/**
 * React bindings for the phone input page.
 */

import { useEffect, useState, useSyncExternalStore } from "react";

import type { Countdown } from "./Session";
import type { PhoneSession, SessionView } from "./Session";

/** Subscribes to a session's view. */
export function useSessionView(Session: PhoneSession): SessionView {
  return useSyncExternalStore(
    (Listener) => Session.Subscribe(Listener),
    () => Session.View,
    () => Session.View,
  );
}

/** Milliseconds left on a countdown, re-rendered four times a second; null when it has no time. */
export function useRemaining(Value: Countdown | { readonly deadline: number } | undefined): number | null | undefined {
  const until: number | null | undefined = Value === undefined
    ? undefined
    : "deadline" in Value ? Value.deadline : Value.until;
  const [ now, setNow ] = useState<number>(() => Date.now());
  useEffect(() => {
    if (typeof until !== "number") {
      return;
    }

    setNow(Date.now());
    const interval: number = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [ until ]);

  if (until === undefined || until === null) {
    return until;
  }

  return Math.max(0, until - now);
}

/** `m:ss`. */
export function FormatRemaining(Milliseconds: number): string {
  const seconds: number = Math.ceil(Milliseconds / 1_000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Tracks the keyboard inset and whether the visual viewport is occluded, so the control strip
 * stays reachable on browsers that overlay the page with the on-screen keyboard.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport: VisualViewport | null = window.visualViewport;
    if (viewport === null) {
      return;
    }

    const root: HTMLElement = document.documentElement;
    const update = (): void => {
      const inset: number = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      root.style.setProperty("--phone-keyboard-inset", `${inset}px`);
      root.toggleAttribute("data-phone-keyboard-open", inset > 0);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--phone-keyboard-inset");
      root.removeAttribute("data-phone-keyboard-open");
    };
  }, []);
}
