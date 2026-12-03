/**
 * The feature matrix of the companion page: what each way of playing Bedrock supports.
 */

/** Ways of playing, left to right; the last is the recommended one. */
export const Setups = Object.freeze([
  "Console",
  "Console + Bedform",
  "PC",
  "PC + Bedform",
  "PC + Bedform Launcher and app (recommended)",
] as const);

/** A feature that some setups support, with one entry per setup, in the order of `Setups`. */
export interface Feature {
  readonly name: string;
  readonly support: readonly boolean[];
}

/** The features that differ between setups. A placeholder until the article is written. */
export const Features: readonly Feature[] = Object.freeze([
  { name: "Example feature", support: [ false, false, false, true, true ] },
]);
