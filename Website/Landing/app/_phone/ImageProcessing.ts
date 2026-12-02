/**
 * Turns a chosen or captured file into a bounded still: decoded with EXIF orientation applied, first
 * frame only, downscaled so the longest edge fits the session's limit, and re-encoded through a
 * canvas, which strips EXIF, GPS and every other kind of metadata. Opaque images become JPEG and
 * images with transparency stay PNG. When the result is over the byte limit, the JPEG quality and then
 * the dimensions step down.
 */

import { DimensionStep, JpegQualities, MinimumEdge } from "./Config";
import { ImageMediaType, type ImageLimits } from "./Protocol";
import { Sha256Hex, type EncodedImage } from "./Upload";

/** One way to encode the image. */
export interface EncodeAttempt {
  readonly width: number;
  readonly height: number;
  readonly mediaType: ImageMediaType;
  /** JPEG quality; undefined for PNG. */
  readonly quality: number | undefined;
}

/** Why a file could not be prepared. Each has its own message on the page. */
export const PrepareError = Object.freeze({
  Unsupported: "unsupported",
  Undecodable: "undecodable",
  TooLarge: "too_large",
} as const);

/** A preparation error. */
export type PrepareError = typeof PrepareError[keyof typeof PrepareError];

/** The result of preparing a file. */
export type Prepared =
  | { readonly ok: true; readonly image: EncodedImage }
  | { readonly ok: false; readonly error: PrepareError };

/** The size an image of `Width` × `Height` takes when its longest edge must fit `MaxEdge`. */
export function FitEdge(Width: number, Height: number, MaxEdge: number): { width: number; height: number } {
  const scale: number = Math.min(1, MaxEdge / Math.max(Width, Height));
  return {
    width: Math.max(1, Math.round(Width * scale)),
    height: Math.max(1, Math.round(Height * scale)),
  };
}

/**
 * Every encoding to try, in order: the quality ladder at the fitted size, then the same ladder at
 * successively smaller sizes. PNG has no quality, so only its size steps down.
 */
export function* EncodeAttempts(Width: number, Height: number, MaxEdge: number, Transparent: boolean): Generator<EncodeAttempt> {
  let size: { width: number; height: number } = FitEdge(Width, Height, MaxEdge);
  while (Math.max(size.width, size.height) >= Math.min(MinimumEdge, Math.max(Width, Height))) {
    if (Transparent) {
      yield { ...size, mediaType: ImageMediaType.Png, quality: undefined };
    } else {
      for (const quality of JpegQualities) {
        yield { ...size, mediaType: ImageMediaType.Jpeg, quality };
      }
    }

    const edge: number = Math.floor(Math.max(size.width, size.height) * DimensionStep);
    if (edge < 1 || edge === Math.max(size.width, size.height)) {
      return;
    }

    size = FitEdge(Width, Height, edge);
  }
}

/** Tries each attempt until one encodes within `MaxBytes`. */
export async function EncodeWithinLimit(
  Attempts: Iterable<EncodeAttempt>,
  Encode: (Attempt: EncodeAttempt) => Promise<Uint8Array | undefined>,
  MaxBytes: number,
): Promise<{ readonly attempt: EncodeAttempt; readonly bytes: Uint8Array } | undefined> {
  for (const attempt of Attempts) {
    const bytes: Uint8Array | undefined = await Encode(attempt);
    if (bytes !== undefined && bytes.byteLength <= MaxBytes) {
      return { attempt, bytes };
    }
  }

  return undefined;
}

/** True when any pixel is not fully opaque. */
export function HasTransparency(Pixels: Uint8ClampedArray): boolean {
  for (let index = 3; index < Pixels.length; index += 4) {
    if (Pixels[index] !== 255) {
      return true;
    }
  }

  return false;
}

/** True when the file's declared type cannot be an image the page accepts. */
export function IsUnsupportedType(Type: string): boolean {
  return Type !== "" && (!Type.startsWith("image/") || Type === "image/svg+xml");
}

// ---------------------------------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------------------------------

/** A decoded source with its oriented size. */
interface Decoded {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  Release(): void;
}

/**
 * Decodes a file. An `<img>` applies EXIF orientation in every current browser and draws the first
 * frame of an animated image; `createImageBitmap` is the fallback.
 */
