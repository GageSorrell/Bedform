/**
 * Image upload tests: header limits, chunk order, size and count, in-flight bounds, stall and total
 * timeouts, BDS acknowledgement, digest rejection and retry, the third rejection, completion, kind
 * enforcement, restart after resume, and the BDS message size cap.
 *
 * @module @bedform/phone-input-relay/Test/Image.test
 *
 * @file      Image.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { encodeBase64 } from "jsr:@std/encoding@1.0.10/base64";
import { Limit } from "../Source/Protocol.ts";
import type { BdsClient, Harness, PhoneClient } from "./Support/Harness.ts";
import { WithHarness } from "./Support/Harness.ts";

interface Image
{
    readonly bytes: Uint8Array;
    readonly sha256: string;
}

async function MakeImage(Length: number): Promise<Image>
{
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(Length);
    for (let Offset = 0; Offset < Length; Offset += 65_536)
    {
        crypto.getRandomValues(bytes.subarray(Offset, Math.min(Length, Offset + 65_536)));
    }

    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return { bytes, sha256: Array.from(digest, (Byte) => Byte.toString(16).padStart(2, "0")).join("") };
}

function Header(Upload: string, Image: Image, ChunkBytes: number = Limit.ImageChunkMaxBytes, Extra: Record<string, unknown> = {}): Record<string, unknown>
{
    return {
        type: "upload_start",
        upload: Upload,
        mediaType: "image/png",
        width: 800,
        height: 600,
        byteLength: Image.bytes.byteLength,
        sha256: Image.sha256,
        chunkBytes: ChunkBytes,
        ...Extra
    };
}

function Chunk(Upload: string, Image: Image, Index: number, ChunkBytes: number = Limit.ImageChunkMaxBytes): Record<string, unknown>
{
    return { type: "chunk", upload: Upload, index: Index, data: encodeBase64(Image.bytes.subarray(Index * ChunkBytes, (Index + 1) * ChunkBytes)) };
}

/** Sends every chunk, with BDS acknowledging each as it arrives. */
async function Upload(Phone: PhoneClient, Bds: BdsClient, Session: string, Id: string, Image: Image, ChunkBytes: number = Limit.ImageChunkMaxBytes): Promise<void>
{
    await Phone.Send$(Header(Id, Image, ChunkBytes));
    const chunks: number = Math.ceil(Image.bytes.byteLength / ChunkBytes);
    for (let Index = 0; Index < chunks; Index++)
    {
        await Phone.Send$(Chunk(Id, Image, Index, ChunkBytes));
        await Bds.Send$({ type: "chunk_ack", session: Session, upload: Id, index: Index });
    }
}

/** What BDS reassembled for an upload. */
function Reassembled(Bds: BdsClient, Session: string, Id: string): Uint8Array
{
    const parts = Bds.For(Session, "chunk").filter((Frame) => Frame.upload === Id).map((Frame) => Uint8Array.from(atob(Frame.data as string), (Character) => Character.charCodeAt(0)));
    const total = parts.reduce((Sum, Part) => Sum + Part.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts)
    {
        out.set(part, offset);
        offset += part.byteLength;
    }

    return out;
}

async function Paired(H: Harness, Extra: Record<string, unknown> = {}): Promise<{ bds: BdsClient; phone: PhoneClient; session: string }>
{
    return await H.Paired("image", Extra);
}

Deno.test("a 2 MiB image arrives intact in frames under the BDS cap, and acknowledgement ends the session", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await Paired(H, { image: { maxEdge: 2048 } });
    const image = await MakeImage(Limit.ImageMaxBytes);
    await Upload(phone, bds, session, "upload-0001", image);
    const start = bds.For(session, "upload_start")[0];
    assertEquals(start?.chunks, Math.ceil(Limit.ImageMaxBytes / Limit.ImageChunkMaxBytes));
    assertEquals(Reassembled(bds, session, "upload-0001"), image.bytes);
    for (const raw of bds.raw)
    {
        assert(new TextEncoder().encode(raw).byteLength <= Limit.BdsMessageMaxBytes);
    }

    const progress = phone.Of("upload_progress").at(-1);
    assertEquals(progress?.received, progress?.chunks);
    await bds.Send$({ type: "upload_result", session, upload: "upload-0001", ok: true });
    assertEquals(phone.Last("upload_result")?.ok, true);
    assertEquals(phone.Reason, "image_received");
    assertEquals(bds.Reason(session), "image_received");
}));

