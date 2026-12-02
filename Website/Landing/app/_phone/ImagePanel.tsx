"use client";

/**
 * Image mode: Choose photo or Take photo, preparation within the session's limits, on-device
 * screening of the exact pixels to be sent, a preview, and the upload with progress, retry and
 * success. The image stays in this tab's memory and is released when it is replaced, sent, or the
 * session ends.
 */

import { Button } from "@bedform/ui/button";
import { ProgressBar } from "@bedform/ui/progress-bar";
import { useEffect, useRef, useState } from "react";

import { DecodeEncoded, PrepareError, PrepareImage, ReleaseCanvas } from "./ImageProcessing";
import { Limit, UploadRejection, type ImageLimits } from "./Protocol";
import { LoadClassifier, Screen } from "./Screening";
import type { PhoneSession, SessionView } from "./Session";
import type { EncodedImage } from "./Upload";

type Stage =
  | { readonly name: "choose" }
  | { readonly name: "working"; readonly label: string }
  | { readonly name: "problem"; readonly message: string }
  | { readonly name: "ready"; readonly image: EncodedImage; readonly url: string };

const BlockedMessage = "This image can't be sent. Choose another." as const;

const ProblemMessage: Readonly<Record<PrepareError, string>> = Object.freeze({
  [PrepareError.Unsupported]: "That file type isn't supported. Choose a photo or another image.",
  [PrepareError.Undecodable]: "That file couldn't be opened as an image. Choose another.",
  [PrepareError.TooLarge]: "That image couldn't be made small enough to send. Choose another.",
});

const ScreeningUnavailable =
  "This phone couldn't check the image, so it can't be sent. Try again, or try another browser." as const;

/** Plain-language upload rejections. */
function RejectionMessage(Reason: UploadRejection | undefined): string {
  switch (Reason) {
    case UploadRejection.RelayStalled:
    case UploadRejection.RelayTooSlow:
      return "The upload was too slow.";
    case UploadRejection.RelayReplaced:
      return "The upload was interrupted.";
    case UploadRejection.DigestMismatch:
    case UploadRejection.LengthMismatch:
      return "The image arrived damaged.";
    case UploadRejection.DecodeFailed:
    case UploadRejection.UnsupportedMedia:
      return "Minecraft couldn't read the image.";
    case UploadRejection.DimensionsMismatch:
    case UploadRejection.TooLarge:
    case UploadRejection.RelayLimits:
      return "The image was larger than this request allows.";
    default:
      return "The image wasn't accepted.";
  }
}

