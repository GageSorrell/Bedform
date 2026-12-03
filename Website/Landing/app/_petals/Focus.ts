/**
 * Depth of field for the petals. The hero's subtitle and buttons are in focus: petals over the box
 * that bounds them are sharp, and petals away from it blur, more the further away, up to a gentle
 * limit.
 */

import { Smoothstep } from "./Random";
import { Block } from "./Wind";

/** How the petals blur away from the focus. */
export const DepthOfField = Object.freeze({
  /** The strongest blur, as a CSS blur radius in px: plainly soft on an 8 to 12 px petal, not lost. */
  MaximumBlur: 2.25,
  /** Distance from the focus box over which the blur rises to its strongest, px. */
  Range: 4 * Block,
  /** Blur radii are rounded to this step, px, so the canvas reuses a few filters; the strongest is a whole number of steps. */
  Step: 0.25,
});

/** A box in hero px. */
export interface FocusBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The shortest distance from (X, Y) to Box, px; 0 inside it. */
export function DistanceToBox(X: number, Y: number, Box: FocusBox): number {
  const dx: number = Math.max(Box.left - X, 0, X - Box.right);
  const dy: number = Math.max(Box.top - Y, 0, Y - Box.bottom);
  return Math.hypot(dx, dy);
}

/**
 * The blur radius for a petal at (X, Y), CSS px: none inside Box, then easing up with the distance
 * from it to DepthOfField.MaximumBlur at DepthOfField.Range, rounded to DepthOfField.Step. With no
 * box there is nothing to focus on, and nothing blurs.
 */
export function FocusBlur(X: number, Y: number, Box: FocusBox | undefined): number {
  if (Box === undefined) {
    return 0;
  }

  const blur: number = DepthOfField.MaximumBlur * Smoothstep(0, DepthOfField.Range, DistanceToBox(X, Y, Box));
  return Math.round(blur / DepthOfField.Step) * DepthOfField.Step;
}
