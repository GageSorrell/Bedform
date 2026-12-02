/**
 * Qualifies phone input sessions on BDS against a scripted relay under a simulated clock: the open
 * frame and shorten-only timing, per-add-on connection reuse, player-scoped dispatch, keyboard order and
 * deduplication, the terminal option, image reassembly and verification with exactly-once delivery,
 * every in-game termination reason, countdown warnings, reconnection and the local QR code.
 *
 * @module bedform/Test/PhoneInput.test
 *
 * @file      PhoneInput.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures keep protocol fields in wire order and infer callback types from the contracts. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as PhoneInput from "../Source/Spatial/PhoneInput.js";
import { EncodeQr, QrPng } from "../Source/Spatial/Internal/PhoneInput/QrCode.js";
import { FakeEntity, FakePlayer, type FakeSocket, Harness } from "./PhoneInputHarness.mjs";
import { Sha256 } from "../Source/Spatial/Internal/PhoneInput/Sha256.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { encode as encodeJpeg } from "jpeg-js";
import { test } from "node:test";

/**
 * Records a session's input, images and end reasons.
 *
 * @category Testing
 * @since 1.0.0
 */
function Recorder()
{
    return {
        Inputs: [] as Array<PhoneInput.KeyboardInput>,
        Images: [] as Array<PhoneInput.PhoneImage>,
        Ends: [] as Array<string>
    };
}

/**
 * Opens and connects a keyboard session for a player.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Keyboard(H: Harness, Player: FakePlayer, Extra: Partial<PhoneInput.LiveKeyboardOptions> = {})
{
    const record = Recorder();
    const handle = PhoneInput.CreateLiveKeyboardSession({
        Player,
        AddonId: "example:notes",
        DisplayName: "Notes",
        OnInput: (Input) => void record.Inputs.push(Input),
        OnEnd: (Reason) => void record.Ends.push(Reason),
        ...Extra
    });
    const socket = await H.Ready();
    const session = H.Opened(socket);
    return { handle,
        record,
        session,
        socket };
}

/**
 * Opens, connects and approves a keyboard session.
 *
 * @category Testing
 * @since 1.0.0
 */
async function ApprovedKeyboard(H: Harness, Player: FakePlayer,
    Extra: Partial<PhoneInput.LiveKeyboardOptions> = {})
{
    const opened = await Keyboard(H, Player, Extra);
    H.Approve(opened.socket, opened.session, () => PhoneInput.InternalSession(opened.handle).Approve());
    return opened;
}

/**
 * Asserts the end reason, the terminal state and the exactly-once end callback.
 *
 * @category Testing
 * @since 1.0.0
 */
function AssertEnded(Handle: PhoneInput.LiveKeyboardSession | PhoneInput.PhoneImageRequest,
    Ends: Array<string>, Reason: string, State: PhoneInput.PhoneInputState): void
{
    assert.equal(Handle.Status.Reason, Reason);
    assert.equal(Handle.Status.State, State);
    assert.deepEqual(Ends, [ Reason ]);
}

test("open frame carries the player, kind and shorten-only effective timing", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("-4294967295");
    const { handle, socket } = await Keyboard(H, player, {
        TerminalControls: true,
        Termination: { DisconnectGrace: 600,
            MaxLifetime: 90,
            IdleBudget: { Initial: 30,
                Max: 9_000 } }
    });
    const open = socket.Of("open")[0]!;
    assert.equal(open.player, player.id);
    assert.equal(open.kind, "keyboard");
    assert.equal(open.terminalControls, true);
    assert.deepEqual(open.timing, {
        codeLifetimeMs: 300_000,
        approvalWindowMs: 45_000,
        lifetimeMs: 90_000,
        disconnectGraceMs: 60_000,
        idleInitialMs: 30_000,
        idleMaxMs: 600_000,
        closedPageMs: 20_000,
        pickerAllowanceMs: 120_000
    });
    assert.deepEqual(socket.Of("hello")[0], { addonId: "example:notes",
        addonName: "Notes",
        type: "hello",
        v: 1 });
    assert.equal(handle.Status.State, "waiting");
    assert.equal(handle.Status.Code, "1ABCDEF");
    assert.equal(handle.Status.Url, "https://bedform.dev/1ABCDEF");
    assert.equal(handle.Timing?.lifetimeMs, 90_000);
    H.Dispose();
});