Deno.test("headers beyond the session's limits are rejected before forwarding", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await Paired(H, { image: { maxEdge: 512, maxBytes: 100_000 } });
    const small = await MakeImage(50_000);
    const big = await MakeImage(150_000);
    await phone.Send$(Header("too-wide", small, undefined, { width: 513 }));
    await phone.Send$(Header("too-big-01", big));
    await phone.Send$(Header("chunks-big", small, Limit.ImageChunkMaxBytes + 1));
    await phone.Send$(Header("chunks-tiny", small, 100));
    assertEquals(phone.Of("upload_result").map((Frame) => Frame.reason), [ "relay_limits", "relay_limits", "relay_limits", "relay_limits" ]);
    await phone.Send$(Header("bad-type", small, undefined, { mediaType: "image/gif" }));
    assertEquals(phone.Last("error")?.code, "malformed");
    assertEquals(bds.For(session, "upload_start").length, 0);
}));

Deno.test("out-of-order, duplicate, excess, wrong-size and over-window chunks are rejected", () => WithHarness(async (H) =>
{
    const { bds, phone } = await Paired(H);
    const image = await MakeImage(Limit.ImageChunkMaxBytes * 12);

    await phone.Send$(Header("order-0001", image));
    await phone.Send$(Chunk("order-0001", image, 1));
    assertEquals(phone.Last("upload_result")?.reason, "relay_order");
    assertEquals(bds.Last("upload_abort")?.upload, "order-0001");

    await phone.Send$(Header("dupe-00001", image));
    await phone.Send$(Chunk("dupe-00001", image, 0));
    await phone.Send$(Chunk("dupe-00001", image, 0));
    assertEquals(phone.Last("upload_result")?.reason, "relay_order");

    const reused = phone.Of("upload_result").length;
    await phone.Send$(Header("order-0001", image));
    assertEquals(phone.Of("upload_result").length, reused + 1);
    assertEquals(phone.Last("upload_result")?.reason, "relay_order");
    assert(phone.Reason === "malformed_frames" || phone.Reason === undefined);
}));

Deno.test("chunk size, excess chunks and the in-flight window are enforced", () => WithHarness(async (H) =>
{
    const first = await Paired(H);
    const image = await MakeImage(Limit.ImageChunkMaxBytes * 2 + 10);
    await first.phone.Send$(Header("size-00001", image));
    await first.phone.Send$({ type: "chunk", upload: "size-00001", index: 0, data: encodeBase64(image.bytes.subarray(0, 1_000)) });
    assertEquals(first.phone.Last("upload_result")?.reason, "relay_chunk");

    await first.phone.Send$(Header("excess-001", image));
    for (let Index = 0; Index < 3; Index++)
    {
        await first.phone.Send$(Chunk("excess-001", image, Index));
    }

    await first.phone.Send$({ type: "chunk", upload: "excess-001", index: 3, data: "AAAA" });
    assertEquals(first.phone.Last("upload_result")?.reason, "relay_chunk");
    assertEquals(first.phone.Reason, undefined);
    await first.phone.Send$(Chunk("excess-001", image, 0));
    assertEquals(first.phone.Last("error")?.code, "no_upload");
    assertEquals(first.phone.Reason, "malformed_frames");

    const second = await Paired(H);
    const large = await MakeImage(Limit.ImageChunkMaxBytes * 12);
    await second.phone.Send$(Header("window-001", large));
    for (let Index = 0; Index < Limit.InFlightChunks; Index++)
    {
        await second.phone.Send$(Chunk("window-001", large, Index));
    }

    assertEquals(second.phone.Of("upload_result").length, 0);
    await second.phone.Send$(Chunk("window-001", large, Limit.InFlightChunks));
    assertEquals(second.phone.Last("upload_result")?.reason, "relay_in_flight");
}));

