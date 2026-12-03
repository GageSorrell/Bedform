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

/** The part of the VirtualKeyboard API the page uses. Chromium has it; the DOM typings do not. */
interface VirtualKeyboardLike extends EventTarget {
  overlaysContent: boolean;
  readonly boundingRect: DOMRectReadOnly;
}

/**
 * Tracks the on-screen keyboard: its inset from the bottom of the layout viewport, as
 * `--phone-keyboard-inset`, and whether it is shown, as `data-phone-keyboard-open` and the return
 * value. Where the VirtualKeyboard API exists (Chromium in a secure, top-level page), the keyboard
 * overlays the page instead of resizing it, and its reported geometry gives both. Elsewhere the inset is
 * how far the visual viewport stops short of the layout viewport, which detects keyboards that overlay
 * the page, as on iOS.
 */
export function useKeyboardInset(): boolean {
  const [ open, setOpen ] = useState<boolean>(false);
  useEffect(() => {
    const root: HTMLElement = document.documentElement;
    const apply = (Inset: number): void => {
      root.style.setProperty("--phone-keyboard-inset", `${Inset}px`);
      root.toggleAttribute("data-phone-keyboard-open", Inset > 0);
      setOpen(Inset > 0);
    };

    const keyboard: VirtualKeyboardLike | undefined =
      (navigator as Navigator & { readonly virtualKeyboard?: VirtualKeyboardLike }).virtualKeyboard;
    let detach: () => void;
    if (keyboard !== undefined) {
      const overlaid: boolean = keyboard.overlaysContent;
      keyboard.overlaysContent = true;
      const update = (): void => {
        const rect: DOMRectReadOnly = keyboard.boundingRect;
        apply(rect.height > 0 ? Math.max(0, Math.round(window.innerHeight - rect.top)) : 0);
      };
      update();
      keyboard.addEventListener("geometrychange", update);
      window.addEventListener("resize", update);
      detach = () => {
        keyboard.removeEventListener("geometrychange", update);
        window.removeEventListener("resize", update);
        keyboard.overlaysContent = overlaid;
      };
    } else {
      const viewport: VisualViewport | null = window.visualViewport;
      if (viewport === null) {
        return;
      }

      const update = (): void => {
        apply(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
      };
      update();
      viewport.addEventListener("resize", update);
      viewport.addEventListener("scroll", update);
      detach = () => {
        viewport.removeEventListener("resize", update);
        viewport.removeEventListener("scroll", update);
      };
    }

    return () => {
      detach();
      root.style.removeProperty("--phone-keyboard-inset");
      root.removeAttribute("data-phone-keyboard-open");
    };
  }, []);

  return open;
}
