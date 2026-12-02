/**
 * Termination tests (q56.8): every relay-observed reason under a simulated clock, the
 * first-reason-wins transition, full revocation, final status frames, dropped late input, failed
 * resume, the reconnect grace, the adaptive idle budget, shorten-only timing and the decline endpoint.
 *
 * @module @bedform/phone-input-relay/Test/Termination.test
 *
 * @file      Termination.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertAlmostEquals, assertEquals, assertExists } from "jsr:@std/assert@1.0.19";
import { TerminationReason } from "../Source/Protocol.ts";
import { type BdsClient, Harness, type PhoneClient, Timing, WithHarness } from "./Support/Harness.ts";

/** Advances in heartbeat steps while the page reports itself visible. */
async function Visible(H: Harness, Phone: PhoneClient, Ms: number): Promise<void>
{
    for (let Elapsed = 0; Elapsed < Ms; Elapsed += 5_000)
    {
        await Phone.Send$({ type: "heartbeat", visible: true, picker: false });
        await H.Advance(Math.min(5_000, Ms - Elapsed), 5_000);
    }
}

/** Asserts that both endpoints saw `Reason` as the final frame and that the phone socket closed. */
async function AssertEnded(H: Harness, Bds: BdsClient, Phone: PhoneClient | undefined, Session: string, Reason: string, Logged: number = 1): Promise<void>
{
    assertEquals(Bds.Reason(Session), Reason);
    if (Phone !== undefined)
    {
        assertEquals(Phone.Reason, Reason);
        assertEquals(Phone.frames.at(-1)?.status, "terminated");
        assertEquals(Phone.closed?.code, 4000);
    }

    const row = await H.Row(Session);
    assertEquals(row?.state, "terminal");
    assertEquals(row?.terminal_reason, Reason);
    assertEquals(row?.code_digest, null);
    assertEquals(row?.phone_resume_digest, null);
    assertEquals(row?.phone_lease, null);
    assertEquals(row?.proof, null);
    // Operator revocations happen in SQL, which records the reason; the relay only delivers them.
    assertEquals(H.logger.Ended.filter((Entry) => Entry === Reason).length, Logged);
}

Deno.test("the first reason wins when every worker terminates at once", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const reasons = [ TerminationReason.OperatorRevoked, TerminationReason.IdleTimeout, TerminationReason.PlayerAfk, TerminationReason.QuotaExhausted ];
    const results = await Promise.all(reasons.map((Reason, Index) => H.stores[Index % H.stores.length]!.Terminate(session, Reason, H.clock.now)));
    assertEquals(results.filter((Result) => Result?.terminated).length, 1);
    const winner = results.find((Result) => Result?.terminated)?.reason;
    assertExists(winner);
    for (const result of results)
    {
        assertEquals(result?.reason, winner);
    }

    await H.Tick();
    assertEquals(bds.Reason(session), winner);
    assertEquals(phone.Reason, winner);
}));

Deno.test("termination revokes everything: late input is dropped and resume fails", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const token = phone.token!;
    await bds.Send$({ type: "terminate", session, reason: "closed_in_game" });
    await AssertEnded(H, bds, phone, session, "closed_in_game");

    const before = bds.frames.length;
    await phone.Text("late");
    assertEquals(bds.frames.length, before);

    const again = H.Phone(0);
    await again.Resume(token);
    assertEquals(again.Last("error")?.code, "resume_failed");
    assertEquals(again.closed?.code, 4401);

    await bds.Send$({ type: "terminate", session, reason: "player_afk" });
    assertEquals((await H.Row(session))?.terminal_reason, "closed_in_game");
    assertEquals(H.logger.Ended, [ "closed_in_game" ]);
}));

