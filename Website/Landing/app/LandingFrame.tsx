"use client";

import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";

import { PixelCross } from "./PixelCross";

export function LandingFrame({ children }: { children: ReactNode }) {
  const [ menuOpen, setMenuOpen ] = useState(false);
  const navigationId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const mobile = window.matchMedia("(width < 48rem)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (!event.matches) {
        setMenuOpen(false);
      }
    };
    mobile.addEventListener("change", closeOnDesktop);
    return () => mobile.removeEventListener("change", closeOnDesktop);
  }, []);

  const dismissMenu = () => {
    setMenuOpen(false);
    menuButton.current?.focus({ preventScroll: true });
  };

  // Any press on the backdrop closes the menu, drags included, which never produce a click. The
  // press's own click can arrive after the backdrop has faded and reach the page beneath, so it is
  // swallowed.
  const dismissFromBackdrop = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) {
      return;
    }

    // Keeps the press from taking focus back off the menu button.
    event.preventDefault();
    dismissMenu();
    const swallow = (click: MouseEvent) => {
      click.preventDefault();
      click.stopPropagation();
      stop();
    };
    const released = () => {
      window.setTimeout(stop, 400);
    };
    const stop = () => {
      window.removeEventListener("click", swallow, true);
      window.removeEventListener("pointerup", released, true);
      window.removeEventListener("pointercancel", released, true);
    };
    window.addEventListener("click", swallow, true);
    window.addEventListener("pointerup", released, true);
    window.addEventListener("pointercancel", released, true);
  };

  return (
    <>
      <a className="landing-skip" href="#main-content" inert={menuOpen}>Skip to content</a>
      <header
        className="site-header landing-header"
        data-menu-open={menuOpen}
        onKeyDown={(event) => {
          if (menuOpen && event.key === "Escape") {
            event.preventDefault();
            dismissMenu();
          }
        }}
      >
        <div className="landing-shell landing-header-inner">
          <a className="site-brand" href="/" onClick={() => setMenuOpen(false)}>Bedform</a>
          <button
            ref={menuButton}
            className="landing-menu-toggle"
            type="button"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls={navigationId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="landing-menu-icon" aria-hidden="true">
              <span /><span /><span />
              <PixelCross className="landing-menu-close" />
            </span>
          </button>
          <div className="landing-nav-panel">
            <nav id={navigationId} aria-label="Main navigation" onClick={(event) => {
              if (event.target instanceof Element && event.target.closest("a")) {
                setMenuOpen(false);
              }
            }}>
              <a href="/#toolkit">Toolkit</a>
              <a href="https://docs.bedform.dev">Documentation</a>
              <a href="https://blog.bedform.dev">Blog</a>
              <a href="/pair">Pair phone</a>
            </nav>
          </div>
        </div>
      </header>
      <div className="landing-menu-backdrop" aria-hidden="true" onPointerDown={dismissFromBackdrop} />
      <div inert={menuOpen}>{children}</div>
    </>
  );
}