Deno.test("uploads that stall or take too long are aborted without ending the session", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await Paired(H);
    const image = await MakeImage(Limit.ImageChunkMaxBytes * 3);
    await phone.Send$(Header("stall-0001", image));
    await phone.Send$(Chunk("stall-0001", image, 0));
    await bds.Send$({ type: "chunk_ack", session, upload: "stall-0001", index: 0 });
    for (let Second = 0; Second < 32; Second += 4)
    {
        await phone.Send$({ type: "heartbeat", visible: true, picker: false });
        await H.Advance(4_000, 4_000);
    }

    assertEquals(phone.Last("upload_result")?.reason, "relay_stalled");
    assertEquals(bds.Last("upload_abort")?.reason, "relay_stalled");

    await phone.Send$(Header("slow-00001", image));
    for (let Index = 0; Index < 3; Index++)
    {
        for (let Step = 0; Step < 5; Step++)
        {
            await phone.Send$({ type: "activity" });
            await phone.Send$({ type: "heartbeat", visible: true, picker: false });
            await H.Advance(5_000, 5_000);
        }

        await phone.Send$(Chunk("slow-00001", image, Index));
    }

    for (let Step = 0; Step < 10 && phone.Last("upload_result")?.upload !== "slow-00001"; Step++)
    {
        await phone.Send$({ type: "activity" });
        await phone.Send$({ type: "heartbeat", visible: true, picker: false });
        await H.Advance(5_000, 5_000);
    }

    assertEquals(phone.Last("upload_result")?.reason, "relay_too_slow");
    assertEquals((await H.Row(session))?.state, "approved");
}));

Deno.test("BDS rejections allow retries, and the third one ends the session", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await Paired(H);
    const image = await MakeImage(40_000);
    for (let Attempt = 1; Attempt <= 3; Attempt++)
    {
        const id = `retry-000${Attempt}`;
        await Upload(phone, bds, session, id, image);
        assertEquals(bds.For(session, "upload_start").at(-1)?.upload, id);
        await bds.Send$({ type: "upload_result", session, upload: id, ok: false, reason: "digest_mismatch" });
        const result = phone.Last("upload_result");
        assertEquals(result?.reason, "digest_mismatch");
        assertEquals(result?.attemptsLeft, 3 - Attempt);
        assertEquals(result?.by, "bds");
    }

    assertEquals(phone.Reason, "upload_rejections");
    assertEquals(bds.Reason(session), "upload_rejections");
    await bds.Send$({ type: "upload_result", session, upload: "retry-0003", ok: false, reason: "unknown" });
    assertEquals(bds.Last("error")?.code, "malformed");
}));

Deno.test("image and keyboard frames are rejected in sessions of the other kind", () => WithHarness(async (H) =>
{
    const image = await Paired(H);
    await image.phone.Text("hello");
    assertEquals(image.phone.Last("error")?.code, "wrong_kind");
    await image.phone.Key("Enter");
    await image.phone.Text("again");
    assertEquals(image.phone.Reason, "wrong_kind_frames");
    assertEquals(image.bds.For(image.session, "text").length, 0);

    const keyboard = await H.Paired("keyboard");
    const data = await MakeImage(2_000);
    await keyboard.phone.Send$(Header("kb-upload1", data));
    assertEquals(keyboard.phone.Last("error")?.code, "wrong_kind");
    await keyboard.bds.Send$({ type: "chunk_ack", session: keyboard.session, upload: "kb-upload1", index: 0 });
    assertEquals(keyboard.bds.Last("error")?.code, "malformed");
}));

Deno.test("after a resume an unacknowledged upload restarts from its header", () => WithHarness(async (H) =>
{
    const { bds, phone, session } = await Paired(H);
    const image = await MakeImage(Limit.ImageChunkMaxBytes * 3);
    await phone.Send$(Header("before-001", image));
    await phone.Send$(Chunk("before-001", image, 0));
    await phone.Drop(1006);

    const resumed = H.Phone(0);
    await resumed.Resume(phone.token!);
    assertEquals(resumed.Last("resumed")?.kind, "image");
    await resumed.Send$(Chunk("before-001", image, 1));
    assertEquals(resumed.Last("error")?.code, "no_upload");

    await Upload(resumed, bds, session, "after-0001", image);
    assertEquals(Reassembled(bds, session, "after-0001"), image.bytes);
    await bds.Send$({ type: "upload_result", session, upload: "after-0001", ok: true });
    assertEquals(resumed.Reason, "image_received");
}));
