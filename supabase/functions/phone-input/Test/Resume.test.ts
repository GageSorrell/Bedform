/**
 * Reconnect tests: BDS and phone resumes across workers with fresh leases, superseded sockets,
 * resync, sequence deduplication, and resumes that must fail.
 *
 * @module @bedform/phone-input-relay/Test/Resume.test
 *
 * @file      Resume.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals, assertExists } from "jsr:@std/assert@1.0.19";
import { WithHarness } from "./Support/Harness.ts";

Deno.test("BDS resumes on another worker: the old socket is superseded and phones resync", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const claimedOnly = await bds.Open("player-2");
    const second = H.Phone(1, "198.51.100.21");
    await second.Claim(claimedOnly.code);
    const seq = await phone.Text("draft");
    await bds.Send$({ type: "ack", session, seq, changed: true });

    const rotated = H.Bds(1);
    await rotated.Hello("bedform:test", "Test Add-on", bds.resume, [ session, claimedOnly.session, crypto.randomUUID() ]);
    const resumed = rotated.Last("resumed");
    assertExists(resumed);
    assertEquals(resumed.connection, bds.connection);
    const sessions = resumed.sessions as Record<string, unknown>[];
    assertEquals(sessions[0], { session, state: "approved", paused: false, proof: null });
    assertEquals(sessions[1], { session: claimedOnly.session, state: "claimed", paused: false, proof: second.proof });
    assertEquals(sessions[2]?.state, "terminal");

    assertEquals(bds.closed?.code, 4001);
    assertEquals(phone.Last("resync")?.ackedSeq, seq);
    assertEquals(phone.closed, undefined);

    await phone.Text("draft plus", true);
    assertEquals(rotated.For(session, "text").at(-1)?.text, "draft plus");
    assertEquals(rotated.For(session, "text").at(-1)?.resync, true);
    assertEquals(bds.For(session, "text").length, 1);

    // The superseded socket's close does not count as a lost connection.
    for (let Elapsed = 0; Elapsed < 40_000; Elapsed += 5_000)
    {
        await phone.Send$({ type: "heartbeat", visible: true, picker: false });
        await H.Advance(5_000, 5_000);
    }

    assertEquals((await H.Row(session))?.state, "approved");
    assertEquals(rotated.Reason(session), undefined);
    assert(!H.logger.Ended.includes("bds_connection_lost"));
}));

Deno.test("a dropped BDS socket resumes within the window and its sessions survive", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    await bds.Drop(1006);
    await H.Advance(20_000, 5_000);
    const again = H.Bds(1);
    await again.Hello("bedform:test", "Test Add-on", bds.resume, [ session ]);
    assertEquals(again.Last("resumed")?.connection, bds.connection);
    await H.Advance(20_000, 5_000);
    assertEquals(phone.Reason, undefined);
    assertEquals((await H.Row(session))?.state, "approved");
    await phone.Text("still here");
    assertEquals(again.For(session, "text").at(-1)?.text, "still here");
}));

Deno.test("BDS resume fails for another add-on, another address, an unknown token or after the window", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();

    const otherAddon = H.Bds(1);
    await otherAddon.Hello("bedform:other", "Other", bds.resume);
    assertEquals(otherAddon.Last("error")?.code, "resume_failed");
    assertEquals(otherAddon.closed?.code, 4401);

    const otherIp = H.Bds(1, "203.0.113.99");
    await otherIp.Hello("bedform:test", "Test Add-on", bds.resume);
    assertEquals(otherIp.Last("error")?.code, "resume_failed");

    const unknown = H.Bds(1);
    await unknown.Hello("bedform:test", "Test Add-on", "A".repeat(43));
    assertEquals(unknown.Last("error")?.code, "resume_failed");

    // The failed attempts did not take the lease: the original socket still works.
    assertEquals(bds.closed, undefined);
    await bds.Send$({ type: "ping" });
    assertEquals(bds.Last("pong")?.type, "pong");

    await bds.Drop(1006);
    await H.Advance(31_000, 5_000);
    const late = H.Bds(1);
    await late.Hello("bedform:test", "Test Add-on", bds.resume);
    assertEquals(late.Last("error")?.code, "resume_failed");
}));

Deno.test("a phone resumes on another worker; replays are dropped as duplicates and the old socket is superseded", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const first = await phone.Text("one");
    await bds.Send$({ type: "ack", session, seq: first, changed: true });
    const unacknowledged = await phone.Key("Enter");
    assertEquals(bds.For(session, "key").length, 1);

    const reloaded = H.Phone(0);
    await reloaded.Resume(phone.token!);
    assertEquals(phone.closed?.code, 4001);
    const resumed = reloaded.Last("resumed");
    assertEquals(resumed?.session, session);
    assertEquals(resumed?.state, "approved");
    assertEquals(resumed?.ackedSeq, first);
    assertEquals(resumed?.kind, "keyboard");

    // A replay of acknowledged input is dropped with feedback.
    reloaded.SetSeq(first - 1);
    const replay = await reloaded.Text("one");
    assertEquals(replay, first);
    assertEquals(reloaded.Last("dropped"), { type: "dropped", seq: first, reason: "duplicate" });
    assertEquals(bds.For(session, "text").length, 1);

    // The page resyncs its draft with a fresh sequence number instead of replaying the key.
    reloaded.SetSeq(unacknowledged);
    await reloaded.Text("one, resynced", true);
    assertEquals(bds.For(session, "text").at(-1)?.text, "one, resynced");
    assertEquals(bds.For(session, "key").length, 1);

    // Input on the superseded socket goes nowhere.
    await phone.Text("ghost");
    assertEquals(bds.For(session).some((Frame) => Frame.text === "ghost"), false);

    // The superseded socket's close does not end the session or cut the budget.
    assertEquals((await H.Row(session))?.state, "approved");
    assertEquals(((await H.Row(session))?.idle as Record<string, unknown>).mode, "visible");
}));

Deno.test("a claimed but unapproved phone resumes with its proof, and an unknown token fails", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();
    const { session, code } = await bds.Open("player-1");
    const phone = H.Phone(1);
    await phone.Claim(code);
    await phone.Drop(1006);

    const back = H.Phone(0);
    await back.Resume(phone.token!);
    assertEquals(back.Last("resumed")?.state, "claimed");
    assertEquals(back.Last("resumed")?.proof, phone.proof);

    await bds.Send$({ type: "approve", session });
    assertEquals(back.Statuses("approved").length, 1);

    const stranger = H.Phone(1);
    await stranger.Resume("B".repeat(43));
    assertEquals(stranger.Last("error")?.code, "resume_failed");
    assertEquals(stranger.closed?.code, 4401);
}));

Deno.test("an approved phone that is not back within the resume window cannot resume", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    await phone.Drop(1006);
    await H.Advance(31_000, 5_000);
    assertEquals(bds.Reason(session), "phone_connection_lost");
    const late = H.Phone(0);
    await late.Resume(phone.token!);
    assertEquals(late.Last("error")?.code, "resume_failed");
}));
