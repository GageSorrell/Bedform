/**
 * Uploads one encoded image through the relay's chunk protocol: a header with a fresh upload ID and
 * the SHA-256 digest, then ordered base64 chunks with at most `Limit.InFlightChunks` unacknowledged.
 */

import { ChunkCount, ChunkSize, Limit, type ImageMediaType, type PhoneFrame, type RelayToPhone, type UploadRejection } from "./Protocol";

/** An image that passed screening, ready to send. */
export interface EncodedImage {
  readonly bytes: Uint8Array;
  readonly mediaType: ImageMediaType;
  readonly width: number;
  readonly height: number;
  /** Lowercase hex SHA-256 of `bytes`. */
  readonly sha256: string;
}

/** Progress of the current upload, as the page shows it. */
export type UploadView =
  | { readonly stage: "idle" }
  | { readonly stage: "sending"; readonly received: number; readonly chunks: number }
  | {
    readonly stage: "rejected";
    readonly reason: UploadRejection | undefined;
    readonly by: "relay" | "bds";
    readonly attemptsLeft: number | undefined;
  }
  | { readonly stage: "accepted" };

/** Sends upload frames; returns false when the socket cannot take one now. */
export type SendUploadFrame = (Frame: PhoneFrame.UploadStart | PhoneFrame.Chunk) => boolean;

/** Lowercase hex SHA-256 digest. */
export async function Sha256Hex(Bytes: Uint8Array): Promise<string> {
  const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", Bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (Byte) => Byte.toString(16).padStart(2, "0")).join("");
}

/** Standard base64 of a byte range. */
export function Base64(Bytes: Uint8Array): string {
  let binary: string = "";
  for (let index = 0; index < Bytes.length; index += 0x2000) {
    binary += String.fromCharCode(...Bytes.subarray(index, index + 0x2000));
  }

  return btoa(binary);
}

/** A fresh URL-safe upload ID. */
export function NewUploadId(): string {
  const bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(16));
  return Base64(bytes).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

/** Drives at most one upload at a time. */
export class Uploader {
  private image: EncodedImage | undefined;
  private upload: string | undefined;
  private chunks: number = 0;
  private next: number = 0;
  private received: number = 0;
  private view: UploadView = { stage: "idle" };

  public constructor(
    private readonly send: SendUploadFrame,
    private readonly changed: (View: UploadView) => void,
    private readonly newId: () => string = NewUploadId,
    private readonly chunkBytes: number = Limit.ImageChunkMaxBytes,
  ) {}

  /** The current progress. */
  public get View(): UploadView {
    return this.view;
  }

  /** True while an upload has started and BDS has not accepted it. */
  public get Unfinished(): boolean {
    return this.view.stage === "sending";
  }

  /** Starts (or restarts, with a fresh ID) the upload of `Image`. */
  public Start(Image: EncodedImage): void {
    this.image = Image;
    this.upload = this.newId();
    this.chunks = ChunkCount(Image.bytes.byteLength, this.chunkBytes);
    this.next = 0;
    this.received = 0;
    const header: PhoneFrame.UploadStart = {
      type: "upload_start",
      upload: this.upload,
      mediaType: Image.mediaType,
      width: Image.width,
      height: Image.height,
      byteLength: Image.bytes.byteLength,
      sha256: Image.sha256,
      chunkBytes: this.chunkBytes,
    };
    this.SetView({ stage: "sending", received: 0, chunks: this.chunks });
    if (this.send(header)) {
      this.Pump();
    }
  }

  /** Restarts an unfinished upload from its header, as after a resume. */
  public Restart(): void {
    if (this.Unfinished && this.image !== undefined) {
      this.Start(this.image);
    }
  }

  /** Retries after a rejection. */
  public Retry(): void {
    if (this.view.stage === "rejected" && this.image !== undefined) {
      this.Start(this.image);
    }
  }

  /** Handles `upload_progress`. */
  public Progress(Frame: RelayToPhone.UploadProgress): void {
    if (Frame.upload !== this.upload || this.view.stage !== "sending") {
      return;
    }

    this.received = Math.max(this.received, Math.min(Frame.received, this.chunks));
    this.SetView({ stage: "sending", received: this.received, chunks: this.chunks });
    this.Pump();
  }

  /** Handles `upload_result`. */
  public Result(Frame: RelayToPhone.UploadResult): void {
    if (Frame.upload !== this.upload) {
      return;
    }

    if (Frame.ok) {
      this.SetView({ stage: "accepted" });
      return;
    }

    this.SetView({ stage: "rejected", reason: Frame.reason, by: Frame.by, attemptsLeft: Frame.attemptsLeft });
  }

  /** Releases the image and resets. */
  public Clear(): void {
    this.image = undefined;
    this.upload = undefined;
    this.chunks = 0;
    this.next = 0;
    this.received = 0;
    this.view = { stage: "idle" };
  }

  private Pump(): void {
    const image: EncodedImage | undefined = this.image;
    const upload: string | undefined = this.upload;
    if (image === undefined || upload === undefined) {
      return;
    }

    while (this.next < this.chunks && this.next - this.received < Limit.InFlightChunks) {
      const start: number = this.next * this.chunkBytes;
      const size: number = ChunkSize(image.bytes.byteLength, this.chunkBytes, this.next);
      const data: string = Base64(image.bytes.subarray(start, start + size));
      if (!this.send({ type: "chunk", upload, index: this.next, data })) {
        return;
      }

      this.next++;
    }
  }

  private SetView(View: UploadView): void {
    this.view = View;
    this.changed(View);
  }
}