Deno.test("every reason, through the shared transition, revokes everything for both kinds", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const reasons = Object.values(TerminationReason);
    for (const [ index, reason ] of reasons.entries())
    {
        for (const kind of [ "keyboard", "image" ] as const)
        {
            // Each phone gets its own address, so the claims stay under the per-address guess limit.
            const ip = `198.51.100.${2 * index + (kind === "keyboard" ? 100 : 101)}`;
            const { session, code } = await bds.Open(`p-${kind}-${reason}`, kind);
            const phone = H.Phone(1, ip);
            await phone.Claim(code, kind === "image" ? true : undefined);
            await bds.Send$({ type: "approve", session });
            const token = phone.token!;
            const result = await H.stores[index % H.stores.length]!.Terminate(session, reason, H.clock.now);
            assertEquals(result, { terminated: true, reason });
            await H.Advance(2_000);
            await AssertEnded(H, bds, phone, session, reason, 0);

            const before = bds.For(session).length;
            if (kind === "keyboard")
            {
                await phone.Text("late");
                await phone.Key("Enter");
            }
            else
            {
                await phone.Send$({ type: "upload_start", upload: "late", mediaType: "image/png", width: 8, height: 8, byteLength: 4, sha256: "0".repeat(64), chunkBytes: 4 });
                await phone.Send$({ type: "chunk", upload: "late", index: 0, data: "AAAAAA==" });
            }

            await H.Tick();
            assertEquals(bds.For(session).length, before, `${kind} ${reason}`);

            const again = H.Phone(0, ip);
            await again.Resume(token);
            assertEquals(again.Last("error")?.code, "resume_failed", `${kind} ${reason}`);
            assertEquals(again.closed?.code, 4401);

            const other = reason === TerminationReason.OperatorRevoked ? TerminationReason.IdleTimeout : TerminationReason.OperatorRevoked;
            assertEquals(await H.stores[0]!.Terminate(session, other, H.clock.now), { terminated: false, reason });
            assertEquals((await H.Row(session))?.terminal_reason, reason);
        }
    }
}));

Deno.test("BDS may request only in-game reasons, and only for its own sessions", () => WithHarness(async (H) =>
{
    const { bds, session } = await H.Paired();
    await bds.Send$({ type: "terminate", session, reason: "operator_revoked" });
    assertEquals(bds.Last("error")?.code, "malformed");
    const other = H.Bds(1, "203.0.113.99");
    await other.Hello("bedform:other");
    await other.Send$({ type: "terminate", session, reason: "player_afk" });
    assertEquals(other.Last("error")?.code, "not_found");
    assertEquals((await H.Row(session))?.state, "approved");

    for (const reason of [ "player_afk", "out_of_area", "anchor_removed", "player_died", "session_disposed", "prompt_disposed", "widget_removed", "bds_shutdown" ])
    {
        const opened = await bds.Open(`p-${reason}`);
        await bds.Send$({ type: "terminate", session: opened.session, reason });
        assertEquals(bds.Reason(opened.session), reason);
    }
}));

Deno.test("leaving before approval ends the session; a rejected proof ends it too", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const first = await bds.Open("a");
    const phone = H.Phone();
    await phone.Claim(first.code);
    await bds.Send$({ type: "player_left", session: first.session });
    await AssertEnded(H, bds, phone, first.session, "player_left_before_approval");

    const second = await bds.Open("b");
    const other = H.Phone();
    await other.Claim(second.code);
    await bds.Send$({ type: "terminate", session: second.session, reason: "proof_rejected" });
    await AssertEnded(H, bds, other, second.session, "proof_rejected");

    const third = await bds.Open("c");
    await bds.Send$({ type: "player_left", session: third.session });
    assertEquals(bds.Reason(third.session), "player_left_before_approval");
}));

Deno.test("reconnect grace: input is rejected while away, rejoining resumes, not rejoining ends", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired("keyboard", Timing({ disconnectGraceMs: 20_000 }));
    await bds.Send$({ type: "player_left", session });
    const paused = phone.Statuses("paused").at(-1);
    assertEquals(paused?.timer, "grace");
    assertEquals(paused?.remainingMs, 20_000);
    const seq = await phone.Text("while away");
    assertEquals(phone.Last("error")?.code, "paused");
    assertEquals(phone.Last("error")?.seq, seq);
    assertEquals(bds.For(session, "text").length, 0);

    await Visible(H, phone, 15_000);
    assert(phone.Statuses("countdown").some((Frame) => Frame.timer === "grace"));
    assert(bds.For(session, "status").some((Frame) => Frame.status === "countdown" && Frame.timer === "grace"));
    await bds.Send$({ type: "player_rejoined", session });
    assertEquals(phone.Statuses("resumed").length, 1);
    await phone.Text("back");
    assertEquals(bds.Last("text")?.text, "back");

    // The idle budget was frozen during the grace, so it has most of its two minutes left.
    await Visible(H, phone, 60_000);
    assertEquals((await H.Row(session))?.state, "approved");

    await bds.Send$({ type: "player_left", session });
    await Visible(H, phone, 21_000);
    await AssertEnded(H, bds, phone, session, "reconnect_grace_expired");
}));

