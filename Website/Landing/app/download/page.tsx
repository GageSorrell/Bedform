import type { Metadata } from "next";

import { CompanionPath, Installers, LauncherVersion, PlatformName, ReleaseUrl } from "../_launcher/Downloads";
import type { DesktopPlatform } from "../_launcher/Platform";

export const metadata: Metadata = {
  title: "Download | Bedform",
  description: "Download the Bedform Launcher for Windows, macOS and Linux.",
};

const Platforms: readonly DesktopPlatform[] = [ "windows", "macos", "linux" ];

/** `https://bedform.dev/download`: every installer of the current Bedform Launcher. */
export default function DownloadPage() {
  return (
    <article className="landing-shell landing-document" aria-labelledby="download-title">
      <h1 id="download-title">Download</h1>
      <p>
        Bedform Launcher {LauncherVersion}. Every file is also on its{" "}
        <a href={ReleaseUrl}>GitHub release</a>.
      </p>

      {Platforms.map((Platform) => (
        <section key={Platform} aria-labelledby={`download-${Platform}`}>
          <h2 id={`download-${Platform}`}>{PlatformName[Platform]}</h2>
          <ul className="landing-download-list">
            {Installers.filter((Item) => Item.platform === Platform).map((Item) => (
              <li key={Item.file}>
                <a href={Item.url}>{Item.label}</a>
                <code>{Item.file}</code>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p>
        On a phone? <a href={CompanionPath}>Learn about the Bedform Launcher and app</a>.
      </p>
    </article>
  );
}
