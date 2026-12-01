import type { Metadata } from "next";
import type { ReactNode } from "react";

import "@bedform/ui/styles.css";
import "../../Shared/monospace.css";
import "../../Shared/site.css";
import "./landing.css";

export const metadata: Metadata = {
  title: "Bedform | The Minecraft Bedrock add-on toolkit",
  description:
    "Build Minecraft Bedrock add-ons with TypeScript, React-powered in-world interfaces, and custom physics and geometry.",
};

export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="landing-skip" href="#main-content">Skip to content</a>
        <header className="site-header landing-header">
          <div className="landing-shell landing-header-inner">
            <a className="site-brand" href="/">Bedform</a>
            <nav aria-label="Main navigation">
              <a href="/#toolkit">Toolkit</a>
              <a href="https://docs.bedform.dev">Documentation</a>
              <a href="https://blog.bedform.dev">Blog</a>
            </nav>
          </div>
        </header>
        <main className="landing-main" id="main-content" tabIndex={-1}>{children}</main>
        <footer className="landing-footer">
          <div className="landing-shell landing-footer-inner">
            <span>Bedform</span>
            <nav aria-label="Project resources">
              <a href="https://www.npmjs.com/package/bedform">npm</a>
              <a href="https://github.com/GageSorrell/Bedform">GitHub</a>
              <a href="https://blog.bedform.dev">Blog</a>
              <a href="/terms">Terms</a>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
