/**
 * Pure unit tests of the protocol validators and helpers, gateway address parsing, the keyed
 * digests and the adaptive idle model.
 *
 * @module @bedform/phone-input-relay/Test/Unit.test
 *
 * @file      Unit.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals, assertMatch, assertNotEquals, assertThrows } from "jsr:@std/assert@1.0.19";
import { CanonicalAddress } from "../Source/Address.ts";
import { Digester, NewToken, SecureRandom } from "../Source/Crypto.ts";
import { Advance, BudgetSize, Close, Deadline, Heartbeat, InitialIdle, MissedHeartbeats, ParseIdle, Pause, RecordInput, Refill, Reopen, Unpause } from "../Source/Idle.ts";
import {
    BdsTerminationReasons,
    CanonicalAddonId,
    Ceiling,
    ChunkCount,
    ChunkSize,
    CodePattern,
    EffectiveTiming,
    GenerateCode,
    GenerateProof,
    IsAllowedKey,
    IsBase64OfLength,
    Limit,
    NormalizeCode,
    ParseBdsFrame,
    ParsePhoneFrame,
    SanitizeDisplayText,
    TerminationReason,
    type Timing
} from "../Source/Protocol.ts";

const Defaults: Timing = EffectiveTiming(undefined)!;

Deno.test("codes: generated codes match the pattern, start with a digit, and normalize case-insensitively", () =>
{
    for (let Index = 0; Index < 2_000; Index++)
    {
        const code = GenerateCode(SecureRandom);
        assertMatch(code, CodePattern);
        assertMatch(code[0]!, /[0-9]/u);
    }

    assertEquals(NormalizeCode("4abc-def"), "4ABCDEF");
    assertEquals(NormalizeCode(" 4o1l iab "), "40111AB");
    assertEquals(NormalizeCode("Aabcdef"), undefined);
    assertEquals(NormalizeCode("4ABCDEU"), undefined);
    assertEquals(NormalizeCode("4ABCDE"), undefined);
    assertEquals(NormalizeCode("4".repeat(40)), undefined);
    // No code can equal a static route of the page, because every route starts with a letter.
    for (const route of [ "terms", "content-policy", "phone", "lookup", "decline" ])
    {
        assertEquals(NormalizeCode(route), undefined);
    }

    for (let Index = 0; Index < 200; Index++)
    {
        assertMatch(GenerateProof(SecureRandom), /^[0-9]{4}$/u);
    }
});

Deno.test("timing: add-on values shorten but never extend, and invalid values are refused", () =>
{
    assertEquals(Defaults, Ceiling);
    const shorter = EffectiveTiming({ lifetimeMs: 60_000, disconnectGraceMs: 0, idleInitialMs: 30_000 })!;
    assertEquals(shorter.lifetimeMs, 60_000);
    assertEquals(shorter.disconnectGraceMs, 0);
    assertEquals(shorter.idleInitialMs, 30_000);
    assertEquals(EffectiveTiming({ lifetimeMs: 10 * Ceiling.lifetimeMs })?.lifetimeMs, Ceiling.lifetimeMs);
    assertEquals(EffectiveTiming({ idleMaxMs: 60_000 })?.idleInitialMs, 60_000);
    for (const bad of [ { lifetimeMs: -1 }, { lifetimeMs: 1.5 }, { lifetimeMs: 999 }, { approvalWindowMs: 0 }, { codeLifetimeMs: Number.NaN } ])
    {
        assertEquals(EffectiveTiming(bad), undefined, JSON.stringify(bad));
    }
});

Deno.test("display text, add-on IDs and keys are sanitized or refused", () =>
{
    assertEquals(SanitizeDisplayText("  Skin\u0000 for​ the\nstatue ", 80), "Skin for the statue");
    assertEquals(SanitizeDisplayText("\u0007  ", 80), undefined);
    assertEquals(SanitizeDisplayText("x".repeat(81), 80), undefined);
    assertEquals(CanonicalAddonId(" Bedform:Canvas "), "bedform:canvas");
    assertEquals(CanonicalAddonId("-bad"), undefined);
    assertEquals(CanonicalAddonId("a|b"), undefined);
    assertEquals(CanonicalAddonId("a".repeat(65)), undefined);

    assert(IsAllowedKey("Enter", false, false, false));
    assert(!IsAllowedKey("C", true, false, false));
    assert(IsAllowedKey("C", true, false, true));
    assert(!IsAllowedKey("c", true, false, true));
    assert(!IsAllowedKey("A", false, false, true));
    assert(!IsAllowedKey("Meta", false, false, true));
});

Deno.test("frames: strict shapes, versions, sizes and termination reasons", () =>
{
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "claim", v: 1, code: "4ABCDEF" })).ok, true);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "claim", v: 2, code: "4ABCDEF" })), { ok: false, error: "unsupported_version" });
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "claim", v: 1, code: "4ABCDEF", extra: 1 })).ok, false);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "text", seq: 0, text: "x" })).ok, false);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "text", seq: 1, text: "x".repeat(Limit.TextMaxLength + 1) })).ok, false);
    assertEquals(ParsePhoneFrame("[]").ok, false);
    assertEquals(ParsePhoneFrame("{").ok, false);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "unknown" })).ok, false);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "upload_start", upload: "short", mediaType: "image/png", width: 1, height: 1, byteLength: 1, sha256: "0".repeat(64), chunkBytes: 1024 })).ok, false);
    assertEquals(ParsePhoneFrame(JSON.stringify({ type: "chunk", upload: "upload-0001", index: 0, data: "A".repeat(Limit.PhoneFrameMaxBytes) })).ok, false);

    assertEquals(ParseBdsFrame(JSON.stringify({ type: "ping" })).ok, true);
    assertEquals(ParseBdsFrame(JSON.stringify({ type: "ping", x: 1 })).ok, false);
    assertEquals(ParseBdsFrame(JSON.stringify({ type: "terminate", session: crypto.randomUUID(), reason: "player_died" })).ok, true);
    assertEquals(ParseBdsFrame(JSON.stringify({ type: "terminate", session: crypto.randomUUID(), reason: "operator_revoked" })).ok, false);
    assertEquals(ParseBdsFrame(JSON.stringify({ type: "ack", session: "not-a-uuid", seq: 1, changed: true })).ok, false);
    assertEquals(ParseBdsFrame("x".repeat(Limit.BdsFrameMaxBytes + 1)).ok, false);

    assert(Object.isFrozen(TerminationReason));
    for (const reason of BdsTerminationReasons)
    {
        assert((Object.values(TerminationReason) as string[]).includes(reason));
    }
});

Deno.test("chunks: counts, sizes and exact base64 lengths keep every BDS message under its cap", () =>
{
    assertEquals(ChunkCount(Limit.ImageMaxBytes, Limit.ImageChunkMaxBytes), 140);
    assertEquals(ChunkSize(40_000, 15_000, 2), 10_000);
    assertEquals(ChunkSize(40_000, 15_000, 0), 15_000);
    assert(IsBase64OfLength(btoa("ab"), 2));
    assert(!IsBase64OfLength(btoa("ab"), 3));
    assert(!IsBase64OfLength("YWI", 2));
    assert(!IsBase64OfLength("YW=I", 2));
    const frame = JSON.stringify({ type: "chunk", session: crypto.randomUUID(), upload: "u".repeat(64), index: 139, data: "A".repeat(Math.ceil(Limit.ImageChunkMaxBytes / 3) * 4) });
    assert(new TextEncoder().encode(frame).byteLength <= Limit.BdsMessageMaxBytes);
});

Deno.test("addresses: one canonical IPv4 or IPv6 address, keyed by IPv4 or /64", () =>
{
    assertEquals(CanonicalAddress("203.0.113.10")?.key, "203.0.113.10");
    assertEquals(CanonicalAddress("::ffff:198.51.100.7"), { family: 4, address: "198.51.100.7", key: "198.51.100.7" });
    assertEquals(CanonicalAddress("2001:DB8:0:0:1::1"), { family: 6, address: "2001:db8::1:0:0:1", key: "2001:db8::/64" });
    assertEquals(CanonicalAddress("2001:db8::abcd:1")?.key, CanonicalAddress("2001:db8:0:0:ffff::2")?.key);
    assertNotEquals(CanonicalAddress("2001:db8:0:1::1")?.key, CanonicalAddress("2001:db8:0:2::1")?.key);
    for (const bad of [ null, undefined, "", "1.2.3.4, 5.6.7.8", "1.2.3", "256.1.1.1", "01.2.3.4", "2001:db8::1%eth0", "::1::2", "example.com" ])
    {
        assertEquals(CanonicalAddress(bad), undefined, String(bad));
    }
});

Deno.test("digests: keyed digests depend on the secret and every part; tokens are 43 characters", async () =>
{
    assertThrows(() => new Digester(new Uint8Array(31)));
    const one = new Digester(new Uint8Array(32).fill(1));
    const two = new Digester(new Uint8Array(32).fill(2));
    assertNotEquals(await one.Keyed("code", "4ABCDEF"), await two.Keyed("code", "4ABCDEF"));
    assertNotEquals(await one.Keyed("player", "a", "bc"), await one.Keyed("player", "ab", "c"));
    assertEquals(await one.Keyed("code", "4ABCDEF"), await one.Keyed("code", "4ABCDEF"));
    assertMatch(NewToken(SecureRandom), /^[A-Za-z0-9_-]{43}$/u);
});

Deno.test("idle: the budget grows logarithmically to its cap and burns at the mode's rate", () =>
{
    const start = 1_000_000;
    assertEquals(BudgetSize(120_000, 600_000, 0), 120_000);
    assertEquals(BudgetSize(120_000, 600_000, 1), 180_000);
    assertEquals(BudgetSize(120_000, 600_000, 3), 240_000);
    assertEquals(BudgetSize(120_000, 600_000, 1_000_000), 600_000);

    const idle = InitialIdle(start, Defaults);
    assertEquals(Deadline(idle), start + 120_000);
    const hidden = Heartbeat(idle, start, false, false);
    assertEquals(Deadline(hidden), start + 40_000);
    const picker = Heartbeat(idle, start, true, true);
    assertEquals(Deadline(picker), start + 120_000);
    // A picker gets real speed for its allowance, then the hidden rate.
    const shortPicker = Heartbeat(InitialIdle(start, { ...Defaults, pickerAllowanceMs: 30_000 }), start, true, true);
    assertEquals(Deadline(shortPicker), start + 30_000 + 30_000);

    const grown = RecordInput(Advance(idle, start + 60_000), start + 60_000);
    assertEquals(grown.size, 180_000);
    assertEquals(grown.remaining, 180_000);
    const refilled = Refill(Advance(grown, start + 120_000), start + 120_000);
    assertEquals(refilled.size, 180_000);
    assertEquals(refilled.remaining, 180_000);
});

Deno.test("idle: missed heartbeats, closed pages, pauses and parsing", () =>
{
    const start = 1_000_000;
    const idle = InitialIdle(start, Defaults);
    // Silent for 50 s: 15 s at real speed, then 35 s at three times.
    const missed = MissedHeartbeats(idle, start, start + 50_000);
    assertEquals(missed.mode, "hidden");
    assertEquals(missed.remaining, 120_000 - 15_000 - 105_000);
    assertEquals(MissedHeartbeats(idle, start, start + 10_000), idle);
    assertEquals(MissedHeartbeats(Heartbeat(idle, start, true, true), start, start + 50_000).mode, "picker");

    const closed = Close(idle, start + 10_000);
    assertEquals(closed.remaining, Defaults.closedPageMs);
    assertEquals(Deadline(closed), start + 10_000 + Defaults.closedPageMs);
    const reopened = Reopen(closed, start + 15_000);
    assertEquals(reopened.mode, "visible");
    assertEquals(reopened.remaining, Defaults.closedPageMs - 5_000);

    const paused = Pause(idle, start + 30_000);
    assertEquals(Deadline(paused), undefined);
    assertEquals(Advance(paused, start + 90_000).remaining, 90_000);
    const back = Unpause(paused, start + 90_000);
    assertEquals(Deadline(back), start + 90_000 + 90_000);

    assertEquals(ParseIdle(JSON.parse(JSON.stringify(idle))), idle);
    assertEquals(ParseIdle({ ...idle, mode: "sleeping" }), undefined);
    assertEquals(ParseIdle({ ...idle, remaining: "1" }), undefined);
    assertEquals(ParseIdle(null), undefined);
});
