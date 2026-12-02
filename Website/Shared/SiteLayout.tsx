import type { ReactNode } from "react";

import "@bedform/ui/styles.css";

import "./monospace.css";
import "./site.css";

import { ThemeFavicon } from "./ThemeFavicon";

export function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <ThemeFavicon />
      </head>
      <body>
        <header className="site-header">
          <a className="site-brand" href="https://bedform.dev">
            Bedform
          </a>
          <nav aria-label="Bedform sites">
            <a href="https://docs.bedform.dev">Documentation</a>
            <a href="https://blog.bedform.dev">Blog</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
