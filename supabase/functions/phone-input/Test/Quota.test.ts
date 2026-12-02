/**
 * Quota tests: atomic counters shared by every worker, quota exhaustion ending sessions, and the
 * connection, session and project-wide limits.
 *
 * @module @bedform/phone-input-relay/Test/Quota.test
 *
 * @file      Quota.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { Epoch, WithHarness } from "./Support/Harness.ts";

Deno.test("concurrent reservations from every worker never exceed a counter, and need every key", () => WithHarness(async (H) =>
{
    const keys = [ "ip:203.0.113.10", "addon:203.0.113.10|bedform:test" ];
    const limits = [ 1_000_000, 100_000 ];
    const attempts = await Promise.all(Array.from({ length: 60 }, (_, Index) =>
        H.stores[Index % H.stores.length]!.ConsumeQuota(keys, limits, 4_096, Epoch)));
    assertEquals(attempts.filter(Boolean).length, Math.floor(100_000 / 4_096));

    const [ ip ] = await H.sql<{ amount: string }[]>`select amount::text from phone_input.quota where key = ${keys[0]!}`;
    assertEquals(Number(ip?.amount), Math.floor(100_000 / 4_096) * 4_096);

    // All or none: a refused reservation charged no key, and a new window starts empty.
    assertEquals(await H.stores[0]!.ConsumeQuota([ keys[0]!, "addon:203.0.113.10|bedform:other" ], limits, 4_096, Epoch), true);
    assertEquals(await H.stores[1]!.ConsumeQuota(keys, limits, 4_096, Epoch + 60_000), true);

    const guesses = await Promise.all(Array.from({ length: 30 }, (_, Index) =>
        H.stores[Index % H.stores.length]!.ConsumeGuess([ "guess:198.51.100.20", "guess:*" ], [ 20, 2_000 ], Epoch)));
    assertEquals(guesses.filter(Boolean).length, 20);
    const project = await Promise.all(Array.from({ length: 10 }, (_, Index) =>
        H.stores[0]!.ConsumeGuess([ `guess:198.51.100.${Index + 100}`, "guess:*" ], [ 20, 25 ], Epoch)));
    assertEquals(project.filter(Boolean).length, 5);
}, { workers: 4 }));

Deno.test("sessions on different workers share the per-add-on quota, and exhaustion ends the session", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();
    const players = [];
    for (const [ index, player ] of [ "player-1", "player-2" ].entries())
    {
        const { session, code } = await bds.Open(player);
        const phone = H.Phone(index + 1, `198.51.100.${20 + index}`);
        await phone.Claim(code);
        await bds.Send$({ type: "approve", session });
        players.push({ phone, session });
    }

    // Each worker reserves 1 KiB blocks from one 8 KiB per-add-on counter.
    const text = "x".repeat(900);
    let sent = 0;
    for (let Round = 0; Round < 12 && players.every(({ phone }) => phone.Reason === undefined); Round++)
    {
        for (const { phone } of players)
        {
            await phone.Text(`${text}${Round}`);
            sent++;
        }
    }

    // Both sessions draw on one counter, so the round that exhausts it may end either or both.
    const ended = players.filter(({ phone }) => phone.Reason !== undefined);
    assert(ended.length >= 1);
    assert(ended.every(({ phone }) => phone.Reason === "quota_exhausted"));
    const delivered = bds.Of("text").length;
    assert(delivered < sent, `${delivered} of ${sent}`);
    assert(delivered * 900 <= 8_192, `${delivered} texts of 900 characters`);
    assertEquals(bds.Reason(ended[0]!.session), "quota_exhausted");
    assertEquals((await H.Row(ended[0]!.session))?.terminal_reason, "quota_exhausted");
}, { workers: 3, limits: { AddonQuotaBytes: 8_192, IpQuotaBytes: 1_048_576, QuotaReservationBytes: 1_024 } }));

Deno.test("image chunks count against the quota before they are forwarded", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired("image");
    const bytes = new Uint8Array(40_000);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (Byte) => Byte.toString(16).padStart(2, "0")).join("");
    await phone.Send$({ type: "upload_start", upload: "quota-0001", mediaType: "image/png", width: 10, height: 10, byteLength: 40_000, sha256: digest, chunkBytes: 15_000 });
    const chunk = (Index: number): Record<string, unknown> => ({
        type: "chunk",
        upload: "quota-0001",
        index: Index,
        data: btoa(String.fromCharCode(...bytes.subarray(Index * 15_000, (Index + 1) * 15_000)))
    });
    await phone.Send$(chunk(0));
    await phone.Send$(chunk(1));
    assertEquals(phone.Reason, "quota_exhausted");
    assertEquals(bds.For(session, "chunk").length, 1);
}, { limits: { AddonQuotaBytes: 30_000, QuotaReservationBytes: 1_024 } }));

Deno.test("connection, session and project-wide limits refuse new work", () => WithHarness(async (H) =>
{
    const first = H.Bds(0);
    await first.Hello();
    const second = H.Bds(1);
    await second.Hello("bedform:two", "Two");
    const third = H.Bds(0);
    await third.Hello("bedform:three", "Three");
    assertEquals(third.Last("error")?.code, "connection_limit");
    assertEquals(third.closed?.code, 4429);

    const elsewhere = H.Bds(1, "192.0.2.50");
    await elsewhere.Hello();
    assertEquals(elsewhere.Last("welcome")?.type, "welcome");
    const capacity = H.Bds(1, "192.0.2.51");
    await capacity.Hello();
    assertEquals(capacity.Last("error")?.code, "capacity");

    await first.Open("a");
    await first.Open("b");
    await first.Send$({ type: "open", ref: crypto.randomUUID(), player: "c", kind: "keyboard" });
    assertEquals(first.Last("open_failed")?.code, "session_limit");

    await second.Open("d");
    await second.Send$({ type: "open", ref: crypto.randomUUID(), player: "e", kind: "keyboard" });
    assertEquals(second.Last("open_failed")?.code, "capacity");

    // A closed connection frees its place once it is no longer resumable.
    await first.Drop(1006);
    await H.Advance(31_000, 5_000);
    const later = H.Bds(0);
    await later.Hello("bedform:later", "Later");
    assertEquals(later.Last("welcome")?.type, "welcome");
}, { limits: { ConnectionsPerIp: 2, ConnectionsProjectWide: 3, SessionsPerConnection: 2, SessionsProjectWide: 3 } }));