Deno.test("a zero grace ends the session as soon as the player leaves", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired("keyboard", Timing({ disconnectGraceMs: 0 }));
    await bds.Send$({ type: "player_left", session });
    await AssertEnded(H, bds, phone, session, "reconnect_grace_expired");
}));

Deno.test("idle budget: two minutes at real speed, with countdowns to both endpoints", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const start = H.clock.now;
    await Visible(H, phone, 85_000);
    assertEquals(phone.Statuses("countdown").length, 0);
    await Visible(H, phone, 10_000);
    const warning = phone.Statuses("countdown").at(0);
    assertEquals(warning?.timer, "idle");
    assert(Number(warning?.remainingMs) <= 30_000);
    assert(bds.For(session, "status").some((Frame) => Frame.status === "countdown" && Frame.timer === "idle"));
    await Visible(H, phone, 30_000);
    await AssertEnded(H, bds, phone, session, "idle_timeout");
    const ended = H.logger.records.find((Record) => Record.fields.reason === "idle_timeout");
    assertAlmostEquals(Number(ended?.fields.approvedMs), 120_000, 5_000);
    assert(H.clock.now - start <= 125_000);
}));

Deno.test("idle budget grows logarithmically with changing input, up to the shortened cap", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired("keyboard", Timing({ idleMaxMs: 200_000 }));
    const first = await phone.Text("a");
    await bds.Send$({ type: "ack", session, seq: first, changed: true });
    let row = await H.Row(session);
    assertEquals((row?.idle as { size: number }).size, 180_000);

    // A resync that changes nothing, a duplicate ack and a heartbeat do not count as input.
    const same = await phone.Text("a", true);
    await bds.Send$({ type: "ack", session, seq: same, changed: false });
    await bds.Send$({ type: "ack", session, seq: first, changed: true });
    await phone.Send$({ type: "heartbeat", visible: true, picker: false });
    row = await H.Row(session);
    assertEquals((row?.idle as { inputs: number }).inputs, 1);

    for (let Index = 0; Index < 6; Index++)
    {
        const seq = await phone.Text(`text ${Index}`);
        await bds.Send$({ type: "ack", session, seq, changed: true });
    }

    row = await H.Row(session);
    assertEquals((row?.idle as { size: number }).size, 200_000);
    assertEquals((row?.idle as { inputs: number }).inputs, 7);
}));

Deno.test("missing heartbeats count as hidden and hidden time burns three times as fast", () => WithHarness(async (H) =>
{
    const silent = await H.Paired();
    await H.Advance(60_000, 1_000);
    // 15 s visible, then 105 s of budget at 3x: about 50 s after approval.
    await AssertEnded(H, silent.bds, undefined, silent.session, "idle_timeout");
    assertAlmostEquals(Number(H.logger.records.find((Record) => Record.fields.reason === "idle_timeout")?.fields.approvedMs), 50_000, 2_500);

    const hidden = await H.Paired();
    await hidden.phone.Send$({ type: "heartbeat", visible: false, picker: false });
    const hiddenStart = H.clock.now;
    for (let Index = 0; Index < 12 && hidden.phone.Reason === undefined; Index++)
    {
        await hidden.phone.Send$({ type: "heartbeat", visible: false, picker: false });
        await H.Advance(5_000, 5_000);
    }

    assertEquals(hidden.phone.Reason, "idle_timeout");
    assert(H.clock.now - hiddenStart <= 45_000);
}));

Deno.test("picker and camera time runs at real speed up to its allowance; Still here refills", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired("image");
    await phone.Send$({ type: "heartbeat", visible: false, picker: true });
    // The page is suspended behind the camera: no heartbeats for 100 s.
    await H.Advance(100_000, 5_000);
    assertEquals((await H.Row(session))?.state, "approved");
    assert(phone.Statuses("countdown").length > 0);

    await phone.Send$({ type: "still_here" });
    await phone.Send$({ type: "heartbeat", visible: true, picker: false });
    const row = await H.Row(session);
    assertEquals((row?.idle as { remaining: number }).remaining, 120_000);
    assertEquals((row?.idle as { inputs: number }).inputs, 0);
    await H.Tick();
    assertEquals(phone.Statuses("countdown").at(-1)?.remainingMs, null);

    // A picker left open past its allowance burns at the hidden rate.
    await phone.Send$({ type: "heartbeat", visible: false, picker: true });
    await H.Advance(150_000, 5_000);
    await AssertEnded(H, bds, phone, session, "idle_timeout");
}));

