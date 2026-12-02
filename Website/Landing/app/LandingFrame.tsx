"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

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
            <span className="landing-menu-icon" aria-hidden="true"><span /><span /><span /></span>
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
              <a href="/#pair">Pair phone</a>
            </nav>
          </div>
        </div>
      </header>
      <div className="landing-menu-backdrop" aria-hidden="true" onClick={dismissMenu} />
      <div inert={menuOpen}>{children}</div>
    </>
  );
}
