import type { ReactNode } from "react";

import { Provider } from "@/components/provider";
import { favicon, metadata } from "@/lib/metadata";

// Load the library stylesheet through the bundler rather than with an @import in
// global.css: Tailwind rebases the url()s of an inlined stylesheet with a
// case-sensitive path comparison, which breaks when the drive letter of the
// symlinked @bedform/ui differs in case from the build's working directory.
import "@bedform/ui/styles.css";
import "../../../Website/Shared/monospace.css";
import "../global.css";

export { metadata };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href={favicon.svg} type="image/svg+xml" />
        <link rel="icon" href={favicon.ico} sizes="32x32" />
      </head>
      <body className="flex min-h-screen flex-col font-sans">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