test("termination settings are validated and DisconnectGrace may be 0", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const base = { Player: player,
        AddonId: "example:notes",
        DisplayName: "Notes",
        OnInput: () => undefined };
    assert.throws(() => PhoneInput.CreateLiveKeyboardSession({ ...base,
        Termination: { MaxLifetime: 0 } }), RangeError);
    assert.throws(() => PhoneInput.CreateLiveKeyboardSession({ ...base,
        Termination: { AfkTimeout: -1 } }), RangeError);
    assert.throws(() => PhoneInput.CreateLiveKeyboardSession({ ...base,
        AddonId: "Bad Id!" }), TypeError);
    assert.throws(() => PhoneInput.RequestPhoneImage({ ...base,
        OnImage: () => undefined,
        MaxEdge: 4_096 }), RangeError);
    const handle = PhoneInput.CreateLiveKeyboardSession({ ...base,
        Termination: { DisconnectGrace: 0 } });
    await H.Welcome();
    assert.equal((H.Socket.Of("open")[0]!.timing as Record<string, number>).disconnectGraceMs, 0);
    handle.Dispose();
    H.Dispose();
});

test("keyboard input arrives in order, deduplicated and acknowledged, only after approval", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await Keyboard(H, new FakePlayer("p"), { InitialText: "hi" });
    socket.Deliver({ type: "text",
        session,
        seq: 1,
        text: "too early",
        resync: false });
    assert.deepEqual(record.Inputs, []);
    H.Approve(socket, session, () => PhoneInput.InternalSession(handle).Approve());
    assert.equal(socket.Of("approve", session).length, 1);
    assert.equal(handle.Status.State, "approved");
    socket.Deliver({ type: "text",
        session,
        seq: 2,
        text: "hi",
        resync: false });
    socket.Deliver({ type: "text",
        session,
        seq: 3,
        text: "hi there",
        resync: false });
    socket.Deliver({ type: "text",
        session,
        seq: 3,
        text: "hi there",
        resync: false });
    socket.Deliver({ type: "key",
        session,
        seq: 4,
        key: "Enter",
        ctrl: false,
        alt: false });
    socket.Deliver({ type: "key",
        session,
        seq: 5,
        key: "C",
        ctrl: true,
        alt: false });
    assert.deepEqual(record.Inputs, [
        { Kind: "text",
            Text: "hi there" },
        { Kind: "key",
            Key: "Enter",
            Ctrl: false,
            Alt: false,
            Text: "hi there" }
    ]);
    assert.deepEqual(socket.Of("ack", session).map((Ack) => [ Ack.seq, Ack.changed ]),
        [ [ 1, false ], [ 2, false ], [ 3, true ], [ 3, false ], [ 4, true ], [ 5, false ] ]);
    H.Dispose();
});

test("terminal controls accept Ctrl and Alt chords", async () =>
{
    const H = new Harness();
    const { record, session, socket } =
        await ApprovedKeyboard(H, new FakePlayer("p"), { TerminalControls: true });
    socket.Deliver({ type: "key",
        session,
        seq: 1,
        key: "C",
        ctrl: true,
        alt: false });
    assert.deepEqual(record.Inputs, [ { Kind: "key",
        Key: "C",
        Ctrl: true,
        Alt: false,
        Text: "" } ]);
    H.Dispose();
});

test("both kinds share one connection per add-on and dispatch only to the owning session", async () =>
{
    const H = new Harness();
    const a = await ApprovedKeyboard(H, new FakePlayer("a"));
    const imageEnds: Array<string> = [];
    const image = PhoneInput.RequestPhoneImage({
        Player: new FakePlayer("b"),
        AddonId: "EXAMPLE:notes",
        DisplayName: "Notes",
        OnImage: () => undefined,
        OnEnd: (Reason) => void imageEnds.push(Reason)
    });
    const imageSession = H.Opened(H.Socket, "2BCDEFG");
    assert.equal(H.Sockets.length, 1);
    assert.equal(image.AddonId, "example:notes");
    H.Socket.Deliver({ type: "text",
        session: imageSession,
        seq: 9,
        text: "nope",
        resync: false });
    assert.deepEqual(a.record.Inputs, []);
    const other = PhoneInput.CreateLiveKeyboardSession({
        Player: new FakePlayer("c"),
        AddonId: "example:other",
        DisplayName: "Other",
        OnInput: () => undefined
    });
    await H.Settle();
    assert.equal(H.Sockets.length, 2);
    other.Dispose();
    H.Dispose();
});

test("a new session for the same player and add-on supersedes the older one", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const first = await ApprovedKeyboard(H, player);
    const second = await Keyboard(H, player);
    AssertEnded(first.handle, first.record.Ends, "superseded", "closed");
    first.socket.Deliver({ type: "text",
        session: first.session,
        seq: 1,
        text: "late",
        resync: false });
    assert.deepEqual(first.record.Inputs, []);
    assert.equal(second.handle.Status.State, "waiting");
    H.Dispose();
});

