/**
 * Routing isolation tests: input reaches only the BDS connection that owns the session, and no
 * connection can act on another's sessions, across workers, add-ons and addresses.
 *
 * @module @bedform/phone-input-relay/Test/Routing.test
 *
 * @file      Routing.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assertEquals } from "jsr:@std/assert@1.0.19";
import { WithHarness } from "./Support/Harness.ts";

Deno.test("each session's input reaches only its own BDS connection", () => WithHarness(async (H) =>
{
    const alpha = H.Bds(0, "203.0.113.10");
    await alpha.Hello("bedform:alpha", "Alpha");
    const beta = H.Bds(1, "203.0.113.10");
    await beta.Hello("bedform:beta", "Beta");
    const gamma = H.Bds(2, "192.0.2.30");
    await gamma.Hello("bedform:alpha", "Alpha elsewhere");

    const sessions = [];
    for (const [ index, bds ] of [ alpha, beta, gamma ].entries())
    {
        const { session, code } = await bds.Open("player-1");
        const phone = H.Phone(index + 1, `198.51.100.${20 + index}`);
        await phone.Claim(code);
        await bds.Send$({ type: "approve", session });
        sessions.push({ bds, phone, session });
    }

    for (const [ index, { phone } ] of sessions.entries())
    {
        await phone.Text(`message ${index}`);
    }

    for (const [ index, { bds, session } ] of sessions.entries())
    {
        const texts = bds.Of("text");
        assertEquals(texts.length, 1);
        assertEquals(texts[0]?.session, session);
        assertEquals(texts[0]?.text, `message ${index}`);
        assertEquals(bds.Of("status").every((Frame) => Frame.session === session), true);
    }

    for (const { phone } of sessions)
    {
        assertEquals(phone.Statuses("approved").length, 1);
    }
}, { workers: 3 }));

Deno.test("a connection cannot approve, acknowledge, warn or terminate another connection's session", () => WithHarness(async (H) =>
{
    const owner = H.Bds(0);
    await owner.Hello("bedform:test", "Owner");
    const { session, code } = await owner.Open("player-1");
    const phone = H.Phone(1);
    await phone.Claim(code);

    const intruder = H.Bds(1);
    await intruder.Hello("bedform:test", "Same add-on, other connection");
    for (const frame of [
        { type: "approve", session },
        { type: "ack", session, seq: 1, changed: true },
        { type: "terminate", session, reason: "player_died" },
        { type: "warning", session, warning: "out_of_area", remainingMs: 5_000 },
        { type: "player_left", session },
        { type: "chunk_ack", session, upload: "upload-0001", index: 0 }
    ])
    {
        const errors = intruder.Of("error").length;
        await intruder.Send$(frame);
        assertEquals(intruder.Of("error").length, errors + 1, frame.type);
        assertEquals(intruder.Last("error")?.code, "not_found");
    }

    assertEquals((await H.Row(session))?.state, "claimed");
    assertEquals(phone.Statuses("approved").length, 0);
    assertEquals(phone.Of("status").filter((Frame) => Frame.status === "warning").length, 0);

    await owner.Send$({ type: "approve", session });
    await phone.Text("for the owner");
    assertEquals(owner.For(session, "text").length, 1);
    assertEquals(intruder.Of("text").length, 0);
}));

Deno.test("a phone can act only on the session it claimed", () => WithHarness(async (H) =>
{
    const first = await H.Paired();
    const bds = H.Bds(0, "203.0.113.11");
    await bds.Hello("bedform:other", "Other");
    const { session, code } = await bds.Open("player-2");
    const phone = H.Phone(1, "198.51.100.99");
    await phone.Claim(code);
    await bds.Send$({ type: "approve", session });

    // Frames name no session: a phone's socket is bound to its own, so input cannot be redirected.
    await first.phone.Send$({ type: "text", seq: 1, text: "mine", session });
    assertEquals(first.phone.Last("error")?.code, "malformed");
    await first.phone.Text("mine");
    assertEquals(first.bds.For(first.session, "text").length, 1);
    assertEquals(bds.Of("text").length, 0);

    // A second claim on a socket that already holds a session is a protocol violation.
    await first.phone.Claim(code);
    assertEquals((await H.Row(session))?.state, "approved");
}));
