/**
 * Deployment settings for the phone input page.
 */

/** The relay's function URL, ending in a slash. Endpoint names from `Endpoint` are appended. */
export const RelayBaseUrl: string = EnsureSlash(
  process.env.NEXT_PUBLIC_PHONE_INPUT_RELAY_URL
    ?? "https://nkwnabzhcopbhfjjocib.supabase.co/functions/v1/phone-input/",
);

/** `sessionStorage` key prefix for a code's resume credential, so a reload can resume. */
export const ResumeStoragePrefix = "bedform.phone-input.resume." as const;

/**
 * Screening blocks an image when the combined probability of Porn, Hentai and Sexy meets this
 * threshold. Pinned; Bedform-q56.6 tunes it.
 */
export const ScreeningThreshold = 0.3 as const;

/** The nsfwjs model, staged from the pinned package by `Tool/stage-screening-model.mjs`. */
export const ScreeningModelUrl = "/models/nsfwjs-4.4.0/mobilenet_v2_mid/model.json" as const;

/** JPEG quality for re-encoded images, then the fallback ladder used to meet the byte limit. */
export const JpegQualities: readonly number[] = Object.freeze([ 0.85, 0.75, 0.65, 0.55, 0.45 ]);

/** Each dimension step after the quality ladder shrinks both edges by this factor. */
export const DimensionStep = 0.8 as const;

/** Images are never shrunk below this longest edge to meet the byte limit. */
export const MinimumEdge = 64 as const;

/** Keyboard text snapshots are sent at most this often while typing. */
export const TextCoalesceMs = 80 as const;

function EnsureSlash(Url: string): string {
  return Url.endsWith("/") ? Url : `${Url}/`;
}