test("disposal, Close, proof rejection and widget removal send their reasons and end once", async () =>
{
    const H = new Harness();
    const disposed = await ApprovedKeyboard(H, new FakePlayer("a"));
    disposed.handle.Dispose();
    disposed.handle.Dispose();
    AssertEnded(disposed.handle, disposed.record.Ends, "session_disposed", "closed");
    assert.deepEqual(disposed.socket.Of("terminate", disposed.session).map((Frame) => Frame.reason),
        [ "session_disposed" ]);
    disposed.socket.Deliver({ type: "text",
        session: disposed.session,
        seq: 1,
        text: "late",
        resync: false });
    assert.deepEqual(disposed.record.Inputs, []);
    assert.equal(disposed.socket.Of("ack", disposed.session).length, 0);

    const closed = await ApprovedKeyboard(H, new FakePlayer("b"));
    PhoneInput.InternalSession(closed.handle).End(PhoneInput.TerminationReason.ClosedInGame);
    AssertEnded(closed.handle, closed.record.Ends, "closed_in_game", "closed");

    const rejected = await Keyboard(H, new FakePlayer("c"));
    rejected.socket.Deliver({ type: "status",
        session: rejected.session,
        status: "claimed",
        proof: "1234" });
    assert.equal(rejected.handle.Status.Proof, "1234");
    PhoneInput.InternalSession(rejected.handle).End(PhoneInput.TerminationReason.ProofRejected);
    AssertEnded(rejected.handle, rejected.record.Ends, "proof_rejected", "rejected");

    const widget = { Disposed: false };
    const removed = await ApprovedKeyboard(H, new FakePlayer("d"), { Widget: widget });
    widget.Disposed = true;
    H.Clock.Advance(600);
    AssertEnded(removed.handle, removed.record.Ends, "widget_removed", "closed");
    assert.deepEqual(removed.socket.Of("terminate", removed.session).map((Frame) => Frame.reason),
        [ "widget_removed" ]);
    H.Dispose();
});

test("a relay termination ends the session with its reason and drops later input", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await ApprovedKeyboard(H, new FakePlayer("p"));
    socket.Deliver({ type: "status",
        session,
        status: "countdown",
        timer: "idle",
        remainingMs: 20_000 });
    assert.deepEqual(handle.Status.Countdown, { Kind: "idle",
        RemainingMs: 20_000 });
    socket.Deliver({ type: "status",
        session,
        status: "terminated",
        reason: "idle_timeout" });
    socket.Deliver({ type: "status",
        session,
        status: "terminated",
        reason: "phone_ended" });
    socket.Deliver({ type: "text",
        session,
        seq: 1,
        text: "late",
        resync: false });
    AssertEnded(handle, record.Ends, "idle_timeout", "expired");
    assert.equal(handle.Status.Countdown, undefined);
    assert.deepEqual(record.Inputs, []);
    assert.equal(socket.Of("terminate").length, 0);
    H.Dispose();
});

/**
 * The state that each termination reason reports. Typed as a full record, so a new reason fails the
 * typecheck until it is covered here.
 *
 * @category Testing
 * @since 1.0.0
 */
const EndState = Object.freeze({
    phone_ended: "closed",
    acknowledgement_declined: "rejected",
    player_afk: "expired",
    out_of_area: "closed",
    anchor_removed: "closed",
    player_died: "closed",
    proof_rejected: "rejected",
    closed_in_game: "closed",
    session_disposed: "closed",
    prompt_disposed: "closed",
    widget_removed: "closed",
    bds_shutdown: "closed",
    player_left_before_approval: "closed",
    reconnect_grace_expired: "expired",
    proof_timeout: "expired",
    claim_abandoned: "closed",
    second_phone_claim: "rejected",
    code_expired_never_opened: "expired",
    code_expired_unclaimed: "expired",
    idle_timeout: "expired",
    page_closed: "closed",
    lifetime_reached: "expired",
    image_received: "received",
    superseded: "closed",
    bds_connection_lost: "closed",
    phone_connection_lost: "closed",
    upload_rejections: "rejected",
    wrong_kind_frames: "rejected",
    malformed_frames: "rejected",
    quota_exhausted: "rejected",
    operator_revoked: "rejected",
    admission_disabled: "rejected"
} as const satisfies Record<PhoneInput.TerminationReason, PhoneInput.PhoneInputState>);

