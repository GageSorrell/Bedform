/**
 * On-device image screening. The page classifies the exact re-encoded pixels it will send and blocks
 * the image when the combined probability of Porn, Hentai and Sexy meets the pinned threshold.
 * Screening fails closed: a model that cannot load or classify blocks sending. Images and their
 * classifications never leave the device. This is a client-side safeguard that a modified client can
 * bypass, so BDS and add-ons still treat every received image as untrusted user content.
 */

import { ScreeningThreshold } from "./Config";

/** One class probability. */
export interface Prediction {
  readonly className: string;
  readonly probability: number;
}

/** Classifies a canvas of the pixels that will be sent. */
export interface Classifier {
  Classify(Pixels: HTMLCanvasElement): Promise<readonly Prediction[]>;
}

/** The screening outcome. Scores are never shown. */
export type ScreeningOutcome = "pass" | "block" | "fail";

/** The classes whose combined probability blocks an image. */
export const BlockedClasses: readonly string[] = Object.freeze([ "Porn", "Hentai", "Sexy" ]);

/** Every class the model reports; a result missing one is treated as a failure. */
export const ModelClasses: readonly string[] = Object.freeze([ "Drawing", "Hentai", "Neutral", "Porn", "Sexy" ]);

/** Decides on a complete set of predictions; anything incomplete or not finite fails closed. */
export function Decide(Predictions: readonly Prediction[], Threshold: number = ScreeningThreshold): ScreeningOutcome {
  const byClass: Map<string, number> = new Map();
  for (const prediction of Predictions) {
    if (!Number.isFinite(prediction.probability) || prediction.probability < 0 || prediction.probability > 1) {
      return "fail";
    }

    byClass.set(prediction.className, prediction.probability);
  }

  if (ModelClasses.some((Name) => !byClass.has(Name))) {
    return "fail";
  }

  const blocked: number = BlockedClasses.reduce((Sum, Name) => Sum + (byClass.get(Name) ?? 0), 0);
  return blocked >= Threshold ? "block" : "pass";
}

/** Screens pixels with a classifier, failing closed on any error. */
export async function Screen(Load: () => Promise<Classifier>, Pixels: HTMLCanvasElement | undefined): Promise<ScreeningOutcome> {
  if (Pixels === undefined) {
    return "fail";
  }

  try {
    const classifier: Classifier = await Load();
    return Decide(await classifier.Classify(Pixels));
  } catch {
    return "fail";
  }
}

let loading: Promise<Classifier> | undefined;

/**
 * Loads the classifier once, lazily. Outside production builds (tests, local development and Vercel
 * previews) a `#screening=pass|block|fail` fragment substitutes a stub classifier. `next.config.ts`
 * inlines the flag as a literal, so production builds drop the stub module entirely.
 */
export function LoadClassifier(): Promise<Classifier> {
  loading ??= (async (): Promise<Classifier> => {
    if (process.env.BEDFORM_PHONE_TEST_HOOKS === "1") {
      const { StubClassifierFromLocation } = await import("./StubClassifier");
      const stub: Classifier | undefined = StubClassifierFromLocation();
      if (stub !== undefined) {
        return stub;
      }
    }

    const { LoadNsfwClassifier } = await import("./NsfwClassifier");
    return LoadNsfwClassifier();
  })();
  loading.catch(() => {
    // Let a later image try loading again; this one fails closed.
    loading = undefined;
  });
  return loading;
}
