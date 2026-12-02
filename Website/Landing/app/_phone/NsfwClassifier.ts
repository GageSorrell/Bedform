/**
 * The NSFWJS MobileNetV2Mid graph model on TensorFlow.js, self-hosted with the site (see
 * `Tool/stage-screening-model.mjs`). Imported only on demand, in image mode. WebGL is preferred, with
 * the CPU backend as the fallback.
 */

import * as tf from "@tensorflow/tfjs";
import { load } from "nsfwjs/core";

import { ScreeningModelUrl } from "./Config";
import type { Classifier, Prediction } from "./Screening";

/** Selects WebGL, or the CPU backend when WebGL is unavailable. */
async function SelectBackend(): Promise<void> {
  for (const backend of [ "webgl", "cpu" ]) {
    try {
      if (await tf.setBackend(backend)) {
        await tf.ready();
        return;
      }
    } catch {
      // Try the next backend.
    }
  }

  throw new Error("No TensorFlow.js backend is available.");
}

/** Loads the model; rejects when it cannot load, so screening fails closed. */
export async function LoadNsfwClassifier(): Promise<Classifier> {
  tf.enableProdMode();
  await SelectBackend();
  const model = await load(ScreeningModelUrl, { type: "graph" });
  return {
    async Classify(Pixels: HTMLCanvasElement): Promise<readonly Prediction[]> {
      return await model.classify(Pixels, 5);
    },
  };
}