test("every relay-reported reason ends both kinds once, with no later callbacks or chunks", async () =>
{
    assert.deepEqual(Object.keys(EndState).sort(), Object.values(PhoneInput.TerminationReason).sort());
    for (const [ reason, state ] of Object.entries(EndState))
    {
        const H = new Harness();
        if (reason !== PhoneInput.TerminationReason.ImageReceived)
        {
            const keyboard = await ApprovedKeyboard(H, new FakePlayer(`k-${ reason }`));
            keyboard.socket.Deliver({ type: "status",
                session: keyboard.session,
                status: "terminated",
                reason });
            keyboard.socket.Deliver({ type: "text",
                session: keyboard.session,
                seq: 1,
                text: "late",
                resync: false });
            keyboard.socket.Deliver({ type: "key",
                session: keyboard.session,
                seq: 2,
                key: "Enter",
                ctrl: false,
                alt: false });
            keyboard.socket.Deliver({ type: "status",
                session: keyboard.session,
                status: "terminated",
                reason: "phone_ended" });
            AssertEnded(keyboard.handle, keyboard.record.Ends, reason, state);
            assert.deepEqual(keyboard.record.Inputs, [], reason);
            assert.equal(keyboard.socket.Of("ack", keyboard.session).length, 0, reason);
            assert.equal(keyboard.socket.Of("terminate", keyboard.session).length, 0, reason);
        }

        const image = await ApprovedImage(H);
        Upload(image.socket, image.session, Png, { width: PngSide,
            height: PngSide }, 2);
        const acks = image.socket.Of("chunk_ack", image.session).length;
        image.socket.Deliver({ type: "status",
            session: image.session,
            status: "terminated",
            reason });
        Upload(image.socket, image.session, Png, { width: PngSide,
            height: PngSide });
        await Verified();
        AssertEnded(image.handle, image.record.Ends, reason, state);
        assert.equal(image.handle.Status.Progress, undefined, reason);
        assert.deepEqual(image.record.Images, [], reason);
        assert.equal(image.socket.Of("chunk_ack", image.session).length, acks, reason);
        assert.equal(image.socket.Of("upload_result", image.session).length, 0, reason);
        assert.equal(image.socket.Of("terminate", image.session).length, 0, reason);
        H.Dispose();
    }
});

test("leaving before approval ends the session at once", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const { handle, record, session, socket } = await Keyboard(H, player);
    H.Leave.Fire({ playerId: player.id });
    AssertEnded(handle, record.Ends, "player_left_before_approval", "closed");
    assert.equal(socket.Of("player_left", session).length, 1);
    H.Dispose();
});

test("leaving after approval pauses input, and rejoining within the grace resumes it", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const { handle, record, session, socket } = await ApprovedKeyboard(H, player);
    H.Leave.Fire({ playerId: player.id });
    assert.equal(handle.Status.State, "paused");
    assert.equal(handle.Status.PauseCause, "player_left");
    assert.equal(socket.Of("player_left", session).length, 1);
    socket.Deliver({ type: "text",
        session,
        seq: 1,
        text: "while away",
        resync: false });
    assert.deepEqual(record.Inputs, []);
    H.Clock.Advance(40_000);
    const rejoined = new FakePlayer("p");
    H.Spawn.Fire({ player: rejoined,
        initialSpawn: true });
    assert.equal(socket.Of("player_rejoined", session).length, 1);
    assert.equal(handle.Status.State, "approved");
    socket.Deliver({ type: "text",
        session,
        seq: 2,
        text: "back",
        resync: false });
    assert.deepEqual(record.Inputs, [ { Kind: "text",
        Text: "back" } ]);
    assert.deepEqual(record.Ends, []);
    H.Dispose();
});

test("not rejoining within the grace ends the session", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const { handle, record, session, socket } = await ApprovedKeyboard(H, player);
    H.Leave.Fire({ playerId: player.id });
    socket.Deliver({ type: "status",
        session,
        status: "countdown",
        timer: "grace",
        remainingMs: 30_000 });
    assert.equal(handle.Status.Countdown?.Kind, "grace");
    socket.Deliver({ type: "status",
        session,
        status: "terminated",
        reason: "reconnect_grace_expired" });
    AssertEnded(handle, record.Ends, "reconnect_grace_expired", "expired");

    const local = await ApprovedKeyboard(H, new FakePlayer("q"));
    H.Leave.Fire({ playerId: "q" });
    H.Clock.Advance(60_000 + 30_000 + 1);
    AssertEnded(local.handle, local.record.Ends, "reconnect_grace_expired", "expired");
    H.Dispose();
});