Deno.test("a closed page cuts the budget to 20 seconds; a reload with the credential resumes", () => WithHarness(async (H) =>
{
    const first = await H.Paired();
    await first.phone.Send$({ type: "bye" });
    await H.Advance(21_000, 1_000);
    await AssertEnded(H, first.bds, undefined, first.session, "page_closed");

    const second = await H.Paired();
    const token = second.phone.token!;
    assertEquals((await H.Relay(0).PageClosed(token, Harness.Ip("198.51.100.20"))).status, 200);
    await H.Tick();
    assertEquals(second.phone.closed?.code, 4001);
    await H.Advance(10_000);
    const reloaded = H.Phone(0);
    await reloaded.Resume(token);
    assertEquals(reloaded.Last("resumed")?.state, "approved");
    const seq = await reloaded.Text("after reload");
    await second.bds.Send$({ type: "ack", session: second.session, seq, changed: true });
    await Visible(H, reloaded, 30_000);
    assertEquals((await H.Row(second.session))?.state, "approved");
}));

Deno.test("phone loss after approval ends the session after the resume window", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    await phone.Drop(1006);
    await H.Advance(25_000);
    assertEquals((await H.Row(session))?.state, "approved");
    await H.Advance(10_000);
    await AssertEnded(H, bds, undefined, session, "phone_connection_lost");
}));

Deno.test("abandoned claims end the session: a closed page, a beacon, or a lost socket", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const closed = await bds.Open("a");
    const first = H.Phone();
    await first.Claim(closed.code);
    await first.Send$({ type: "bye" });
    assertEquals(bds.Reason(closed.session), "claim_abandoned");

    const beacon = await bds.Open("b");
    const second = H.Phone();
    await second.Claim(beacon.code);
    await H.Relay(0).PageClosed(second.token!, Harness.Ip("198.51.100.20"));
    await H.Settle();
    assertEquals(bds.Reason(beacon.session), "claim_abandoned");

    const lost = await bds.Open("c", "keyboard");
    const third = H.Phone();
    await third.Claim(lost.code);
    await third.Drop(1006);
    await H.Advance(31_000);
    assertEquals(bds.Reason(lost.session), "claim_abandoned");
}));

Deno.test("BDS loss ends every session it owns unless it resumes in time", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();
    const one = await bds.Open("a");
    const two = await bds.Open("b");
    const phone = H.Phone();
    await phone.Claim(one.code);
    await bds.Send$({ type: "approve", session: one.session });
    await bds.Drop(1006);
    await H.Advance(31_000);
    assertEquals(phone.Reason, "bds_connection_lost");
    assertEquals((await H.Row(two.session))?.terminal_reason, "bds_connection_lost");
    assertEquals(H.logger.Ended.sort(), [ "bds_connection_lost", "bds_connection_lost" ]);

    const again = H.Bds(1);
    await again.Hello("bedform:test", "Test Add-on", bds.resume, [ one.session ]);
    assertEquals(again.Last("error")?.code, "resume_failed");
}));

Deno.test("the hard lifetime and supersession end sessions; add-on values shorten but never extend", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const opened = await bds.Open("p", "keyboard", Timing({ lifetimeMs: 10_000, disconnectGraceMs: 999_999, idleMaxMs: 9_999_999 }));
    assertEquals((opened.frame.timing as Record<string, number>).disconnectGraceMs, 60_000);
    assertEquals((opened.frame.timing as Record<string, number>).idleMaxMs, 600_000);
    assertEquals((opened.frame.timing as Record<string, number>).lifetimeMs, 10_000);
    const phone = H.Phone();
    await phone.Claim(opened.code);
    await bds.Send$({ type: "approve", session: opened.session });
    await Visible(H, phone, 11_000);
    await AssertEnded(H, bds, phone, opened.session, "lifetime_reached");

    await bds.Send$({ type: "open", ref: "bad", player: "p", kind: "keyboard", timing: { approvalWindowMs: 10 } });
    assertEquals(bds.Last("open_failed")?.code, "malformed");

    const older = await bds.Open("same-player");
    const phone2 = H.Phone();
    await phone2.Claim(older.code);
    const newer = await bds.Open("same-player");
    await AssertEnded(H, bds, phone2, older.session, "superseded");
    assertEquals((await H.Row(newer.session))?.state, "open");
    const otherAddon = H.Bds(1);
    await otherAddon.Hello("bedform:another");
    await otherAddon.Open("same-player");
    assertEquals((await H.Row(newer.session))?.state, "open");
}));

