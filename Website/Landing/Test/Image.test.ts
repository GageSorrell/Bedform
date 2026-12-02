/**
 * Image preparation limits, screening decisions with stub classifiers, and the chunked upload with
 * progress, retry and success.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { EncodeAttempts, EncodeWithinLimit, FitEdge, HasTransparency, IsUnsupportedType } from "../app/_phone/ImageProcessing";
import { Decide, Screen, type Classifier } from "../app/_phone/Screening";
import { PhoneSession } from "../app/_phone/Session";
import { StubClassifier } from "../app/_phone/StubClassifier";
import { Base64, Sha256Hex, Uploader, type EncodedImage, type UploadView } from "../app/_phone/Upload";
import { Claimed, FakeEnvironment, FakeHttp, ImageLookup, Settle } from "./Fakes";

const Pixels = {} as HTMLCanvasElement;

describe("preparation", () => {
  it("downscales so the longest edge fits MaxEdge, keeping the aspect ratio", () => {
    assert.deepEqual(FitEdge(4032, 3024, 1024), { width: 1024, height: 768 });
    assert.deepEqual(FitEdge(3024, 4032, 1024), { width: 768, height: 1024 });
    assert.deepEqual(FitEdge(640, 480, 1024), { width: 640, height: 480 }, "never upscales");
  });

  it("starts with JPEG at quality 0.85, lowers quality, then dimensions", () => {
    const attempts = [ ...EncodeAttempts(4000, 3000, 1024, false) ];
    assert.deepEqual(attempts[0], { width: 1024, height: 768, mediaType: "image/jpeg", quality: 0.85 });
    assert.deepEqual(attempts.slice(0, 5).map((Attempt) => Attempt.quality), [ 0.85, 0.75, 0.65, 0.55, 0.45 ]);
    assert.ok(attempts.slice(0, 5).every((Attempt) => Attempt.width === 1024));
    assert.deepEqual(attempts[5], { width: 819, height: 614, mediaType: "image/jpeg", quality: 0.85 });
    assert.ok(attempts.every((Attempt) => Math.max(Attempt.width, Attempt.height) >= 64));
  });

  it("keeps images with transparency as PNG and only shrinks them", () => {
    const attempts = [ ...EncodeAttempts(2000, 1000, 1024, true) ];
    assert.ok(attempts.every((Attempt) => Attempt.mediaType === "image/png" && Attempt.quality === undefined));
    assert.deepEqual(attempts.slice(0, 2).map((Attempt) => Attempt.width), [ 1024, 819 ]);
  });

  it("takes the first attempt within the byte limit, or fails", async () => {
    const sizes: Map<number, number> = new Map([ [ 0.85, 3_000 ], [ 0.75, 2_500 ], [ 0.65, 1_900 ] ]);
    const fitted = await EncodeWithinLimit(
      EncodeAttempts(2000, 1500, 1024, false),
      async (Attempt) => new Uint8Array(sizes.get(Attempt.quality ?? 0) ?? 10_000),
      2_000,
    );
    assert.equal(fitted?.attempt.quality, 0.65);
    assert.equal(fitted?.attempt.width, 1024);

    const never = await EncodeWithinLimit(EncodeAttempts(2000, 1500, 1024, false), async () => new Uint8Array(5_000), 100);
    assert.equal(never, undefined);
  });

  it("detects transparency from alpha", () => {
    assert.equal(HasTransparency(new Uint8ClampedArray([ 1, 2, 3, 255, 4, 5, 6, 255 ])), false);
    assert.equal(HasTransparency(new Uint8ClampedArray([ 1, 2, 3, 255, 4, 5, 6, 0 ])), true);
  });

  it("rejects files that are not images, and SVG", () => {
    assert.equal(IsUnsupportedType("application/pdf"), true);
    assert.equal(IsUnsupportedType("image/svg+xml"), true);
    assert.equal(IsUnsupportedType("image/heic"), false);
    assert.equal(IsUnsupportedType(""), false, "unknown types are tried and fail on decode");
  });
});

describe("screening", () => {
  it("passes, blocks and fails closed with stub classifiers", async () => {
    assert.equal(await Screen(async () => StubClassifier("pass"), Pixels), "pass");
    assert.equal(await Screen(async () => StubClassifier("block"), Pixels), "block");
    assert.equal(await Screen(async () => StubClassifier("fail"), Pixels), "fail");
  });

  it("fails closed when the model cannot load or there are no pixels", async () => {
    assert.equal(await Screen(async () => Promise.reject(new Error("load")), Pixels), "fail");
    assert.equal(await Screen(async () => StubClassifier("pass"), undefined), "fail");
  });

  it("blocks when Porn, Hentai and Sexy together reach the threshold of 0.30", () => {
    const Predictions = (Porn: number, Hentai: number, Sexy: number) => [
      { className: "Porn", probability: Porn },
      { className: "Hentai", probability: Hentai },
      { className: "Sexy", probability: Sexy },
      { className: "Neutral", probability: Math.max(0, 1 - Porn - Hentai - Sexy) },
      { className: "Drawing", probability: 0 },
    ];
    assert.equal(Decide(Predictions(0.1, 0.1, 0.1)), "block");
    assert.equal(Decide(Predictions(0.1, 0.1, 0.09)), "pass");
    assert.equal(Decide(Predictions(0, 0, 0.3)), "block");
  });

  it("fails closed on incomplete or invalid predictions", () => {
    assert.equal(Decide([ { className: "Neutral", probability: 1 } ]), "fail");
    assert.equal(Decide([
      { className: "Porn", probability: Number.NaN },
      { className: "Hentai", probability: 0 },
      { className: "Sexy", probability: 0 },
      { className: "Neutral", probability: 1 },
      { className: "Drawing", probability: 0 },
    ]), "fail");
  });

  it("classifies with a classifier that sees exactly the pixels passed", async () => {
    let seen: unknown;
    const classifier: Classifier = { Classify: async (Canvas) => { seen = Canvas; return StubClassifier("pass").Classify(Canvas); } };
    await Screen(async () => classifier, Pixels);
    assert.equal(seen, Pixels);
  });
});

function Image(ByteLength: number): EncodedImage {
  const bytes: Uint8Array = new Uint8Array(ByteLength).map((_, Index) => Index % 251);
  return { bytes, mediaType: "image/jpeg", width: 100, height: 50, sha256: createHash("sha256").update(bytes).digest("hex") };
}

describe("upload", () => {
  it("computes the SHA-256 digest and base64 the relay expects", async () => {
    const bytes: Uint8Array = new Uint8Array([ 0, 1, 2, 250, 255 ]);
    assert.equal(await Sha256Hex(bytes), createHash("sha256").update(bytes).digest("hex"));
    assert.equal(Base64(bytes), Buffer.from(bytes).toString("base64"));
  });

  it("sends a header, then at most 8 unacknowledged ordered chunks, pumping on progress", () => {
    const sent: Record<string, unknown>[] = [];
    const views: UploadView[] = [];
    const uploader: Uploader = new Uploader((Frame) => { sent.push(Frame as unknown as Record<string, unknown>); return true; }, (View) => views.push(View), () => "upload-1");
    const image: EncodedImage = Image(15_000 * 10 + 7);
    uploader.Start(image);
    assert.deepEqual(sent[0], {
      type: "upload_start",
      upload: "upload-1",
      mediaType: "image/jpeg",
      width: 100,
      height: 50,
      byteLength: 150_007,
      sha256: image.sha256,
      chunkBytes: 15_000,
    });
    assert.equal(sent.filter((Frame) => Frame.type === "chunk").length, 8);
    uploader.Progress({ type: "upload_progress", upload: "upload-1", received: 3, chunks: 11 });
    const chunks = sent.filter((Frame) => Frame.type === "chunk");
    assert.deepEqual(chunks.map((Frame) => Frame.index), [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ]);
    assert.equal(Buffer.from(String(chunks[10]?.data), "base64").byteLength, 7);
    const reassembled: Buffer = Buffer.concat(chunks.map((Frame) => Buffer.from(String(Frame.data), "base64")));
    assert.deepEqual(new Uint8Array(reassembled), image.bytes);
    assert.deepEqual(views.at(-1), { stage: "sending", received: 3, chunks: 11 });
  });

  it("retries with a fresh upload ID after a rejection, then reports success", () => {
    const sent: Record<string, unknown>[] = [];
    let id: number = 0;
    const uploader: Uploader = new Uploader((Frame) => { sent.push(Frame as unknown as Record<string, unknown>); return true; }, () => undefined, () => `upload-${++id}`);
    uploader.Start(Image(2_000));
    uploader.Result({ type: "upload_result", upload: "upload-1", ok: false, reason: "digest_mismatch", attemptsLeft: 2, by: "bds" });
    assert.deepEqual(uploader.View, { stage: "rejected", reason: "digest_mismatch", by: "bds", attemptsLeft: 2 });
    uploader.Retry();
    assert.equal(sent.filter((Frame) => Frame.type === "upload_start").at(-1)?.upload, "upload-2");
    uploader.Result({ type: "upload_result", upload: "upload-1", ok: true, by: "bds" });
    assert.equal(uploader.View.stage, "sending", "results for an older upload are ignored");
    uploader.Result({ type: "upload_result", upload: "upload-2", ok: true, by: "bds" });
    assert.deepEqual(uploader.View, { stage: "accepted" });
  });

  it("restarts an unfinished upload from its header after a resume, then ends on image_received", async () => {
    const env: FakeEnvironment = new FakeEnvironment(new FakeHttp(ImageLookup));
    const session: PhoneSession = new PhoneSession("1ABCDEF", env);
    await session.Start();
    await Settle();
    session.AcceptAcknowledgement();
    env.Socket.Open();
    env.Socket.Push(Claimed("image"));

    session.SendImage(Image(40_000));
    assert.equal(env.Socket.Of("upload_start").length, 0, "no image input before approval");
    env.Socket.Push({ type: "status", status: "approved" });
    session.SendImage(Image(40_000));
    const first = env.Socket.Of("upload_start")[0]?.upload;
    assert.equal(env.Socket.Of("chunk").length, 3);

    env.Socket.Drop(1006);
    env.clock.Advance(250);
    env.Socket.Open();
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
    const restarted = env.Socket.Of("upload_start")[0]?.upload;
    assert.notEqual(restarted, first);
    assert.equal(env.Socket.Of("chunk").length, 3);

    env.Socket.Push({ type: "upload_progress", upload: restarted, received: 3, chunks: 3 });
    env.Socket.Push({ type: "upload_result", upload: restarted, ok: true, by: "bds" });
    assert.deepEqual(session.View.upload, { stage: "accepted" });
    env.Socket.Push({ type: "status", status: "terminated", reason: "image_received" });
    assert.deepEqual(session.View.phase, { name: "ended", reason: "image_received" });
    assert.deepEqual(session.View.upload, { stage: "idle" }, "the image is released");
  });
});