export function ImagePanel({ session, view, enabled, limits }: {
  readonly session: PhoneSession;
  readonly view: SessionView;
  readonly enabled: boolean;
  readonly limits: ImageLimits;
}) {
  const [ stage, setStage ] = useState<Stage>({ name: "choose" });
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const generation = useRef<number>(0);
  const upload = view.upload;

  // Load the model lazily, only in image mode, while the player is still choosing.
  useEffect(() => {
    void LoadClassifier().catch(() => undefined);
  }, []);

  // The panel goes away when the session ends. Invalidate any selection still being prepared or
  // screened, so it never creates a preview that nothing would release.
  useEffect(() => () => {
    generation.current++;
  }, []);

  // Release the preview whenever it is replaced or the panel goes away.
  useEffect(() => {
    if (stage.name !== "ready") {
      return;
    }

    const url: string = stage.url;
    return () => URL.revokeObjectURL(url);
  }, [ stage ]);

  // The picker or camera closed without a selection (where `cancel` is unsupported, returning to the
  // page ends the report shortly after).
  useEffect(() => {
    const returned = (): void => {
      if (document.visibilityState === "visible") {
        window.setTimeout(() => session.SetPicker(false), 1_500);
      }
    };
    document.addEventListener("visibilitychange", returned);
    window.addEventListener("focus", returned);
    return () => {
      document.removeEventListener("visibilitychange", returned);
      window.removeEventListener("focus", returned);
      session.SetPicker(false);
    };
  }, [ session ]);

  // A picker closed without a selection fires `cancel`, which React does not type for inputs.
  useEffect(() => {
    const inputs = [ library.current, camera.current ].filter((Input): Input is HTMLInputElement => Input !== null);
    const cancelled = (): void => session.SetPicker(false);
    for (const input of inputs) {
      input.addEventListener("cancel", cancelled);
    }

    return () => {
      for (const input of inputs) {
        input.removeEventListener("cancel", cancelled);
      }
    };
  }, [ session ]);

  const open = (Input: HTMLInputElement | null): void => {
    if (Input === null || !enabled) {
      return;
    }

    Input.value = "";
    session.SetPicker(true);
    Input.click();
  };

  const chosen = async (Input: HTMLInputElement): Promise<void> => {
    session.SetPicker(false);
    const file: File | undefined = Input.files?.[0];
    Input.value = "";
    if (file === undefined) {
      return;
    }

    const current: number = ++generation.current;
    const stale = (): boolean => current !== generation.current;
    session.ClearImage();
    setStage({ name: "working", label: "Preparing the image…" });
    session.Activity();
    const prepared = await PrepareImage(file, limits);
    if (stale()) {
      return;
    }

    if (!prepared.ok) {
      setStage({ name: "problem", message: ProblemMessage[prepared.error] });
      return;
    }

    setStage({ name: "working", label: "Checking the image…" });
    session.Activity();
    const pixels: HTMLCanvasElement | undefined = await DecodeEncoded(prepared.image);
    const outcome = await Screen(LoadClassifier, pixels);
    ReleaseCanvas(pixels);
    if (stale()) {
      return;
    }

    session.Activity();
    if (outcome === "pass") {
      const url: string = URL.createObjectURL(new Blob([ prepared.image.bytes as Uint8Array<ArrayBuffer> ], { type: prepared.image.mediaType }));
      setStage({ name: "ready", image: prepared.image, url });
    } else {
      setStage({ name: "problem", message: outcome === "block" ? BlockedMessage : ScreeningUnavailable });
    }
  };

  const chooseAnother = (): void => {
    generation.current++;
    session.ClearImage();
    setStage({ name: "choose" });
  };

  const busy: boolean = stage.name === "working" || upload.stage === "sending" || upload.stage === "accepted";

  return (
    <section className="phone-image" aria-label="Image">
      <input
        ref={library}
        type="file"
        accept="image/*"
        hidden
        onChange={(Event) => void chosen(Event.currentTarget)}
      />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(Event) => void chosen(Event.currentTarget)}
      />

      {stage.name === "choose" || stage.name === "problem" ? (
        <>
          {stage.name === "problem" ? <p className="phone-problem" role="alert">{stage.message}</p> : null}
          <div className="phone-actions">
            <Button type="button" className="phone-touch" disabled={!enabled} onClick={() => open(library.current)}>
              Choose photo
            </Button>
            <Button type="button" className="phone-touch" color="secondary" disabled={!enabled} onClick={() => open(camera.current)}>
              Take photo
            </Button>
          </div>
          <p className="phone-hint">
            {view.phase.name === "active"
              ? "Your phone checks the image before it is sent. Images are resized and their location and other details are removed."
              : "You can choose an image once the phone is approved in Minecraft."}
          </p>
        </>
      ) : null}

      {stage.name === "working" ? (
        <p className="phone-working" role="status">
          <span className="ore-button-spinner" aria-hidden="true" /> {stage.label}
        </p>
      ) : null}

      {stage.name === "ready" ? (
        <div className="phone-preview">
          <img src={stage.url} alt="The image to send" width={stage.image.width} height={stage.image.height} />

          {upload.stage === "sending" ? (
            <div className="phone-progress" role="status">
              <label htmlFor="phone-upload-progress">
                Sending to Minecraft… {Math.round(upload.received / Math.max(1, upload.chunks) * 100)}%
              </label>
              <ProgressBar id="phone-upload-progress" max={upload.chunks} value={upload.received} />
            </div>
          ) : null}

          {upload.stage === "accepted" ? <p className="phone-success" role="status">Minecraft received your image.</p> : null}

          {upload.stage === "rejected" ? (
            <p className="phone-problem" role="alert">
              {RejectionMessage(upload.reason)}{" "}
              {upload.by === "bds" && upload.attemptsLeft !== undefined
                ? upload.attemptsLeft <= 0
                  ? "The session will end."
                  : `${upload.attemptsLeft} ${upload.attemptsLeft === 1 ? "attempt" : "attempts"} left.`
                : "You can try again."}
            </p>
          ) : null}

          <div className="phone-actions">
            {upload.stage === "rejected" ? (
              <Button type="button" className="phone-touch" disabled={!enabled} onClick={() => session.RetryUpload()}>
                Try again
              </Button>
            ) : (
              <Button
                type="button"
                className="phone-touch"
                disabled={!enabled || busy}
                loading={upload.stage === "sending"}
                onClick={() => session.SendImage(stage.image)}
              >
                Send to Minecraft
              </Button>
            )}
            <Button type="button" className="phone-touch" color="secondary" disabled={busy} onClick={chooseAnother}>
              Choose another
            </Button>
          </div>
          <p className="phone-hint">
            If Minecraft rejects the image {Limit.UploadRejections} times, the session ends.
          </p>
        </div>
      ) : null}
    </section>
  );
}