Deno.test("operator revocation and disabling public admission end sessions everywhere", () => WithHarness(async (H) =>
{
    const first = await H.Paired();
    await H.sql`select phone_input.operator_revoke(${first.session}::uuid, ${new Date(H.clock.now)}::timestamptz)`;
    await H.Advance(2_000);
    await AssertEnded(H, first.bds, first.phone, first.session, "operator_revoked", 0);

    const second = await H.Paired();
    const bds2 = H.Bds(1, "203.0.113.50");
    await bds2.Hello("bedform:other");
    const pending = await bds2.Open("q");
    await H.sql`select phone_input.set_public_admission(false, ${new Date(H.clock.now)}::timestamptz)`;
    await H.Advance(2_000);
    assertEquals(second.phone.Reason, "admission_disabled");
    assertEquals(second.bds.Reason(second.session), "admission_disabled");
    assertEquals(bds2.Reason(pending.session), "admission_disabled");
    assertEquals(second.bds.closed?.code, 4503);

    const refused = H.Bds();
    await refused.Hello("bedform:new");
    assertEquals(refused.Last("error")?.code, "admission_closed");
    assertEquals((await H.Relay(0).Lookup("2AAAAAA", Harness.Ip("198.51.100.3"))).status, 404);
}));

Deno.test("decline endpoint: unclaimed codes only, for the two page reasons, rate limited", () => WithHarness(async (H) =>
{
    const ip = Harness.Ip("198.51.100.40");
    const bds = H.Bds();
    await bds.Hello();
    const image = await bds.Open("a", "image");
    assertEquals((await H.Relay(1).Decline(image.code, "operator_revoked", ip)).status, 400);
    assertEquals((await H.Relay(1).Decline(image.code, "acknowledgement_declined", ip)).status, 200);
    await H.Settle();
    assertEquals(bds.Reason(image.session), "acknowledgement_declined");
    assertEquals((await H.Relay(1).Decline(image.code, "acknowledgement_declined", ip)).status, 404);

    const ended = await bds.Open("b");
    assertEquals((await H.Relay(1).Decline(ended.code.toLowerCase(), "phone_ended", ip)).status, 200);
    await H.Settle();
    assertEquals(bds.Reason(ended.session), "phone_ended");

    const claimed = await bds.Open("c");
    const phone = H.Phone();
    await phone.Claim(claimed.code);
    assertEquals((await H.Relay(1).Decline(claimed.code, "phone_ended", ip)).status, 409);
    assertEquals((await H.Row(claimed.session))?.state, "claimed");

    assertEquals((await H.Relay(1).Decline(claimed.code, "phone_ended", ip)).status, 429);
}, { limits: { PhoneGuessesPerMinute: 5 } }));

Deno.test("repeated malformed or wrong-kind frames end the session", () => WithHarness(async (H) =>
{
    const keyboard = await H.Paired();
    for (let Index = 0; Index < 3; Index++)
    {
        await keyboard.phone.Send$({ type: "activity" });
    }

    await AssertEnded(H, keyboard.bds, keyboard.phone, keyboard.session, "wrong_kind_frames");

    const other = await H.Paired("keyboard", {}, [ 1, 0 ]);
    await other.phone.Send$("not json");
    await other.phone.Send$({ type: "text", seq: 1, text: "x", extra: true });
    await other.phone.Send$({ type: "key", seq: 2, key: "A" });
    await AssertEnded(H, other.bds, other.phone, other.session, "malformed_frames");

    const bad = H.Bds(0, "203.0.113.70");
    await bad.Hello("bedform:bad");
    const opened = await bad.Open("x");
    await bad.Send$("{");
    await bad.Send$({ type: "ack", session: opened.session, seq: 1, changed: "yes" });
    await bad.Send$({ type: "nonsense" });
    assertEquals(bad.Reason(opened.session), "malformed_frames");
    assertEquals(bad.closed?.code, 4400);
}));

Deno.test("logs carry only the reason, kind and timing", () => WithHarness(async (H) =>
{
    const { bds, session } = await H.Paired();
    await bds.Send$({ type: "terminate", session, reason: "player_died" });
    for (const record of H.logger.records)
    {
        for (const key of Object.keys(record.fields))
        {
            assert([ "reason", "kind", "ms", "approvedMs", "code" ].includes(key), key);
        }
    }

    assertEquals(H.logger.records.filter((Record) => Record.event === "session_ended")[0]?.fields.kind, "keyboard");
}));