test("AFK ends the session after warning, and phone input or real movement counts as activity", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const { handle, record, session, socket } =
        await ApprovedKeyboard(H, player, { Termination: { AfkTimeout: 120 } });
    H.Clock.Advance(80_000);
    socket.Deliver({ type: "text",
        session,
        seq: 1,
        text: "typing",
        resync: false });
    H.Clock.Advance(80_000);
    assert.deepEqual(record.Ends, []);
    assert.equal(handle.Status.Countdown, undefined);
    player.MoveTo(0.05, 64, 0.05);
    player.Rotation = { x: 1,
        y: 1 };
    H.Clock.Advance(15_000);
    const warning = (handle.Status as PhoneInput.PhoneInputStatus).Countdown;
    assert.equal(warning?.Kind, "afk");
    assert.ok(warning!.RemainingMs <= 30_000);
    assert.ok(player.ActionBar.some((Text) => Text.includes("phone input ends in")));
    player.MoveTo(3, 64, 0);
    H.Clock.Advance(1_000);
    assert.equal(handle.Status.Countdown, undefined);
    H.Clock.Advance(120_000);
    AssertEnded(handle, record.Ends, "player_afk", "expired");
    assert.deepEqual(socket.Of("terminate", session).map((Frame) => Frame.reason), [ "player_afk" ]);
    H.Dispose();
});

test("the AFK timer runs before approval", async () =>
{
    const H = new Harness();
    const { handle, record } = await Keyboard(H, new FakePlayer("p"), { Termination: { AfkTimeout: 60 } });
    H.Clock.Advance(61_000);
    AssertEnded(handle, record.Ends, "player_afk", "expired");
    H.Dispose();
});

test("leaving the anchor range pauses with a grace that restarts on return, then ends", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const anchor = { Dimension: { id: "minecraft:overworld" },
        Location: { x: 0,
            y: 64,
            z: 0 },
        MaxDistance: 5,
        DistanceGrace: 40 };
    const { handle, record, session, socket } =
        await ApprovedKeyboard(H, player, { Termination: { Anchor: anchor } });
    player.MoveTo(10, 64, 0);
    H.Clock.Advance(500);
    assert.equal(handle.Status.State, "paused");
    assert.equal(handle.Status.PauseCause, "out_of_area");
    assert.equal(socket.Of("warning", session).at(-1)!.warning, "out_of_area");
    socket.Deliver({ type: "text",
        session,
        seq: 1,
        text: "held",
        resync: false });
    assert.deepEqual(record.Inputs, []);
    H.Clock.Advance(20_000);
    assert.equal(handle.Status.Countdown?.Kind, "distance");
    player.MoveTo(1, 64, 0);
    H.Clock.Advance(500);
    assert.equal(handle.Status.State, "approved");
    assert.equal(socket.Of("warning", session).at(-1)!.remainingMs, null);
    assert.deepEqual(record.Inputs, [ { Kind: "text",
        Text: "held" } ]);
    player.MoveTo(10, 64, 0);
    H.Clock.Advance(30_000);
    assert.deepEqual(record.Ends, []);
    H.Clock.Advance(11_000);
    AssertEnded(handle, record.Ends, "out_of_area", "closed");
    H.Dispose();
});

test("without a distance grace, leaving the range or the dimension ends the session at once", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const anchor = { Dimension: { id: "minecraft:overworld" },
        Location: { x: 0,
            y: 64,
            z: 0 },
        MaxDistance: 5 };
    const { handle, record } = await ApprovedKeyboard(H, player, { Termination: { Anchor: anchor } });
    player.dimension = { id: "minecraft:nether" };
    H.Clock.Advance(500);
    AssertEnded(handle, record.Ends, "out_of_area", "closed");
    H.Dispose();
});

test("an entity anchor follows the entity, and removing it ends the session", async () =>
{
    const H = new Harness();
    const player = new FakePlayer("p");
    const entity = new FakeEntity("e");
    const { handle, record } = await ApprovedKeyboard(H, player, { Termination: { Anchor: { Entity: entity,
        MaxDistance: 4 } } });
    entity.location = { x: 2,
        y: 64,
        z: 0 };
    H.Clock.Advance(500);
    assert.deepEqual(record.Ends, []);
    entity.isValid = false;
    H.Clock.Advance(500);
    AssertEnded(handle, record.Ends, "anchor_removed", "closed");
    H.Dispose();
});

test("death ends the session only with EndOnDeath", async () =>
{
    const H = new Harness();
    const kept = await ApprovedKeyboard(H, new FakePlayer("a"));
    const ended = await ApprovedKeyboard(H, new FakePlayer("b"), { Termination: { EndOnDeath: true } });
    H.Die.Fire({ deadEntity: { id: "a" } });
    H.Die.Fire({ deadEntity: { id: "b" } });
    assert.deepEqual(kept.record.Ends, []);
    AssertEnded(ended.handle, ended.record.Ends, "player_died", "closed");
    H.Dispose();
});