async function Decode(File: Blob): Promise<Decoded | undefined> {
  const url: string = URL.createObjectURL(File);
  try {
    const image: HTMLImageElement = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      return {
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        Release: () => {
          image.removeAttribute("src");
        },
      };
    }
  } catch {
    // Try createImageBitmap.
  } finally {
    URL.revokeObjectURL(url);
  }

  try {
    const bitmap: ImageBitmap = await createImageBitmap(File, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, Release: () => bitmap.close() };
  } catch {
    return undefined;
  }
}

function Canvas(Width: number, Height: number): HTMLCanvasElement {
  const canvas: HTMLCanvasElement = document.createElement("canvas");
  canvas.width = Width;
  canvas.height = Height;
  return canvas;
}

function Draw(Source: CanvasImageSource, Width: number, Height: number, Opaque: boolean): HTMLCanvasElement {
  const canvas: HTMLCanvasElement = Canvas(Width, Height);
  const context: CanvasRenderingContext2D | null = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("No 2D canvas.");
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  if (Opaque) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, Width, Height);
  }

  context.drawImage(Source, 0, 0, Width, Height);
  return canvas;
}

async function CanvasBytes(Canvas: HTMLCanvasElement, Type: string, Quality: number | undefined): Promise<Uint8Array | undefined> {
  const blob: Blob | null = await new Promise((Resolve) => Canvas.toBlob(Resolve, Type, Quality));
  if (blob === null || blob.type !== Type) {
    return undefined;
  }

  return new Uint8Array(await blob.arrayBuffer());
}

/** Prepares a chosen file for screening and upload within the session's limits. */
export async function PrepareImage(File: File, Limits: ImageLimits): Promise<Prepared> {
  if (IsUnsupportedType(File.type)) {
    return { ok: false, error: PrepareError.Unsupported };
  }

  const decoded: Decoded | undefined = await Decode(File);
  if (decoded === undefined) {
    return { ok: false, error: PrepareError.Undecodable };
  }

  try {
    const fitted = FitEdge(decoded.width, decoded.height, Limits.maxEdge);
    const probe: HTMLCanvasElement = Draw(decoded.source, fitted.width, fitted.height, false);
    const pixels: Uint8ClampedArray | undefined = probe.getContext("2d")?.getImageData(0, 0, fitted.width, fitted.height).data;
    const transparent: boolean = pixels !== undefined && HasTransparency(pixels);
    probe.width = 0;
    probe.height = 0;

    const result = await EncodeWithinLimit(
      EncodeAttempts(decoded.width, decoded.height, Limits.maxEdge, transparent),
      async (Attempt) => {
        const canvas: HTMLCanvasElement = Draw(decoded.source, Attempt.width, Attempt.height, !transparent);
        try {
          return await CanvasBytes(canvas, Attempt.mediaType, Attempt.quality);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      },
      Limits.maxBytes,
    );
    if (result === undefined) {
      return { ok: false, error: PrepareError.TooLarge };
    }

    return {
      ok: true,
      image: {
        bytes: result.bytes,
        mediaType: result.attempt.mediaType,
        width: result.attempt.width,
        height: result.attempt.height,
        sha256: await Sha256Hex(result.bytes),
      },
    };
  } catch {
    return { ok: false, error: PrepareError.Undecodable };
  } finally {
    decoded.Release();
  }
}

/**
 * Decodes the exact encoded bytes that will be sent onto a canvas, so screening sees the pixels
 * Minecraft will receive. The caller releases it with {@link ReleaseCanvas}.
 */
export async function DecodeEncoded(Image: EncodedImage): Promise<HTMLCanvasElement | undefined> {
  const decoded: Decoded | undefined = await Decode(new Blob([ Image.bytes as Uint8Array<ArrayBuffer> ], { type: Image.mediaType }));
  if (decoded === undefined) {
    return undefined;
  }

  try {
    return Draw(decoded.source, Image.width, Image.height, false);
  } finally {
    decoded.Release();
  }
}

/** Frees a canvas's pixel memory. */
export function ReleaseCanvas(Canvas: HTMLCanvasElement | undefined): void {
  if (Canvas !== undefined) {
    Canvas.width = 0;
    Canvas.height = 0;
  }
}
