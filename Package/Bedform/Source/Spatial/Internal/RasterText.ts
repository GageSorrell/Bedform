/**
 * Converts sampled image octants into private native text placements.
 *
 * @module bedform/Spatial/Internal/RasterText
 *
 * @file      RasterText.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { Canvas } from "./TextMetrics.Generated.js";
import { DefaultTint } from "../../Canvas/Surface.js";
import { GlyphWidth } from "../Measurement.js";
import type { Grid } from "./RasterGrid.js";
import type { Item } from "../Layout.js";
import type { Rgba } from "../../Canvas/Color.js";

const ForceUnicode = "\u2065";
const Full = "\u2588";
const FullAdvance = GlyphWidth(0x25_88, "Mojangles");
const SwitchAdvance = GlyphWidth(0x20_65, "Mojangles");
const FullAnchor = Math.floor((FullAdvance + 2 * SwitchAdvance) / 2) - SwitchAdvance;
const BakedInk = 0x4D_4D_4D;

/**
 * A positioned glyph and its native ink, scaled in local layout pixels per large font pixel.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Tile {
    readonly Key: string;
    readonly X: number;
    readonly Y: number;
    readonly Scale: number;
    readonly Color: Rgba;
    readonly Text: string;
}

/**
 * Emits one genuine Canvas octant glyph for each nonempty baked-color mask. Other octant
 * samples use individually colorable Mojangles blocks, merging uniform two-by-two squares.
 *
 * @category Transforming
 * @since 1.0.0
 */
export function Tiles(grid: Grid, item: Item, edge: number): ReadonlyArray<Tile>
{
    const { Width, Height, Colors } = grid;
    const Step = grid.Step * edge;
    const left = item.Content.X + grid.Left * edge;
    const top = item.Content.Y + grid.Top * edge;
    const clip = item.Clip;
    const opacity = item.Motion?.Opacity ?? 1;
    const baked = opacity === 1;
    const visible = (x: number, y: number): boolean =>
        !clip || left + x * Step >= clip.X && top + y * Step >= clip.Y &&
            left + (x + 1) * Step <= clip.X + clip.Width + 1e-8 &&
            top + (y + 1) * Step <= clip.Y + clip.Height + 1e-8;
    const sample = (x: number, y: number): number =>
        x < Width && y < Height && visible(x, y) ? Colors[y * Width + x] : -1;
    const tiles: Array<Tile> = [];
    for (let row = 0; row < Height; row += 4)
    {
        for (let column = 0; column < Width; column += 2)
        {
            let mask = 0;
            for (let bit = 0; bit < 8; bit++)
            {
                if (sample(column + (bit & 1), row + (bit >> 1)) === BakedInk)
                {
                    mask |= 1 << bit;
                }
            }

            if (mask && baked)
            {
                const scale = Step / 4;
                tiles.push({ Color: DefaultTint,
                    Key: `octant:${row}:${column}`,
                    Scale: scale,
                    Text: String.fromCodePoint(Canvas.OctantBase + mask),
                    X: left + column * Step + 8 * scale,
                    Y: top + row * Step + 3.5 * scale });
            }

            for (let half = 0; half < 4; half += 2)
            {
                const y = row + half;
                const colors = [ sample(column, y), sample(column + 1, y),
                    sample(column, y + 1), sample(column + 1, y + 1) ];
                const merged = colors.every((color: number): boolean => color === colors[0]);
                for (let index = 0; index < (merged ? 1 : 4); index++)
                {
                    const ink = colors[index];
                    if (ink < 0 || ink === BakedInk && baked)
                    {
                        continue;
                    }

                    const scale = Step * (merged ? 2 : 1) / 8;
                    tiles.push({ Color: { alpha: opacity,
                        blue: (ink & 255) / 255,
                        green: (ink >> 8 & 255) / 255,
                        red: (ink >> 16) / 255 },
                    Key: `pixel:${y}:${column}:${index}`,
                    Scale: scale,
                    Text: ForceUnicode + Full + ForceUnicode,
                    X: left + (column + (index & 1)) * Step + FullAnchor * scale,
                    Y: top + (y + (index >> 1)) * Step - 0.5 * scale });
                }
            }
        }
    }

    return tiles;
}
