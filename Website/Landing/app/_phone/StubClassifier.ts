/**
 * Test hook: a stub classifier that forces a screening pass, block or failure. Only imported behind a
 * condition that production builds inline as `false`, so it never ships to bedform.dev.
 */

import type { Classifier, Prediction } from "./Screening";

/** Marks builds that contain the stub, so a production build can be checked for its absence. */
export const StubClassifierMarker = "bedform-screening-stub-classifier" as const;

const Pass: readonly Prediction[] = [
  { className: "Neutral", probability: 0.9 },
  { className: "Drawing", probability: 0.07 },
  { className: "Sexy", probability: 0.01 },
  { className: "Porn", probability: 0.01 },
  { className: "Hentai", probability: 0.01 },
];

const Block: readonly Prediction[] = [
  { className: "Neutral", probability: 0.5 },
  { className: "Drawing", probability: 0.1 },
  { className: "Sexy", probability: 0.2 },
  { className: "Porn", probability: 0.1 },
  { className: "Hentai", probability: 0.1 },
];

/** A stub for an outcome. */
export function StubClassifier(Outcome: "pass" | "block" | "fail"): Classifier {
  return {
    async Classify(): Promise<readonly Prediction[]> {
      if (Outcome === "fail") {
        throw new Error(StubClassifierMarker);
      }

      return Outcome === "pass" ? Pass : Block;
    },
  };
}

/** The stub that the page's `#screening=` fragment asks for, if any. */
export function StubClassifierFromLocation(): Classifier | undefined {
  const outcome: string | null = new URLSearchParams(window.location.hash.slice(1)).get("screening");
  return outcome === "pass" || outcome === "block" || outcome === "fail" ? StubClassifier(outcome) : undefined;
}
