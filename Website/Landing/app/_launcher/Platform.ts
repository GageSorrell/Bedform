/**
 * Which device a visitor is on, as far as the Bedform Launcher and app care: a desktop the Launcher
 * installs on, or a phone the app installs on.
 */

/** Desktops the Launcher has an installer for. */
export type DesktopPlatform = "windows" | "macos" | "linux";

/** Phones the app is meant for, each with its own store. */
export type MobilePlatform = "ios" | "android";

/** A visitor's platform; "unknown" when it is neither, or before it is known. */
export type Platform = DesktopPlatform | MobilePlatform | "unknown";

/** What the browser tells about its device: a subset of `Navigator`. */
export interface Client {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}

/** Whether a platform gets the app rather than the Launcher. */
export function IsMobile(Value: Platform): Value is MobilePlatform {
  return Value === "ios" || Value === "android";
}

/** The visitor's platform, judged from the browser's user agent. */
export function DetectPlatform(Browser: Client): Platform {
  const agent: string = Browser.userAgent;
  // Android's user agent names Linux too, so it is checked first.
  if (/Android/i.test(agent)) {
    return "android";
  }

  if (/iPhone|iPad|iPod/.test(agent)) {
    return "ios";
  }

  if (/Macintosh|Mac OS X/.test(agent)) {
    // iPadOS asks for desktop sites as a Mac; only its touch screen tells it apart.
    return Browser.maxTouchPoints > 1 ? "ios" : "macos";
  }

  if (/Windows/.test(agent)) {
    return "windows";
  }

  // ChromeOS runs neither the Launcher nor, from the web, the app.
  if (/CrOS/.test(agent)) {
    return "unknown";
  }

  if (/Linux|X11/.test(agent)) {
    return "linux";
  }

  return "unknown";
}
