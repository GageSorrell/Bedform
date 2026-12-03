/**
 * The Bedform Launcher's installers for the current version, and where they download from.
 *
 * Installers are assets of the Launcher's GitHub release, tagged `launcher-v<version>`, named as
 * Tauri bundles them with the spaces of the product name turned to dots, as GitHub stores them. The
 * version is the Launcher's own, from its package.json, so a release bump moves every link.
 */

import Launcher from "../../../../Application/Launcher/package.json";
import { Repository } from "../Repository";
import type { DesktopPlatform } from "./Platform";

/** The version of the Launcher that the site offers. */
export const LauncherVersion: string = Launcher.version;

/** The page that lists every installer. */
export const DownloadsPath = "/download" as const;

/** The page about the Launcher and the phone app. */
export const CompanionPath = "/companion" as const;

/** The GitHub release that holds the current version's installers. */
export const ReleaseUrl: string = `${Repository}/releases/tag/launcher-v${LauncherVersion}`;

/** One installer of the Launcher. */
export interface Installer {
  readonly platform: DesktopPlatform;
  /** What the installer is, for the downloads page. */
  readonly label: string;
  /** The file's name in the release. */
  readonly file: string;
  readonly url: string;
}

/** Each desktop platform's name. */
export const PlatformName: Readonly<Record<DesktopPlatform, string>> = Object.freeze({
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
});

function Asset(Platform: DesktopPlatform, Label: string, File: string): Installer {
  return {
    platform: Platform,
    label: Label,
    file: File,
    url: `${Repository}/releases/download/launcher-v${LauncherVersion}/${File}`,
  };
}

const Version: string = LauncherVersion;

/** Every installer of the current version; each platform's first is the one its visitors get. */
export const Installers: readonly Installer[] = Object.freeze([
  Asset("windows", "Installer for 64-bit Windows", `Bedform.Launcher_${Version}_x64-setup.exe`),
  Asset("windows", "Windows Installer package", `Bedform.Launcher_${Version}_x64_en-US.msi`),
  Asset("macos", "Disk image for Apple silicon and Intel Macs", `Bedform.Launcher_${Version}_universal.dmg`),
  Asset("linux", "AppImage for 64-bit Linux", `Bedform.Launcher_${Version}_amd64.AppImage`),
  Asset("linux", "Debian and Ubuntu package", `Bedform.Launcher_${Version}_amd64.deb`),
  Asset("linux", "Fedora and openSUSE package", `Bedform.Launcher-${Version}-1.x86_64.rpm`),
]);

/** The installer each desktop platform's visitors download from the hero. */
export const DefaultInstaller: Readonly<Record<DesktopPlatform, string>> = Object.freeze({
  windows: First("windows"),
  macos: First("macos"),
  linux: First("linux"),
});

function First(Platform: DesktopPlatform): string {
  const installer: Installer | undefined = Installers.find((Item) => Item.platform === Platform);
  if (installer === undefined) {
    throw new Error(`No Launcher installer for ${Platform}.`);
  }

  return installer.url;
}
