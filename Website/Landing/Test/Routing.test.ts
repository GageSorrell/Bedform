/**
 * Pairing-code routing: manual entry and QR links normalize to one canonical code, and no static
 * route name can ever be mistaken for a code.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { ScreeningModelUrl } from "../app/_phone/Config";
import { EndCopyFor } from "../app/_phone/EndReasons";
import { NormalizeCode, TerminationReason } from "../app/_phone/Protocol";

const Root: string = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("pairing codes", () => {
  it("accepts manual entry case-insensitively, with spaces, hyphens and Crockford look-alikes", () => {
    assert.equal(NormalizeCode("1abc-def"), "1ABCDEF");
    assert.equal(NormalizeCode(" 1abc def "), "1ABCDEF");
    assert.equal(NormalizeCode("oabcdei"), "0ABCDE1");
    assert.equal(NormalizeCode("1ABCDEF"), "1ABCDEF");
  });

  it("rejects malformed codes", () => {
    for (const input of [ "", "1ABCDE", "1ABCDEFG", "ABCDEFG", "1ABCDEU", "1ABC/EF" ]) {
      assert.equal(NormalizeCode(input), undefined, input);
    }
  });

  it("can never match a static route under app/", () => {
    const routes: string[] = readdirSync(join(Root, "app"))
      .filter((Name) => statSync(join(Root, "app", Name)).isDirectory() && !Name.startsWith("[") && !Name.startsWith("_"));
    assert.ok(routes.includes("terms") && routes.includes("content-policy"));
    for (const route of [ ...routes, "terms", "content-policy", "pair", "privacy", "docs", "blog", "login" ]) {
      assert.equal(NormalizeCode(route), undefined, route);
    }
  });
});

describe("end screens", () => {
  it("has plain-language copy for every termination reason", () => {
    for (const reason of Object.values(TerminationReason)) {
      const copy = EndCopyFor(reason);
      assert.ok(copy.detail.length > 0, reason);
      assert.notEqual(copy.detail, "The session ended.", `${reason} needs specific copy`);
    }
  });
});

describe("screening model", () => {
  it("is served from the pinned nsfwjs version", () => {
    const pinned: string = JSON.parse(readFileSync(join(Root, "package.json"), "utf8")).dependencies.nsfwjs;
    assert.match(ScreeningModelUrl, new RegExp(`^/models/nsfwjs-${pinned.replace(/\./gu, "\\.")}/mobilenet_v2_mid/model\\.json$`, "u"));
  });
});
