/**
 * The phone input session controller: mode selection, the image acknowledgement gate, claim and proof,
 * input gating, heartbeats, countdowns, End session, unload beacons, resume and termination.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { EndCopyFor } from "../app/_phone/EndReasons";
import { TerminationReason } from "../app/_phone/Protocol";
import { PhoneSession } from "../app/_phone/Session";
import type { EncodedImage } from "../app/_phone/Upload";
import { Claimed, FakeEnvironment, FakeHttp, ImageLookup, KeyboardLookup, Settle, Token } from "./Fakes";

const Code = "1ABCDEF";

async function Started(Lookup = KeyboardLookup): Promise<{ env: FakeEnvironment; session: PhoneSession }> {
  const env: FakeEnvironment = new FakeEnvironment(new FakeHttp(Lookup));
  const session: PhoneSession = new PhoneSession(Code, env);
  await session.Start();
  await Settle();
  return { env, session };
}

async function Approved(TerminalControls: boolean = false): Promise<{ env: FakeEnvironment; session: PhoneSession }> {
  const started = await Started();
  started.env.Socket.Open();
  started.env.Socket.Push(Claimed("keyboard", TerminalControls));
  started.env.Socket.Push({ type: "status", status: "approved" });
  return started;
}

describe("mode selection and claim", () => {
  it("claims a keyboard code right after the lookup, without an acknowledgement", async () => {
    const { env, session } = await Started();
    assert.equal(env.http.lookups, 1);
    assert.equal(session.View.phase.name, "connecting");
    env.Socket.Open();
    assert.deepEqual(env.Socket.sent[0], { type: "claim", v: 1, code: Code });
  });

  it("shows the proof and keeps input disabled until approval", async () => {
    const { env, session } = await Started();
    env.Socket.Open();
    env.Socket.Push(Claimed("keyboard"));
    const phase = session.View.phase;
    assert.equal(phase.name, "pending");
    assert.equal(phase.name === "pending" ? phase.proof : undefined, "4821");
    assert.equal(session.InputEnabled, false);
    session.SetDraft("hello", false);
    session.Key({ key: "Enter", ctrl: false, alt: false });
    env.clock.Advance(1_000);
    assert.equal(env.Socket.Of("text").length, 0);
    assert.equal(env.Socket.Of("key").length, 0);

    env.Socket.Push({ type: "status", status: "approved" });
    assert.equal(session.InputEnabled, true);
    assert.equal(session.View.phase.name, "active");
  });

  it("stores the resume credential but nothing about acknowledgements", async () => {
    const { env } = await Started(ImageLookup);
    assert.equal(env.storage.items.size, 0);
  });

  it("reports an unusable code without opening a socket", async () => {
    const { env, session } = await Started({ ok: false, error: "not_found" });
    assert.deepEqual(session.View.phase, { name: "unavailable", error: "not_found" });
    assert.equal(env.sockets.length, 0);
  });
});

describe("image acknowledgement", () => {
  it("gates the claim: no socket until Accept, then the claim carries the acknowledgement", async () => {
    const { env, session } = await Started(ImageLookup);
    assert.equal(session.View.phase.name, "acknowledge");
    assert.equal(env.sockets.length, 0);
    session.AcceptAcknowledgement();
    env.Socket.Open();
    assert.deepEqual(env.Socket.sent[0], { type: "claim", v: 1, code: Code, acknowledged: true });
  });

  it("ends the session through the decline endpoint when rejected", async () => {
    const { env, session } = await Started(ImageLookup);
    session.RejectAcknowledgement(false);
    assert.deepEqual(env.http.declines, [ { code: Code, reason: "acknowledgement_declined", unloading: false } ]);
    assert.deepEqual(session.View.phase, { name: "ended", reason: "acknowledgement_declined" });
    assert.equal(env.sockets.length, 0);
  });

  it("declines with a beacon when the page is left while the dialog is open", async () => {
    const { env, session } = await Started(ImageLookup);
    session.PageHide(false);
    assert.deepEqual(env.http.declines, [ { code: Code, reason: "acknowledgement_declined", unloading: true } ]);
    assert.equal(session.View.phase.name, "ended");
  });

  it("does not decline when the page is only stored in the back-forward cache", async () => {
    const { env, session } = await Started(ImageLookup);
    session.PageHide(true);
    assert.equal(env.http.declines.length, 0);
    assert.equal(session.View.phase.name, "acknowledge");
  });

  it("shows the acknowledgement again on a reload that resumes an image session", async () => {
    const env: FakeEnvironment = new FakeEnvironment(new FakeHttp(ImageLookup));
    env.storage.setItem(`${env.storagePrefix}${Code}`, JSON.stringify({ token: Token, seq: 0 }));
    const session: PhoneSession = new PhoneSession(Code, env);
    await session.Start();
    env.Socket.Open();
    assert.deepEqual(env.Socket.sent[0], { type: "resume", v: 1, token: Token });
    env.Socket.Push({
      type: "resumed",
      session: "s",
      kind: "image",
      state: "approved",
      paused: false,
      proof: null,
      ackedSeq: 0,
      addonName: "Test Add-on",
      purpose: null,
      image: { maxEdge: 1024, maxBytes: 2_097_152 },
      terminalControls: false,
    });
    assert.equal(session.View.phase.name, "acknowledge");
    assert.equal(session.InputEnabled, false);
    session.AcceptAcknowledgement();
    assert.equal(session.View.phase.name, "active");
  });
});

describe("keyboard input", () => {
  it("coalesces live text and sends pending text before a key action", async () => {
    const { env, session } = await Approved();
    session.SetDraft("h", false);
    session.SetDraft("he", false);
    session.SetDraft("hel", false);
    session.Key({ key: "Enter", ctrl: false, alt: false });
    const input = env.Socket.sent.filter((Frame) => Frame.type === "text" || Frame.type === "key");
    assert.deepEqual(input, [
      { type: "text", seq: 1, text: "hel" },
      { type: "key", seq: 2, key: "Enter" },
    ]);
  });

  it("sends only completed IME compositions", async () => {
    const { env, session } = await Approved();
    session.SetDraft("に", true);
    session.SetDraft("にほ", true);
    env.clock.Advance(500);
    assert.equal(env.Socket.Of("text").filter((Frame) => Frame.resync !== true).length, 0);
    session.SetDraft("日本", false);
    env.clock.Advance(500);
    assert.equal(env.Socket.Of("text").at(-1)?.text, "日本");
  });

  it("preserves pasted text and emoji exactly", async () => {
    const { env, session } = await Approved();
    session.SetDraft("pasted 👩‍💻 text", false);
    env.clock.Advance(200);
    assert.equal(env.Socket.Of("text").at(-1)?.text, "pasted 👩‍💻 text");
  });

  it("sends modifiers only as given", async () => {
    const { env, session } = await Approved(true);
    session.Key({ key: "C", ctrl: true, alt: false });
    assert.deepEqual(env.Socket.Of("key").at(-1), { type: "key", seq: 1, key: "C", ctrl: true });
  });

  it("disables input while the player has left the game or is out of the area", async () => {
    const { env, session } = await Approved();
    env.Socket.Push({ type: "status", status: "paused", timer: "grace", remainingMs: 60_000 });
    assert.equal(session.InputEnabled, false);
    session.Key({ key: "Tab", ctrl: false, alt: false });
    assert.equal(env.Socket.Of("key").length, 0);
    env.Socket.Push({ type: "status", status: "resumed" });
    assert.equal(session.InputEnabled, true);

    env.Socket.Push({ type: "status", status: "warning", warning: "out_of_area", remainingMs: 20_000 });
    assert.equal(session.InputEnabled, false);
    assert.equal(session.View.outOfArea?.until, env.clock.now + 20_000);
    env.Socket.Push({ type: "status", status: "warning", warning: "out_of_area", remainingMs: null });
    assert.equal(session.InputEnabled, true);
  });

  it("resyncs the draft after a resume and visibly discards unconfirmed key actions", async () => {
    const { env, session } = await Approved();
    session.SetDraft("abc", false);
    session.Key({ key: "Enter", ctrl: false, alt: false });
    session.Key({ key: "Tab", ctrl: false, alt: false });
    env.Socket.Push({ type: "ack", seq: 2 });
    env.Socket.Drop(1006);
    assert.equal(session.View.reconnecting, true);
    assert.equal(session.InputEnabled, false);
    env.clock.Advance(250);
    const socket = env.Socket;
    socket.Open();
    assert.deepEqual(socket.sent[0], { type: "resume", v: 1, token: Token });
    socket.Push({
      type: "resumed",
      session: "s",
      kind: "keyboard",
      state: "approved",
      paused: false,
      proof: null,
      ackedSeq: 2,
      addonName: "Test Add-on",
      purpose: null,
      image: null,
      terminalControls: false,
    });
    assert.equal(session.View.reconnecting, false);
    assert.match(session.View.notice ?? "", /1 key action was not delivered/u);
    assert.deepEqual(socket.Of("text").at(-1), { type: "text", seq: 4, text: "abc", resync: true });
  });
});

describe("heartbeats and idle", () => {
  it("includes visibility and picker state in every heartbeat", async () => {
    const { env, session } = await Approved();
    assert.deepEqual(env.Socket.Of("heartbeat")[0], { type: "heartbeat", visible: true, picker: false });
    env.visible = false;
    session.VisibilityChanged();
    assert.deepEqual(env.Socket.Of("heartbeat").at(-1), { type: "heartbeat", visible: false, picker: false });
    env.clock.Advance(5_000);
    assert.equal(env.Socket.Of("heartbeat").length, 3);
  });

  it("reports an open picker or camera", async () => {
    const env: FakeEnvironment = new FakeEnvironment(new FakeHttp(ImageLookup));
    const session: PhoneSession = new PhoneSession(Code, env);
    await session.Start();
    await Settle();
    session.AcceptAcknowledgement();
    env.Socket.Open();
    env.Socket.Push(Claimed("image"));
    env.Socket.Push({ type: "status", status: "approved" });
    session.SetPicker(true);
    assert.deepEqual(env.Socket.Of("heartbeat").at(-1), { type: "heartbeat", visible: true, picker: true });
    assert.equal(env.Socket.Of("activity").length, 1);
    session.SetPicker(false);
    assert.deepEqual(env.Socket.Of("heartbeat").at(-1), { type: "heartbeat", visible: true, picker: false });
  });

  it("shows the idle countdown, and Still here sends a refill frame", async () => {
    const { env, session } = await Approved();
    env.Socket.Push({ type: "status", status: "countdown", timer: "idle", remainingMs: 30_000 });
    assert.equal(session.View.idle?.until, env.clock.now + 30_000);
    session.StillHere();
    assert.equal(env.Socket.Of("still_here").length, 1);
    assert.equal(session.View.idle, undefined);
  });
});

describe("ending", () => {
  it("ends an unclaimed keyboard session through decline", async () => {
    const env: FakeEnvironment = new FakeEnvironment(new FakeHttp(KeyboardLookup));
    const session: PhoneSession = new PhoneSession(Code, env);
    const start = session.Start();
    session.EndSession();
    await start;
    assert.deepEqual(env.http.declines, [ { code: Code, reason: "phone_ended", unloading: false } ]);
    assert.deepEqual(session.View.phase, { name: "ended", reason: "phone_ended" });
    assert.equal(env.sockets.length, 0);
  });

  it("ends a session while waiting for approval with an end frame", async () => {
    const { env, session } = await Started();
    env.Socket.Open();
    env.Socket.Push(Claimed("keyboard"));
    session.EndSession();
    assert.equal(env.Socket.Of("end").length, 1);
    assert.equal(session.View.ending, true);
    env.Socket.Push({ type: "status", status: "terminated", reason: "phone_ended" });
    assert.deepEqual(session.View.phase, { name: "ended", reason: "phone_ended" });
  });

  it("ends locally if the relay does not confirm in time", async () => {
    const { env, session } = await Approved();
    session.EndSession();
    env.clock.Advance(4_000);
    assert.deepEqual(session.View.phase, { name: "ended", reason: "phone_ended" });
  });

  it("clears the draft and the resume credential on any end, and never resumes", async () => {
    const { env, session } = await Approved();
    session.SetDraft("secret-ish", false);
    env.clock.Advance(200);
    assert.equal(env.storage.items.size, 1);
    env.Socket.Push({ type: "status", status: "terminated", reason: "idle_timeout" });
    assert.equal(session.Draft, "");
    assert.equal(env.storage.items.size, 0);
    assert.deepEqual(session.View.phase, { name: "ended", reason: "idle_timeout" });

    // A reload looks the code up again instead of resuming.
    const reloaded: PhoneSession = new PhoneSession(Code, env);
    await reloaded.Start();
    assert.equal(env.http.lookups, 2);
  });

  it("sends a bye frame and the page-closed beacon on an unpersisted pagehide", async () => {
    const { env, session } = await Approved();
    session.PageHide(false);
    assert.equal(env.Socket.Of("bye").length, 1);
    assert.deepEqual(env.http.pageClosed, [ Token ]);
    assert.equal(env.storage.items.size, 1, "a reload may resume within the closed-page budget");
  });

  it("ends when the resume credential fails", async () => {
    const { env, session } = await Approved();
    env.Socket.Drop(4401);
    assert.deepEqual(session.View.phase, { name: "ended", reason: "resume_failed" });
  });

  it("ends when the connection cannot be resumed within the window", async () => {
    const { env, session } = await Approved();
    for (let attempt = 0; attempt < 12 && session.View.phase.name !== "ended"; attempt++) {
      env.Socket.Drop(1006);
      env.clock.Advance(8_000);
    }

    assert.deepEqual(session.View.phase, { name: "ended", reason: "phone_connection_lost" });
  });

  it("ends both kinds on every relay reason: clears the draft and image, closes, and never resumes", async () => {
    const bytes: Uint8Array = new Uint8Array(40_000).map((_, Index) => Index % 251);
    const image: EncodedImage = { bytes, mediaType: "image/jpeg", width: 100, height: 50, sha256: createHash("sha256").update(bytes).digest("hex") };
    for (const reason of Object.values(TerminationReason)) {
      const keyboard = await Approved();
      keyboard.session.SetDraft("draft", false);
      keyboard.env.clock.Advance(200);
      assert.equal(keyboard.env.storage.items.size, 1);
      keyboard.env.Socket.Push({ type: "status", status: "countdown", timer: "idle", remainingMs: 20_000 });
      const socket = keyboard.env.Socket;
      socket.Push({ type: "status", status: "terminated", reason });
      assert.deepEqual(keyboard.session.View.phase, { name: "ended", reason }, reason);
      assert.equal(keyboard.session.View.idle, undefined, reason);
      assert.equal(keyboard.session.Draft, "", reason);
      assert.equal(keyboard.env.storage.items.size, 0, reason);
      assert.equal(socket.closedWith, 1000, reason);
      const sent: number = socket.sent.length;
      keyboard.session.SetDraft("late", false);
      keyboard.session.Key({ key: "Enter", ctrl: false, alt: false });
      keyboard.session.EndSession();
      keyboard.env.clock.Advance(60_000);
      assert.equal(socket.sent.length, sent, reason);
      assert.equal(keyboard.env.sockets.length, 1, `${reason}: no reconnect`);
      assert.equal(keyboard.env.http.pageClosed.length + keyboard.env.http.declines.length, 0, reason);

      const copy = EndCopyFor(reason);
      assert.ok(copy.title.length > 0 && copy.detail.length > 0, reason);
      assert.equal(copy.restart, reason !== TerminationReason.ImageReceived, reason);

      const photo = await Started(ImageLookup);
      photo.session.AcceptAcknowledgement();
      photo.env.Socket.Open();
      photo.env.Socket.Push(Claimed("image"));
      photo.env.Socket.Push({ type: "status", status: "approved" });
      photo.session.SendImage(image);
      const upload = photo.env.Socket.Of("upload_start")[0]?.upload;
      assert.equal(photo.session.View.upload.stage, "sending");
      photo.env.Socket.Push({ type: "status", status: "terminated", reason });
      assert.deepEqual(photo.session.View.phase, { name: "ended", reason }, reason);
      assert.deepEqual(photo.session.View.upload, { stage: "idle" }, `${reason}: the image is released`);
      // The view resets on its own, so look at the uploader itself: it must no longer hold the bytes.
      const held = photo.session as unknown as { readonly uploader: { readonly image: EncodedImage | undefined } };
      assert.equal(held.uploader.image, undefined, `${reason}: the image bytes are dropped`);
      const chunks: number = photo.env.Socket.Of("chunk").length;
      photo.env.Socket.Push({ type: "upload_progress", upload, received: 3, chunks: 3 });
      photo.session.SendImage(image);
      photo.session.Activity();
      photo.env.clock.Advance(60_000);
      assert.equal(photo.env.Socket.Of("chunk").length, chunks, reason);
      assert.equal(photo.env.Socket.Of("upload_start").length, 1, reason);
      assert.equal(photo.env.storage.items.size, 0, reason);
    }
  });

  it("stops sending anything after termination", async () => {
    const { env, session } = await Approved();
    const socket = env.Socket;
    socket.Push({ type: "status", status: "terminated", reason: "closed_in_game" });
    const count: number = socket.sent.length;
    session.SetDraft("late", false);
    session.Key({ key: "Enter", ctrl: false, alt: false });
    env.clock.Advance(10_000);
    assert.equal(socket.sent.length, count);
    assert.equal(socket.closedWith, 1000);
  });
});
