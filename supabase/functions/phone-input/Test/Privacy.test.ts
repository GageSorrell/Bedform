/**
 * Privacy and fail-closed tests: typed content, image bytes, codes and player IDs never reach
 * Postgres or the logs, and a worker that cannot reach Postgres refuses work instead of guessing.
 *
 * @module @bedform/phone-input-relay/Test/Privacy.test
 *
 * @file      Privacy.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { encodeBase64, encodeHex } from "jsr:@std/encoding@1.0.10";
import { Harness, WithHarness } from "./Support/Harness.ts";

Deno.test("typed text, keys, image bytes, codes and player IDs never reach Postgres or the logs", () => WithHarness(async (H) =>
{
    const marker = `marker${crypto.randomUUID().replaceAll("-", "")}`;
    const player = `player-${marker}`;
    const bds = H.Bds(0);
    await bds.Hello();
    const keyboard = await bds.Open(player);
    const phone = H.Phone(1);
    await phone.Claim(keyboard.code);
    await bds.Send$({ type: "approve", session: keyboard.session });
    const seq = await phone.Text(`secret ${marker} text`);
    await phone.Key("Enter");
    await bds.Send$({ type: "ack", session: keyboard.session, seq, changed: true });

    const image = await bds.Open(`${player}-image`, "image", { image: { purpose: "A skin for the statue" } });
    const imagePhone = H.Phone(0, "198.51.100.21");
    await imagePhone.Claim(image.code, true);
    await bds.Send$({ type: "approve", session: image.session });
    const bytes = new TextEncoder().encode(`${marker}`.repeat(300));
    const sha256 = encodeHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    await imagePhone.Send$({ type: "upload_start", upload: "privacy-01", mediaType: "image/png", width: 64, height: 64, byteLength: bytes.byteLength, sha256, chunkBytes: 15_000 });
    await imagePhone.Send$({ type: "chunk", upload: "privacy-01", index: 0, data: encodeBase64(bytes) });
    assertEquals(bds.For(image.session, "chunk").length, 1);
    await bds.Send$({ type: "upload_result", session: image.session, upload: "privacy-01", ok: true });
    await bds.Send$({ type: "terminate", session: keyboard.session, reason: "closed_in_game" });

    const dump = await H.Dump();
    const logs = JSON.stringify(H.logger.records);
    const secrets = [ marker, encodeBase64(bytes).slice(0, 40), sha256, keyboard.code, image.code, phone.token!, imagePhone.token! ];
    for (const secret of secrets)
    {
        assert(!dump.includes(secret), `Postgres holds ${secret.slice(0, 12)}…`);
        assert(!dump.includes(secret.toLowerCase()), `Postgres holds ${secret.slice(0, 12)}…`);
        assert(!logs.includes(secret), `the logs hold ${secret.slice(0, 12)}…`);
    }

    assert(!dump.includes("acknowledged"), "the image acknowledgement is not stored");
    for (const record of H.logger.records)
    {
        assert([ "session_ended", "fault" ].includes(record.event));
        for (const key of Object.keys(record.fields))
        {
            assert([ "reason", "kind", "ms", "approvedMs", "code" ].includes(key), key);
        }
    }
}));

Deno.test("a worker that cannot reach Postgres refuses work and recovers when it returns", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await H.Paired();
    const opened = await bds.Open("player-2");
    await H.sql`alter schema phone_input rename to phone_input_offline`;
    try
    {
        const fresh = H.Bds(0, "192.0.2.80");
        await fresh.Hello();
        assertEquals(fresh.Last("error")?.code, "unavailable");
        assertEquals(fresh.closed?.code, 4503);

        const claimant = H.Phone(1, "198.51.100.77");
        await claimant.Claim(opened.code);
        assertEquals(claimant.Last("error")?.code, "unavailable");
        assertEquals(claimant.session, undefined);

        const lookup = await H.Relay(0).Lookup(opened.code, Harness.Ip("198.51.100.77"));
        assertEquals(lookup.status, 503);

        // Within the freshness bound input still flows; past it, nothing is forwarded.
        await H.Advance(11_000, 1_000);
        const delivered = bds.For(session, "text").length;
        await phone.Text("while offline");
        assertEquals(phone.Last("error")?.code, "unavailable");
        assertEquals(bds.For(session, "text").length, delivered);
        assert(H.logger.records.some((Record) => Record.event === "fault"));
    }
    finally
    {
        await H.sql`alter schema phone_input_offline rename to phone_input`;
    }

    await H.Advance(3_000, 1_000);
    await phone.Text("back online");
    assertEquals(bds.For(session, "text").at(-1)?.text, "back online");
}));
