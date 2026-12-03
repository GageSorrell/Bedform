/**
 * The visitor's platform as judged from real user agents, and the Launcher installers each desktop
 * platform's visitors download.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import Launcher from "../../../Application/Launcher/package.json";
import { DefaultInstaller, Installers, LauncherVersion } from "../app/_launcher/Downloads";
import { DetectPlatform, IsMobile, type Platform } from "../app/_launcher/Platform";

const Agents: readonly (readonly [ string, number, Platform ])[] = [
  [ "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", 0, "windows" ],
  [ "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 0, "macos" ],
  [ "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", 0, "linux" ],
  [ "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", 5, "ios" ],
  // iPadOS asks for the desktop site with a Mac's user agent.
  [ "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 5, "ios" ],
  [ "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", 5, "android" ],
  [ "Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 0, "unknown" ],
];

describe("DetectPlatform", () => {
  for (const [ agent, touches, expected ] of Agents) {
    it(`reads ${expected} from ${agent.slice(13, 50)}`, () => {
      assert.equal(DetectPlatform({ userAgent: agent, maxTouchPoints: touches }), expected);
    });
  }

  it("counts only phones as mobile", () => {
    assert.deepEqual(
      ([ "windows", "macos", "linux", "ios", "android", "unknown" ] as const).map(IsMobile),
      [ false, false, false, true, true, false ],
    );
  });
});

describe("Launcher downloads", () => {
  it("offer the Launcher's own version", () => {
    assert.equal(LauncherVersion, Launcher.version);
    for (const installer of Installers) {
      assert.ok(installer.file.includes(LauncherVersion), installer.file);
      assert.ok(installer.url.endsWith(`/releases/download/launcher-v${LauncherVersion}/${installer.file}`), installer.url);
    }
  });

  it("give each desktop platform its first installer", () => {
    assert.match(DefaultInstaller.windows, /_x64-setup\.exe$/);
    assert.match(DefaultInstaller.macos, /_universal\.dmg$/);
    assert.match(DefaultInstaller.linux, /\.AppImage$/);
  });
});
