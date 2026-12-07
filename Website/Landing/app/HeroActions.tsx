"use client";

/**
 * The hero's calls to action, which depend on the visitor's device. A desktop downloads the
 * Launcher's installer for its platform and links to every download; a phone gets the app from its
 * store (not yet live, so the button does nothing) and links to the page about the Launcher and app.
 *
 * The server cannot know the device, so it renders the desktop actions with the downloads page as
 * the fallback target. Touch screens hide the actions until the platform is known, so a phone never
 * flashes "Download" before "Get".
 */

import { AndroidIcon, AppleIcon, DownloadIcon, GitHubIcon, QuestionIcon } from "./PixelIcons";
import { CompanionPath, DownloadsPath } from "./_launcher/Downloads";
import { type DesktopPlatform, DetectPlatform, IsMobile, type Platform } from "./_launcher/Platform";
import { Repository } from "./Repository";
import { useSyncExternalStore } from "react";

/** The device never changes under a page. */
function Subscribe(): () => void
{
    return () => { };
}

function ClientPlatform(): Platform
{
    return DetectPlatform(navigator);
}

function ServerPlatform(): Platform | null
{
    return null;
}

export function HeroActions({ installers }: { readonly installers: Readonly<Record<DesktopPlatform, string>> }) {
    const platform: Platform | null = useSyncExternalStore<Platform | null>(Subscribe, ClientPlatform, ServerPlatform);
    const mobile: boolean = platform !== null && IsMobile(platform);

    let primary;
    if (platform === "ios" || platform === "android") {
        primary = (
            <button
                className="ore-button landing-primary-action"
                data-color="primary"
                data-petal-surface=""
                type="button"
                aria-label={platform === "ios" ? "Get the Bedform app from the App Store" : "Get the Bedform app from Google Play"}
            >
                {platform === "ios" ? <AppleIcon /> : <AndroidIcon />}
          Get
      </button>
        );
    } else {
        const installer: string = platform === null || platform === "unknown" ? DownloadsPath : installers[platform];
        primary = (
            <a className="ore-button landing-primary-action" data-color="primary" data-petal-surface="" href={installer}>
                <DownloadIcon />
          Download
      </a>
        );
    }

    return (
        <div className="landing-hero-actions" data-platform={platform ?? "pending"}>
            <div className="landing-actions">
                {primary}
                <a className="ore-button" data-color="secondary" data-petal-surface="" href={Repository}>
                    <GitHubIcon />
            Developer Quick-start
        </a>
            </div>
            {mobile ? (
                <a className="landing-subtle-link" href={CompanionPath}>
                    <QuestionIcon />
            Learn about the Bedform Launcher <span className="landing-subtle-arrow" aria-hidden="true">→</span>
                </a>
            ) : (
                <a className="landing-subtle-link" href={DownloadsPath}>
            View All Downloads <span className="landing-subtle-arrow" aria-hidden="true">→</span>
                </a>
            )}
        </div>
    );
}