test("shutdown ends every session with bds_shutdown", async () =>
{
    const H = new Harness();
    const a = await ApprovedKeyboard(H, new FakePlayer("a"));
    const b = await Keyboard(H, new FakePlayer("b"));
    H.Shutdown.Fire({});
    AssertEnded(a.handle, a.record.Ends, "bds_shutdown", "closed");
    AssertEnded(b.handle, b.record.Ends, "bds_shutdown", "closed");
    assert.equal(a.socket.Of("terminate").length, 2);
    H.Dispose();
});

test("a lost socket resumes with its sessions, and an unrecoverable loss ends them", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await ApprovedKeyboard(H, new FakePlayer("p"));
    socket.Drop();
    H.Clock.Advance(500);
    await H.Settle();
    const second = H.Socket;
    assert.notEqual(second, socket);
    assert.deepEqual(second.Of("hello")[0]!.sessions, [ session ]);
    assert.equal(second.Of("hello")[0]!.resume, "r".repeat(43));
    second.Deliver({ type: "resumed",
        connection: "c1",
        sessions: [ { session,
            state: "approved",
            paused: false } ] });
    second.Deliver({ type: "text",
        session,
        seq: 1,
        text: "after resume",
        resync: true });
    assert.deepEqual(record.Inputs, [ { Kind: "text",
        Text: "after resume" } ]);

    H.FailConnect = true;
    second.Drop();
    H.Clock.Advance(31_000);
    await H.Settle();
    H.Clock.Advance(10_000);
    await H.Settle();
    AssertEnded(handle, record.Ends, "bds_connection_lost", "closed");
    H.Dispose();
});

/**
 * Sends an upload of encoded bytes in chunks.
 *
 * @category Testing
 * @since 1.0.0
 */
function Upload(Socket: FakeSocket, Session: string, Bytes: Uint8Array, Header: Record<string, unknown>,
    Chunks?: number): void
{
    const chunkBytes = 1_024;
    const chunks = Math.ceil(Bytes.length / chunkBytes);
    const upload = `up${ Math.random().toString(36).slice(2, 12) }`;
    Socket.Deliver({
        type: "upload_start",
        session: Session,
        upload,
        mediaType: "image/png",
        byteLength: Bytes.length,
        sha256: createHash("sha256").update(Bytes).digest("hex"),
        chunkBytes,
        chunks,
        ...Header
    });
    for (let index = 0; index < Math.min(chunks, Chunks ?? chunks); index++)
    {
        Socket.Deliver({
            type: "chunk",
            session: Session,
            upload,
            index,
            data: Buffer.from(Bytes.subarray(index * chunkBytes, (index + 1) * chunkBytes)).toString("base64")
        });
    }
}

/**
 * Opens and approves an image request.
 *
 * @category Testing
 * @since 1.0.0
 */
async function ApprovedImage(H: Harness, Extra: Partial<PhoneInput.PhoneImageOptions> = {})
{
    const record = Recorder();
    const handle = PhoneInput.RequestPhoneImage({
        Player: new FakePlayer(`i${ Math.random() }`),
        AddonId: "example:gallery",
        DisplayName: "Gallery",
        Purpose: "Your profile picture",
        OnImage: (Image) => void record.Images.push(Image),
        OnEnd: (Reason) => void record.Ends.push(Reason),
        ...Extra
    });
    const socket = await H.Ready();
    const session = H.Opened(socket);
    H.Approve(socket, session, () => PhoneInput.InternalSession(handle).Approve());
    return { handle,
        record,
        session,
        socket };
}

