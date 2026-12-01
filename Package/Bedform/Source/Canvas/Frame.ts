/**
 * React-independent rounded panel frames: the native nine-slice art of the crafting and furnace
 * dialog frame and of the world-loading text container, laid out as untinted Canvas sprites whose
 * corners and borders keep one texel per surface pixel at every supported size. Imports are inert.
 *
 * @module bedform/Canvas/Frame
 *
 * @file      Frame.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Box, Sprite, TintInput } from "./Surface.js";
import { Fill } from "./Surface.js";

/**
 * The frame variants. "crafting" and "furnace" are distinct names for one native asset: both screens'
 * `common.common_panel` draws `textures/ui/dialog_background_opaque`. "loading" is the hollow
 * world-loading and connecting container, `textures/ui/dialog_background_hollow_3`.
 *
 * @category Model
 * @since 1.0.0
 */
export type FrameVariant = "crafting" | "furnace" | "loading";

export namespace FrameArt
{
    /**
     * Nine-slice border thicknesses in texels, which are also surface pixels.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Border
    {
        readonly Left: number;
        readonly Top: number;
        readonly Right: number;
        readonly Bottom: number;
    }
}

/**
 * One frame asset: its BedformCanvas particle and texture size in texels, its nine-slice Border and
 * the client element it reproduces. Interior is the color drawn in place of the art's center slice;
 * an opaque frame has none and stretches its own solid center instead.
 *
 * @category Model
 * @since 1.0.0
 */
export interface FrameArt
{
    readonly Particle: string;
    readonly Width: number;
    readonly Height: number;
    readonly Border: FrameArt.Border;
    readonly Interior?: TintInput;
    readonly Reference: string;
}

/**
 * The rounded gray frame shared by the crafting and furnace screens: a black outline with cut
 * corners, a white upper-left and dark lower-right bevel and a solid #C6C6C6 center.
 *
 * @category Constant
 * @since 1.0.0
 */
const Opaque: FrameArt = Object.freeze({
    Border: Object.freeze({ Bottom: 4,
        Left: 4,
        Right: 4,
        Top: 4 }),
    Height: 16,
    Particle: "bedform_canvas:widget_frame_opaque",
    Reference: "common.common_panel@common.dialog_background_opaque",
    Width: 16
});

/**
 * The world-loading container: the same outline and bevel with a 23-pixel title band, an inset
 * well and a transparent center that the client underlays with `textures/ui/control` (#090909)
 * at its default `$fill_alpha` of 0.8.
 *
 * @category Constant
 * @since 1.0.0
 */
const Loading: FrameArt = Object.freeze({
    Border: Object.freeze({ Bottom: 8,
        Left: 8,
        Right: 8,
        Top: 23 }),
    Height: 33,
    Interior: "#090909CC",
    Particle: "bedform_canvas:widget_frame_loading",
    Reference: "progress.world_modal_progress_panel@common.dialog_background_hollow_3",
    Width: 18
});

/**
 * Frame art by variant. The crafting and furnace entries are the same object.
 *
 * @category Constant
 * @since 1.0.0
 */
export const FrameVariants: Readonly<Record<FrameVariant, FrameArt>> = Object.freeze({
    crafting: Opaque,
    furnace: Opaque,
    loading: Loading
});

/**
 * The default variant of a framed panel.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultFrameVariant = "crafting" as const satisfies FrameVariant;

/**
 * Whether a value names a frame variant.
 *
 * @category Guard
 * @since 1.0.0
 */
export function IsFrameVariant(value: unknown): value is FrameVariant
{
    return typeof value === "string" && Object.hasOwn(FrameVariants, value);
}

/**
 * Resolves a variant's art, treating undefined as the default variant.
 *
 * @throws { RangeError } If the value is not a frame variant.
 *
 * @category Getter
 * @since 1.0.0
 */
export function FrameArtOf(variant: unknown = DefaultFrameVariant): FrameArt
{
    if (!IsFrameVariant(variant))
    {
        throw new RangeError("Invalid frame Variant.");
    }

    return FrameVariants[variant];
}

/**
 * The smallest size, in surface pixels, at which a variant draws its corners and borders unscaled:
 * the sum of its opposite borders.
 *
 * @throws { RangeError } If the value is not a frame variant.
 *
 * @category Getter
 * @since 1.0.0
 */
export function FrameMinimum(variant?: FrameVariant): Readonly<Pick<Box, "Width" | "Height">>
{
    const { Border } = FrameArtOf(variant);
    return Object.freeze({ Height: Border.Top + Border.Bottom,
        Width: Border.Left + Border.Right });
}

/**
 * The region inside a frame's borders where its interior fill is drawn.
 *
 * @throws { RangeError } If the variant is invalid or the bounds are below its minimum.
 *
 * @category Getter
 * @since 1.0.0
 */
export function FrameInterior(variant: FrameVariant | undefined, bounds: Box): Box
{
    const { Border } = FrameArtOf(variant);
    CheckBounds(variant, bounds);
    return Object.freeze({ Height: bounds.Height - Border.Top - Border.Bottom,
        Width: bounds.Width - Border.Left - Border.Right,
        X: bounds.X + Border.Left,
        Y: bounds.Y + Border.Top });
}

/**
 * Validates finite bounds that are at least the variant's minimum size.
 *
 * @throws { RangeError } If the bounds are not finite or are below the minimum.
 *
 * @category Validation
 * @since 1.0.0
 */
function CheckBounds(variant: FrameVariant | undefined, bounds: Box): void
{
    const minimum = FrameMinimum(variant);
    if (![ bounds.X, bounds.Y, bounds.Width, bounds.Height ].every(Number.isFinite) ||
        bounds.Width < minimum.Width || bounds.Height < minimum.Height)
    {
        throw new RangeError(`A ${variant ?? DefaultFrameVariant} frame needs finite bounds of at least ` +
            `${minimum.Width} by ${minimum.Height} pixels.`);
    }
}

/**
 * Options for drawing a frame: its paint layer and an Interior that replaces the variant's native
 * interior. Use false when a separate surface owns the center. Border slices keep their native pixels.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface FrameOptions
{
    readonly Layer?: number;
    readonly Interior?: TintInput | false;
}

// White preserves the frame texture's baked RGB and alpha under Canvas particle tinting.
const Untinted = "#FFFFFF" as const;

/**
 * Lays out a frame as up to nine sprites on one layer. Corners are drawn at their texel size, edges
 * stretch only along their uniform axis and the slices tile the bounds edge to edge from shared
 * coordinates, so there are no overlaps to z-fight and no transparent seams. The center is the opaque
 * art's own center slice, or an Interior fill for a hollow frame or an override; zero-area slices at
 * the minimum size are omitted.
 *
 * @throws { RangeError } If the variant is invalid or the bounds are below its minimum.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function FrameSprites(variant: FrameVariant | undefined, bounds: Box,
    options: FrameOptions = {}): Array<Sprite>
{
    const art = FrameArtOf(variant);
    CheckBounds(variant, bounds);
    const { Left, Top, Right, Bottom } = art.Border;
    const xs = [ bounds.X, bounds.X + Left, bounds.X + bounds.Width - Right, bounds.X + bounds.Width ];
    const ys = [ bounds.Y, bounds.Y + Top, bounds.Y + bounds.Height - Bottom, bounds.Y + bounds.Height ];
    const us = [ 0, Left, art.Width - Right, art.Width ];
    const vs = [ 0, Top, art.Height - Bottom, art.Height ];
    const layer = options.Layer === undefined ? {} : { Layer: options.Layer };
    const interior = options.Interior ?? art.Interior;
    const sprites: Array<Sprite> = [];
    for (let row = 0; row < 3; row++)
    {
        for (let column = 0; column < 3; column++)
        {
            const box = Object.freeze({ Height: ys[row + 1]! - ys[row]!,
                Width: xs[column + 1]! - xs[column]!,
                X: xs[column]!,
                Y: ys[row]! });
            if (box.Width <= 0 || box.Height <= 0)
            {
                continue;
            }

            if (row === 1 && column === 1 && interior !== undefined)
            {
                if (interior !== false)
                {
                    sprites.push(Fill(box, interior, layer));
                }

                continue;
            }

            sprites.push(Object.freeze({ Bounds: box,
                Kind: "sprite",
                Particle: art.Particle,
                Tint: Untinted,
                UV: Object.freeze({ Height: vs[row + 1]! - vs[row]!,
                    Width: us[column + 1]! - us[column]!,
                    X: us[column]!,
                    Y: vs[row]! }),
                ...layer }));
        }
    }

    return sprites;
}
