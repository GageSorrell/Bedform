import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "@bedform/ui/styles.css";
import "../../Shared/monospace.css";
import "../../Shared/site.css";
import "./landing.css";

import { ThemeFavicon } from "../../Shared/ThemeFavicon";
import { ContentPolicyPath } from "./content-policy/PolicyCopy";
import { LandingFrame } from "./LandingFrame";

const HeaderColor = "#121412";

export const viewport: Viewport = {
  themeColor: HeaderColor,
};

export const metadata: Metadata = {
  title: "Bedform | The Minecraft Bedrock add-on toolkit",
  description:
    "Build Minecraft Bedrock add-ons with TypeScript, React-powered in-world interfaces, and custom physics and geometry.",
};

export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <ThemeFavicon />
      </head>
      <body>
        <LandingFrame>
          <main className="landing-main" id="main-content" tabIndex={-1}>{children}</main>
          <footer className="landing-footer">
            <div className="landing-shell landing-footer-inner">
              <span>Bedform</span>
              <nav aria-label="Project resources">
                <a href="https://www.npmjs.com/package/bedform">npm</a>
                <a href="https://github.com/GageSorrell/Bedform">GitHub</a>
                <a href="https://blog.bedform.dev">Blog</a>
                <a href="/terms">Terms</a>
                <a href={ContentPolicyPath}>Content Policy</a>
              </nav>
            </div>
          </footer>
        </LandingFrame>
      </body>
    </html>
  );
}