/**
 * Waits for asynchronous verification.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Verified(): Promise<void>
{
    await new Promise((Resolve) => setTimeout(Resolve, 20));
}

const Png = QrPng(EncodeQr("https://bedform.dev/1ABCDEF"), 4, 8);
const PngSide = (EncodeQr("https://bedform.dev/1ABCDEF").Size + 8) * 8;

test("an image is reassembled, verified, acknowledged and delivered exactly once", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await ApprovedImage(H);
    const open = socket.Of("open").at(-1)!;
    assert.deepEqual(open.image, { maxBytes: 2_097_152,
        maxEdge: 1_024,
        purpose: "Your profile picture" });
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide }, 1);
    assert.equal(handle.Status.State, "receiving");
    assert.deepEqual(handle.Status.Progress, { Received: 1,
        Total: Math.ceil(Png.length / 1_024) });
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide });
    await Verified();
    assert.equal(record.Images.length, 1);
    assert.deepEqual([ ...record.Images[0]!.Bytes ], [ ...Png ]);
    assert.equal(record.Images[0]!.MediaType, "image/png");
    assert.equal(record.Images[0]!.Width, PngSide);
    const results = socket.Of("upload_result", session);
    assert.equal(results.length, 1);
    assert.equal(results[0]!.ok, true);
    assert.equal("reason" in results[0]!, false);
    assert.equal(socket.Of("chunk_ack", session).length, Math.ceil(Png.length / 1_024) + 1);
    AssertEnded(handle, record.Ends, "image_received", "received");
    H.Dispose();
});

test("JPEG uploads are decoded and checked against their declared size", async () =>
{
    const H = new Harness();
    const pixels = Buffer.alloc(40 * 30 * 4, 200);
    const jpeg = new Uint8Array(encodeJpeg({ data: pixels,
        width: 40,
        height: 30 }, 80).data);
    const mismatch = await ApprovedImage(H);
    Upload(mismatch.socket, mismatch.session, jpeg, { mediaType: "image/jpeg",
        width: 41,
        height: 30 });
    await Verified();
    assert.deepEqual(mismatch.socket.Of("upload_result", mismatch.session).map((Frame) => Frame.reason),
        [ "dimensions_mismatch" ]);
    assert.equal(mismatch.handle.Status.State, "approved");
    Upload(mismatch.socket, mismatch.session, jpeg, { mediaType: "image/jpeg",
        width: 40,
        height: 30 });
    await Verified();
    assert.equal(mismatch.record.Images.length, 1);
    assert.equal(mismatch.record.Images[0]!.MediaType, "image/jpeg");
    H.Dispose();
});

test("digest, signature, decoder and MaxEdge failures reject with stable reasons", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await ApprovedImage(H, { MaxEdge: 512 });
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide,
        sha256: "0".repeat(64) });
    await Verified();
    const garbage = new Uint8Array(2_000).fill(7);
    Upload(socket, session, garbage, { width: 10,
        height: 10 });
    await Verified();
    const broken = Png.slice(0, 200);
    Upload(socket, session, broken, { width: 10,
        height: 10 });
    await Verified();
    Upload(socket, session, Png, { width: 1_000,
        height: 10 });
    assert.deepEqual(socket.Of("upload_result", session).map((Frame) => Frame.reason),
        [ "digest_mismatch", "unsupported_media", "decode_failed", "too_large" ]);
    assert.deepEqual(record.Images, []);
    assert.equal(handle.Status.State, "approved");
    socket.Deliver({ type: "status",
        session,
        status: "terminated",
        reason: "upload_rejections" });
    AssertEnded(handle, record.Ends, "upload_rejections", "rejected");
    H.Dispose();
});

test("termination discards partial chunks and drops later ones", async () =>
{
    const H = new Harness();
    const { handle, record, session, socket } = await ApprovedImage(H);
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide }, 2);
    const acks = socket.Of("chunk_ack", session).length;
    handle.Dispose();
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide });
    await Verified();
    assert.equal(socket.Of("chunk_ack", session).length, acks);
    assert.deepEqual(record.Images, []);
    AssertEnded(handle, record.Ends, "session_disposed", "closed");
    H.Dispose();
});

test("a relay abort discards the partial upload", async () =>
{
    const H = new Harness();
    const { handle, session, socket } = await ApprovedImage(H);
    Upload(socket, session, Png, { width: PngSide,
        height: PngSide }, 1);
    assert.equal(handle.Status.State, "receiving");
    const upload = socket.Of("chunk_ack", session)[0]!.upload;
    socket.Deliver({ type: "upload_abort",
        session,
        upload,
        reason: "relay_stalled" });
    assert.equal(handle.Status.State, "approved");
    socket.Deliver({ type: "chunk",
        session,
        upload,
        index: 1,
        data: "AAAA" });
    assert.equal(socket.Of("chunk_ack", session).length, 1);
    H.Dispose();
});

test("incremental SHA-256 matches Node for chunked input", () =>
{
    const bytes = Buffer.alloc(100_003);
    for (let index = 0; index < bytes.length; index++)
    {
        bytes[index] = index * 31 & 0xff;
    }

    const digest = new Sha256();
    for (let index = 0; index < bytes.length; index += 15_000)
    {
        digest.Update(bytes.subarray(index, index + 15_000));
    }

    assert.equal(digest.HexDigest(), createHash("sha256").update(bytes).digest("hex"));
});

test("the prompt's QR code is a high-contrast PNG of the exact public link", () =>
{
    const url = "https://bedform.dev/1ABCDEF";
    const matrix = EncodeQr(url);
    assert.equal(matrix.Version, 3);
    assert.equal(ReadQr(matrix.Modules), url);
    const png = QrPng(matrix, 4, 1);
    assert.deepEqual([ ...png.subarray(0, 8) ], [ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ]);
});

/**
 * Reads byte-mode data back from a version 1 to 9, level M symbol by undoing its format mask, data
 * mask and interleaving, independently of the encoder's own placement code.
 *
 * @category Testing
 * @since 1.0.0
 */
