/**
 * Pixel sprites for the hero petals. Like Bedrock's cherry petal atlas, there are four 3 by 3 texel
 * shapes in three tints, but the patterns are drawn here, and the tints are sampled from the lit
 * blossoms in the hero loop.
 */

import { CherryLeavesParticle } from "./Simulation";

/**
 * One 3 by 3 shape per atlas column, rows top to bottom: "." is clear, "h" highlight, "b" body and
 * "s" shade. Columns 0 and 1 are drawn at Bedrock's larger size, so they are the fuller shapes.
 */
export const PetalShapes: readonly (readonly string[])[] = [
  [ "h.h", "bhb", ".bs" ],
  [ ".hh", "hbb", "bs." ],
  [ ".h.", "hbb", ".bs" ],
  [ "hb.", "bbs", ".s." ],
];

/** Highlight, body and shade of each atlas row, from pale to deep. */
export const PetalTints: readonly (readonly [ string, string, string ])[] = [
  [ "#fff0f8", "#fbd3ea", "#eeb2d3" ],
  [ "#fde0f0", "#f6bddc", "#e39cc4" ],
  [ "#f9cde6", "#eba8cf", "#d488b6" ],
];

/** The underside of a petal is a little darker and cooler than its face. */
const Underside: readonly [ number, number, number ] = [ 0.86, 0.83, 0.9 ];

/** RGBA texels of a sprite, row-major, 3 by 3. */
export function SpriteTexels(Sprite: number, Back: boolean): Uint8ClampedArray<ArrayBuffer> {
  const shape: readonly string[] = PetalShapes[Sprite % CherryLeavesParticle.Columns];
  const tint: readonly [ string, string, string ] = PetalTints[Math.floor(Sprite / CherryLeavesParticle.Columns)];
  const size: number = CherryLeavesParticle.SpriteTexels;
  const texels: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(size * size * 4);
  for (let row: number = 0; row < size; row++) {
    for (let column: number = 0; column < size; column++) {
      const key: string = shape[row][column];
      const tone: number = "hbs".indexOf(key);
      if (tone < 0) {
        continue;
      }

      const hex: string = tint[tone];
      const at: number = (row * size + column) * 4;
      for (let channel: number = 0; channel < 3; channel++) {
        const value: number = Number.parseInt(hex.slice(1 + channel * 2, 3 + channel * 2), 16);
        texels[at + channel] = Back ? Math.round(value * Underside[channel]) : value;
      }

      texels[at + 3] = 255;
    }
  }

  return texels;
}

/** Every sprite, face and underside, as tiny canvases for nearest-neighbour drawing. */
export function BuildSprites(): { readonly face: HTMLCanvasElement[]; readonly back: HTMLCanvasElement[] } {
  const size: number = CherryLeavesParticle.SpriteTexels;
  const count: number = CherryLeavesParticle.Columns * CherryLeavesParticle.Rows;
  const make = (Sprite: number, Back: boolean): HTMLCanvasElement => {
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    context?.putImageData(new ImageData(SpriteTexels(Sprite, Back), size, size), 0, 0);
    return canvas;
  };

  return {
    face: Array.from({ length: count }, (_, Sprite) => make(Sprite, false)),
    back: Array.from({ length: count }, (_, Sprite) => make(Sprite, true)),
  };
}
