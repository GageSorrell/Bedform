/**
 * Pairing tests: codes, lookup without claim, claims, the image acknowledgement, approval, expiry,
 * collisions, guess limits and a keyboard round trip across workers.
 *
 * @module @bedform/phone-input-relay/Test/Pairing.test
 *
 * @file      Pairing.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals, assertExists, assertMatch, assertNotEquals } from "jsr:@std/assert@1.0.19";
import { CodePattern, ProtocolVersion } from "../Source/Protocol.ts";
import { Harness, Timing, WithHarness } from "./Support/Harness.ts";

Deno.test("a keyboard session pairs across workers and delivers text and keys in order", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();
    assertExists(bds.connection);
    assertExists(bds.resume);

    const { session, code, frame } = await bds.Open("player-1");
    assertMatch(code, CodePattern);
    assertEquals(frame.url, `https://bedform.dev/pair/${code}`);
    assertEquals(frame.expiresInMs, 300_000);

    const phone = H.Phone(1);
    await phone.Claim(code.toLowerCase());
    assertEquals(phone.session, session);
    assertMatch(phone.proof ?? "", /^[0-9]{4}$/u);
    assertEquals(bds.For(session, "status").find((F) => F.status === "claimed")?.proof, phone.proof);

    const early = await phone.Text("too early");
    assertEquals(phone.Last("error")?.code, "not_approved");
    assertEquals(bds.For(session, "text").length, 0);

    await bds.Send$({ type: "approve", session });
    assertEquals(phone.Statuses("approved").length, 1);

    const seq = await phone.Text("hello");
    assert(seq > early);
    await phone.Key("Enter");
    const delivered = bds.For(session).filter((F) => F.type === "text" || F.type === "key");
    assertEquals(delivered.map((F) => F.type), [ "text", "key" ]);
    assertEquals(delivered[0]?.text, "hello");
    assertEquals(delivered[1]?.key, "Enter");

    await bds.Send$({ type: "ack", session, seq, changed: true });
    assertEquals(phone.Last("ack")?.seq, seq);
}));

Deno.test("lookup returns only the public fields, never claims, and never extends the deadline", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const { code } = await bds.Open("p", "image", { image: { maxEdge: 4096, maxBytes: 9_999_999, purpose: "  Profile\u0000 picture  " } });
    const result = await H.Relay(1).Lookup(code, Harness.Ip("198.51.100.1"));
    assertEquals(result.status, 200);
    assertEquals(result.body, { kind: "image", addonName: "Test Add-on", purpose: "Profile picture", image: { maxEdge: 2048, maxBytes: 2_097_152 } });

    await H.Advance(299_000, 30_000);
    assertEquals((await H.Relay(1).Lookup(code, Harness.Ip("198.51.100.1"))).status, 200);
    await H.Advance(2_000);
    assertEquals((await H.Relay(1).Lookup(code, Harness.Ip("198.51.100.1"))).status, 404);
    assertEquals(H.logger.Ended, [ "code_expired_unclaimed" ]);
}));

Deno.test("a code nobody opened expires with its own reason", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const { session } = await bds.Open("p", "keyboard", Timing({ codeLifetimeMs: 10_000 }));
    await H.Advance(11_000);
    assertEquals(bds.Reason(session), "code_expired_never_opened");
}));

Deno.test("an image claim requires the acknowledgement flag and the relay does not keep it", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const { session, code } = await bds.Open("p", "image");
    const phone = H.Phone();
    await phone.Claim(code);
    assertEquals(phone.Last("error")?.code, "acknowledgement_required");
    await phone.Claim(code, false);
    assertEquals(phone.Last("error")?.code, "acknowledgement_required");
    assertEquals((await H.Row(session))?.state, "open");

    await phone.Claim(code, true);
    assertEquals(phone.session, session);
    assert(!(await H.Dump()).includes("acknowledged"));
}));

Deno.test("concurrent claims: one phone wins and the leaked code ends the session", () => WithHarness(async (H) =>
{
    const bds = H.Bds(0);
    await bds.Hello();
    const { session, code } = await bds.Open("p");
    const phones = [ H.Phone(0, "198.51.100.1"), H.Phone(1, "198.51.100.2"), H.Phone(2, "198.51.100.3") ];
    for (const phone of phones)
    {
        phone.handle?.Message(JSON.stringify({ type: "claim", v: ProtocolVersion, code }));
    }

    await H.Settle();
    const winners = phones.filter((Phone) => Phone.Last("claimed") !== undefined);
    assertEquals(winners.length, 1);
    assertEquals(bds.Reason(session), "second_phone_claim");
    assertEquals(winners[0]?.Reason, "second_phone_claim");
    assertEquals(winners[0]?.closed?.code, 4000);
    // The second claim ended the session and revoked the code, so a third finds nothing.
    for (const phone of phones.filter((Phone) => !winners.includes(Phone)))
    {
        assert(phone.Reason === "second_phone_claim" || phone.Last("error")?.code === "not_found");
    }

    assertEquals(H.logger.Ended, [ "second_phone_claim" ]);

    const row = await H.Row(session);
    assertEquals(row?.state, "terminal");
    assertEquals(row?.code_digest, null);
    assertEquals(row?.phone_resume_digest, null);
}));

Deno.test("concurrent approval and phone end: the first transition wins", () => WithHarness(async (H) =>
{
    for (let Round = 0; Round < 4; Round++)
    {
        const bds = H.Bds(0);
        await bds.Hello(`bedform:round${Round}`);
        const { session, code } = await bds.Open("p");
        const phone = H.Phone(1);
        await phone.Claim(code);
        bds.handle?.Message(JSON.stringify({ type: "approve", session }));
        phone.handle?.Message(JSON.stringify({ type: "end" }));
        bds.handle?.Message(JSON.stringify({ type: "terminate", session, reason: "closed_in_game" }));
        await H.Settle();
        const row = await H.Row(session);
        assertEquals(row?.state, "terminal");
        assertEquals(bds.Reason(session), row?.terminal_reason);
        assertEquals(phone.Reason, row?.terminal_reason);
        assertEquals(H.logger.Ended.filter((Reason) => Reason === row?.terminal_reason).length >= 1, true);
    }

    assertEquals(H.logger.Ended.length, 4);
}));

Deno.test("code collisions retry with a fresh code and codes stay unique", () =>
{
    // Every code draws the same bytes until the third call, forcing two collisions in a row.
    let calls: number = 0;
    const random = (Bytes: Uint8Array): void =>
    {
        if (Bytes.length === 1 && calls < 7 * 3)
        {
            calls++;
            Bytes[0] = 3;
            return;
        }

        crypto.getRandomValues(Bytes);
    };

    return WithHarness(async (H) =>
    {
        const bds = H.Bds();
        await bds.Hello();
        const first = await bds.Open("a");
        const second = await bds.Open("b");
        assertNotEquals(first.code, second.code);
        assertEquals(first.code, "3333333");
        const third = await bds.Open("c");
        assertNotEquals(third.code, first.code);
    }, { random, workers: 1 });
});

Deno.test("lookups and claims share the per-address guess limit", () => WithHarness(async (H) =>
{
    const ip = Harness.Ip("198.51.100.77");
    for (let Index = 0; Index < 3; Index++)
    {
        assertEquals((await H.Relay(0).Lookup("2ZZZZZZ", ip)).status, 404);
    }

    assertEquals((await H.Relay(0).Lookup("2ZZZZZZ", ip)).status, 429);
    const phone = H.Phone(1, "198.51.100.77");
    await phone.Claim("2ZZZZZZ");
    assertEquals(phone.Last("error")?.code, "rate_limited");
    assertEquals(phone.closed?.code, 4429);
    assertEquals((await H.Relay(0).Lookup("2ZZZZZZ", Harness.Ip("198.51.100.78"))).status, 404);
    await H.Advance(60_000, 60_000);
    assertEquals((await H.Relay(0).Lookup("2ZZZZZZ", ip)).status, 404);
}, { limits: { PhoneGuessesPerMinute: 3 } }));

Deno.test("an expired claim window ends the session as a proof timeout", () => WithHarness(async (H) =>
{
    const bds = H.Bds();
    await bds.Hello();
    const { session, code } = await bds.Open("p", "keyboard", Timing({ approvalWindowMs: 5_000 }));
    const phone = H.Phone();
    await phone.Claim(code);
    await H.Advance(6_000);
    assertEquals(bds.Reason(session), "proof_timeout");
    assertEquals(phone.Reason, "proof_timeout");
    await bds.Send$({ type: "approve", session });
    assertEquals(bds.Last("error")?.code, "not_found");
}));