function ReadQr(Modules: ReadonlyArray<ReadonlyArray<boolean>>): string
{
    const size = Modules.length;
    const version = (size - 17) / 4;
    let format = 0;
    for (let index = 0; index <= 5; index++)
    {
        format |= (Modules[index]![8] ? 1 : 0) << index;
    }

    format |= (Modules[7]![8] ? 1 : 0) << 6 | (Modules[8]![8] ? 1 : 0) << 7 | (Modules[8]![7] ? 1 : 0) << 8;
    for (let index = 9; index < 15; index++)
    {
        format |= (Modules[8]![14 - index] ? 1 : 0) << index;
    }

    format ^= 0x5412;
    assert.equal(format >>> 13, 0, "level M");
    const mask = format >>> 10 & 7;
    const masked = (X: number, Y: number): boolean => [
        (X + Y) % 2 === 0, Y % 2 === 0, X % 3 === 0, (X + Y) % 3 === 0,
        (Math.floor(X / 3) + Math.floor(Y / 2)) % 2 === 0, X * Y % 2 + X * Y % 3 === 0,
        (X * Y % 2 + X * Y % 3) % 2 === 0, ((X + Y) % 2 + X * Y % 3) % 2 === 0
    ][mask]!;
    const reserved = (X: number, Y: number): boolean =>
    {
        if (X === 6 || Y === 6 || X <= 8 && Y <= 8 || X >= size - 8 && Y <= 8 || X <= 8 && Y >= size - 8)
        {
            return true;
        }

        const align = version === 1 ? [] : [ 6, version * 4 + 10 ];
        return align.some((Ax) => align.some((Ay) =>
            !(Ax === 6 && Ay === 6) && !(Ax === 6 && Ay === size - 7) && !(Ax === size - 7 && Ay === 6) &&
            Math.abs(X - Ax) <= 2 && Math.abs(Y - Ay) <= 2));
    };

    const bits: Array<number> = [];
    for (let right = size - 1; right >= 1; right -= 2)
    {
        const column = right <= 6 ? right - 1 : right;
        const upward = (column + 1 & 2) === 0;
        for (let step = 0; step < size; step++)
        {
            const y = upward ? size - 1 - step : step;
            for (const x of [ column, column - 1 ])
            {
                if (!reserved(x, y))
                {
                    bits.push(Modules[y]![x]! !== masked(x, y) ? 1 : 0);
                }
            }
        }

        right = column;
    }

    const blocks = [ 0, 1, 1, 1, 2, 2, 4, 4, 4, 5 ][version]!;
    const ecc = [ 0, 10, 16, 26, 18, 24, 16, 18, 22, 22 ][version]!;
    const codewords: Array<number> = [];
    for (let index = 0; index + 8 <= bits.length; index += 8)
    {
        codewords.push(bits.slice(index, index + 8).reduce((Byte, Bit) => Byte << 1 | Bit, 0));
    }

    const raw = codewords.length;
    const shortLength = Math.floor(raw / blocks);
    const shortBlocks = blocks - raw % blocks;
    const data: Array<Array<number>> = Array.from({ length: blocks }, () => []);
    let at = 0;
    for (let index = 0; index <= shortLength - ecc; index++)
    {
        for (let block = 0; block < blocks; block++)
        {
            if (index < shortLength - ecc + (block < shortBlocks ? 0 : 1))
            {
                data[block]!.push(codewords[at++]!);
            }
        }
    }

    const stream = data.flat().flatMap((Byte) => Array.from({ length: 8 }, (_, Bit) => Byte >>> 7 - Bit & 1));
    const read = (Offset: number, Length: number): number =>
        stream.slice(Offset, Offset + Length).reduce((V, B) => V << 1 | B, 0);
    assert.equal(read(0, 4), 0b0100, "byte mode");
    const length = read(4, 8);
    return Buffer.from(Array.from({ length }, (_, Index) => read(12 + Index * 8, 8))).toString("utf8");
}
