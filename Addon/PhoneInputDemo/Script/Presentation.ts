/**
 * Pure sizing and text helpers for the phone input demonstration's widgets.
 *
 * @module @sorrell/phone-input-demo/Script/Presentation
 *
 * @file      Presentation.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Layout pixels per block in every demonstration View.
 *
 * @category Constant
 * @since 1.0.0
 */
export const PixelsPerBlock = 64 as const;

/**
 * Samples along the longest edge of a received image: 128 samples are 64 octant cells across and
 * 32 down for a square image.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ImageResolution = 128 as const;

/**
 * The longest edge, in layout pixels, of the box a received image is drawn in: two layout pixels per
 * sample.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ImageEdge = 2 * ImageResolution;

/**
 * The longest edge, in pixels, that the phone sends. It is twice the rendered resolution, so each
 * sample averages several source pixels, while the upload and the decode on BDS stay small.
 *
 * @category Constant
 * @since 1.0.0
 */
export const PhoneMaxEdge = 2 * ImageResolution;

/**
 * The most characters of the phone's draft that the text widget shows.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TextLimit = 480 as const;

/**
 * Layout size of a box.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Size
{
    readonly Width: number;
    readonly Height: number;
}

/**
 * Scales an image so its longest edge is `edge` layout pixels, preserving its aspect ratio. Each
 * side is rounded to whole pixels and is at least one.
 *
 * @throws { RangeError } If a dimension or the edge is not a positive finite number.
 *
 * @category Getter
 * @since 1.0.0
 */
export function FitImage(width: number, height: number, edge: number): Size
{
    if (![ width, height, edge ].every((value: number): boolean => Number.isFinite(value) && value > 0))
    {
        throw new RangeError("Image dimensions and edge must be positive finite numbers.");
    }

    const scale = edge / Math.max(width, height);
    return Object.freeze({
        Height: Math.max(1, Math.round(height * scale)),
        Width: Math.max(1, Math.round(width * scale))
    });
}

/**
 * The octant cells an image of the given size occupies at a resolution: samples along the longest
 * edge, two samples per cell across and four per cell down.
 *
 * @throws { RangeError } If a dimension or the resolution is not a positive finite number.
 *
 * @category Getter
 * @since 1.0.0
 */
export function OctantCells(width: number, height: number, resolution: number): Size
{
    const samples = FitImage(width, height, resolution);
    return Object.freeze({
        Height: Math.ceil(samples.Height / 4),
        Width: Math.ceil(samples.Width / 2)
    });
}

/**
 * The end of a draft that fits within `limit` characters, counted by code point. A shortened draft
 * starts with an ellipsis, which counts toward the limit.
 *
 * @throws { RangeError } If the limit is not a positive integer.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Tail(text: string, limit: number): string
{
    if (!Number.isInteger(limit) || limit < 1)
    {
        throw new RangeError("The limit must be a positive integer.");
    }

    const characters = Array.from(text);
    return characters.length <= limit ? text : "…" + characters.slice(characters.length - limit + 1).join("");
}
