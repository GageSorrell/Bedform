/**
 * Fits, samples and quantizes runtime rasters on the spatial octant grid.
 *
 * @module bedform/Spatial/Internal/RasterGrid
 *
 * @file      RasterGrid.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Box } from "../Layout.js";
import type { ImageProps } from "../ComponentTypes.js";
import type { Raster } from "./RasterSource.js";

/**
 * The most samples an explicit Resolution or PixelSize can request along the longest displayed edge:
 * 128 samples span 64 octant cells across and 32 down.
 *
 * @category Constant
 * @since 1.0.0
 */
export const MaxResolution = 128 as const;

/**
 * Square-pixel sampling bounds and packed RGB values, with -1 marking transparent samples.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Grid {
    readonly Width: number;
    readonly Height: number;
    readonly Step: number;
    readonly Left: number;
    readonly Top: number;
    readonly Colors: Int32Array;
}

/**
 * Three color channels in byte units.
 *
 * @category Model
 * @since 1.0.0
 */
type RGB = [ number, number, number ];

const Details = new WeakMap<Raster, number>();

/**
 * Samples local contrast at a bounded number of source locations.
 *
 * @category Getter
 * @since 1.0.0
 */
function Detail(raster: Raster): number
{
    const cached = Details.get(raster);
    if (cached !== undefined)
    {
        return cached;
    }

    const { Width, Height, Pixels } = raster;
    let contrast = 0;
    let comparisons = 0;
    for (let y = 0; y < Height; y += Math.ceil(Height / 32))
    {
        for (let x = 0; x < Width; x += Math.ceil(Width / 32))
        {
            const at = (y * Width + x) * 4;
            for (const next of [ x + 1 < Width ? at + 4 : at,
                y + 1 < Height ? at + Width * 4 : at ])
            {
                if (next !== at)
                {
                    for (let channel = 0; channel < 4; channel++)
                    {
                        contrast += Math.abs(Pixels[at + channel] - Pixels[next + channel]);
                    }

                    comparisons++;
                }
            }
        }
    }

    const detail = Math.min(1, contrast / Math.max(1, comparisons) / 96);
    Details.set(raster, detail);
    return detail;
}

/**
 * Estimates longest-edge samples from authored overrides or source detail and shared view demand.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Estimate(
    raster: Raster, box: Box, props: ImageProps, pixelsPerBlock: number, images: number
): number
{
    const [ width, height ] = Fit(raster, box, props.ObjectFit);
    const edge = Math.max(Math.min(width, box.Width), Math.min(height, box.Height));
    const blocks = edge / pixelsPerBlock;
    if (props.PixelSize !== undefined)
    {
        return Math.max(1, Math.min(MaxResolution, Math.round(blocks / props.PixelSize)));
    }

    if (props.Resolution !== undefined)
    {
        return props.Resolution;
    }

    const source = Math.max(raster.Width, raster.Height);
    const detail = Detail(raster);
    const density = (10 + detail * 18) * (0.65 + 0.35 * Math.min(1, Math.log2(source + 1) / 8));
    const shared = Math.max(1, images);
    const area = Math.min(width, box.Width) * Math.min(height, box.Height);
    const budget = area > 0 ? Math.floor(edge * Math.sqrt(768 / shared / area)) : 1;
    return Math.max(1, Math.min(48, source, budget, Math.round(blocks * density / Math.sqrt(shared))));
}

/**
 * A color sample and its frequency.
 *
 * @category Model
 * @since 1.0.0
 */
interface Swatch {
    readonly Channels: RGB;
    readonly Count: number;
}

/**
 * Returns the squared distance between two RGB colors.
 *
 * @category Getter
 * @since 1.0.0
 */
function Distance(a: RGB, b: RGB): number
{
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

/**
 * Packs RGB for the grid's single-channel storage.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Pack(channels: RGB): number
{
    return channels[0] << 16 | channels[1] << 8 | channels[2];
}

/**
 * Chooses a palette by repeatedly splitting on the widest color channel at its weighted median.
 *
 * @category Transforming
 * @since 1.0.0
 */
function Palette(colors: Int32Array, limit: number): Array<RGB>
{
    const counts = new Map<number, number>();
    for (const color of colors)
    {
        if (color >= 0)
        {
            counts.set(color, (counts.get(color) ?? 0) + 1);
        }
    }

    const swatches = Array.from(counts, ([ color, Count ]: [ number, number ]): Swatch => ({
        Channels: [ color >> 16, color >> 8 & 255, color & 255 ],
        Count
    }));
    if (swatches.length <= limit)
    {
        return swatches.map(({ Channels }: Swatch): RGB => Channels);
    }

    const boxes = [ swatches ];
    while (boxes.length < limit)
    {
        let widest = 0;
        let split = 0;
        let axis = 0;
        for (const [ index, box ] of boxes.entries())
        {
            for (let channel = 0; channel < 3; channel++)
            {
                let low = 255;
                let high = 0;
                for (const { Channels } of box)
                {
                    low = Math.min(low, Channels[channel]);
                    high = Math.max(high, Channels[channel]);
                }

                if (high - low > widest)
                {
                    widest = high - low;
                    split = index;
                    axis = channel;
                }
            }
        }

        const box = boxes[split].sort((a: Swatch, b: Swatch): number => a.Channels[axis] - b.Channels[axis]);
        let mass = box.reduce((sum: number, swatch: Swatch): number => sum + swatch.Count, 0) / 2;
        let pivot = 0;
        do
        {
            mass -= box[pivot++].Count;
        } while (mass > 0 && pivot < box.length - 1);

        boxes.splice(split, 1, box.slice(0, pivot), box.slice(pivot));
    }

    return boxes.map((box: ReadonlyArray<Swatch>): RGB =>
    {
        const sum: RGB = [ 0, 0, 0 ];
        let weight = 0;
        for (const { Channels, Count } of box)
        {
            weight += Count;
            for (let channel = 0; channel < 3; channel++)
            {
                sum[channel] += Channels[channel] * Count;
            }
        }

        return [ Math.round(sum[0] / weight), Math.round(sum[1] / weight), Math.round(sum[2] / weight) ];
    });
}

/**
 * Applies nearest-palette mapping and optional Floyd–Steinberg diffusion to opaque samples.
 *
 * @category Transforming
 * @since 1.0.0
 */
function Quantize(
    grid: Grid, palette: ReadonlyArray<RGB>, requested: ImageProps["Dither"], compression: number
): void
{
    const { Colors, Width, Height } = grid;
    let edge = 0;
    let adjacent = 0;
    for (let index = 1; index < Colors.length; index++)
    {
        const current = Colors[index];
        const previous = Colors[index - 1];
        if (index % Width && current >= 0 && previous >= 0)
        {
            edge += Distance([ current >> 16, current >> 8 & 255, current & 255 ],
                [ previous >> 16, previous >> 8 & 255, previous & 255 ]);
            adjacent++;
        }
    }

    const texture = Math.sqrt(edge / Math.max(1, adjacent)) / 128;
    const strength = typeof requested === "number" ? requested : requested === false ? 0 :
        Math.max(0.15, Math.min(0.9, (0.95 - texture * 0.45) *
            (8 / palette.length) ** 0.25 / Math.max(1, compression) ** 0.12));
    const errors = new Float32Array(Colors.length * 3);
    const diffuse = (x: number, y: number, error: RGB, share: number): void =>
    {
        const index = y * Width + x;
        if (x < 0 || x >= Width || y >= Height || Colors[index] < 0)
        {
            return;
        }

        for (let channel = 0; channel < 3; channel++)
        {
            errors[index * 3 + channel] += error[channel] * strength * share / 16;
        }
    };

    for (let y = 0; y < Height; y++)
    {
        const direction = y % 2 === 0 ? 1 : -1;
        for (let column = 0; column < Width; column++)
        {
            const x = direction === 1 ? column : Width - column - 1;
            const index = y * Width + x;
            const color = Colors[index];
            if (color < 0)
            {
                continue;
            }

            const sample: RGB = [ color >> 16, color >> 8 & 255, color & 255 ];
            for (let channel = 0; channel < 3; channel++)
            {
                sample[channel] = Math.min(255, Math.max(0, sample[channel] + errors[index * 3 + channel]));
            }

            let nearest = palette[0];
            let distance = Infinity;
            for (const candidate of palette)
            {
                const candidateDistance = Distance(sample, candidate);
                if (candidateDistance < distance)
                {
                    nearest = candidate;
                    distance = candidateDistance;
                }
            }

            Colors[index] = Pack(nearest);
            if (strength > 0 && distance > 0)
            {
                const error: RGB = [ sample[0] - nearest[0], sample[1] - nearest[1], sample[2] - nearest[2] ];
                diffuse(x + direction, y, error, 7);
                diffuse(x - direction, y + 1, error, 3);
                diffuse(x, y + 1, error, 5);
                diffuse(x + direction, y + 1, error, 1);
            }
        }
    }
}

/**
 * Area samples the source across one visible raster pixel. RGB is weighted by source alpha.
 *
 * @category Transforming
 * @since 1.0.0
 */
function Sample(raster: Raster, left: number, top: number, width: number, height: number): number
{
    const sum: RGB = [ 0, 0, 0 ];
    let alpha = 0;
    const columns = Math.max(1, Math.min(4, Math.ceil(width)));
    const rows = Math.max(1, Math.min(4, Math.ceil(height)));
    for (let y = 0; y < rows; y++)
    {
        const sy = Math.min(raster.Height - 1, Math.max(0, Math.floor(top + (y + 0.5) * height / rows)));
        for (let x = 0; x < columns; x++)
        {
            const sourceX = Math.floor(left + (x + 0.5) * width / columns);
            const sx = Math.min(raster.Width - 1, Math.max(0, sourceX));
            const at = 4 * (sy * raster.Width + sx);
            const weight = raster.Pixels[at + 3];
            alpha += weight;
            for (let channel = 0; channel < 3; channel++)
            {
                sum[channel] += raster.Pixels[at + channel] * weight;
            }
        }
    }

    return alpha < 128 * columns * rows ? -1 :
        Pack([ Math.round(sum[0] / alpha), Math.round(sum[1] / alpha), Math.round(sum[2] / alpha) ]);
}

/**
 * Makes an aspect-preserving thumbnail. Blur samples a wider footprint to soften the thumbnail
 * when it expands to the displayed image box.
 *
 * @category Transforming
 * @since 1.0.0
 */
export function PreviewRaster(raster: Raster, limit: number | undefined, blur: boolean): Raster
{
    const factor = Math.min(1, (limit ?? Infinity) / Math.max(raster.Width, raster.Height));
    if (factor === 1 && !blur)
    {
        return raster;
    }

    const Width = Math.max(1, Math.round(raster.Width * factor));
    const Height = Math.max(1, Math.round(raster.Height * factor));
    const Pixels = new Uint8Array(Width * Height * 4);
    const dx = raster.Width / Width;
    const dy = raster.Height / Height;
    const spread = blur ? 1 : 0;
    for (let y = 0; y < Height; y++)
    {
        for (let x = 0; x < Width; x++)
        {
            const color = Sample(raster, (x - spread) * dx, (y - spread) * dy,
                (1 + 2 * spread) * dx, (1 + 2 * spread) * dy);
            if (color >= 0)
            {
                const at = 4 * (y * Width + x);
                Pixels[at] = color >> 16;
                Pixels[at + 1] = color >> 8 & 255;
                Pixels[at + 2] = color & 255;
                Pixels[at + 3] = 255;
            }
        }
    }

    return { AspectRatio: raster.AspectRatio ?? raster.Width / raster.Height,
        Height,
        Pixels,
        Width };
}

/**
 * Computes the size of the object before its box clips it.
 *
 * @category Getter
 * @since 1.0.0
 */
function Fit(raster: Raster, box: Box, mode: ImageProps["ObjectFit"]): [ number, number ]
{
    const horizontal = box.Width / raster.Width;
    const height = raster.AspectRatio === undefined ? raster.Height : raster.Width / raster.AspectRatio;
    const vertical = box.Height / height;
    const factor = mode === "contain" ? Math.min(horizontal, vertical) :
        mode === "cover" ? Math.max(horizontal, vertical) : undefined;
    return factor === undefined
        ? [ box.Width, box.Height ] : [ factor * raster.Width, factor * height ];
}

/**
 * Fits and samples a centered image on a square-pixel grid.
 *
 * @category Transforming
 * @since 1.0.0
 */
export function Rasterize(raster: Raster, box: Box, props: ImageProps, resolution: number): Grid | undefined
{
    if (box.Width <= 0 || box.Height <= 0)
    {
        return undefined;
    }

    const [ width, height ] = Fit(raster, box, props.ObjectFit);
    const visibleWidth = Math.min(width, box.Width);
    const visibleHeight = Math.min(height, box.Height);
    const step = Math.max(visibleWidth, visibleHeight) / resolution;
    const Width = Math.max(1, Math.min(resolution, Math.round(visibleWidth / step)));
    const Height = Math.max(1, Math.min(resolution, Math.round(visibleHeight / step)));
    const Step = Math.min(visibleWidth / Width, visibleHeight / Height);
    const Colors = new Int32Array(Width * Height);
    const dx = Step * raster.Width / width;
    const dy = Step * raster.Height / height;
    const grid = { Colors,
        Height,
        Left: (box.Width - Width * Step) / 2,
        Step,
        Top: (box.Height - Height * Step) / 2,
        Width };
    for (let y = 0; y < Height; y++)
    {
        for (let x = 0; x < Width; x++)
        {
            Colors[y * Width + x] = Sample(raster, (raster.Width - Width * dx) / 2 + x * dx,
                (raster.Height - Height * dy) / 2 + y * dy, dx, dy);
        }
    }

    if (props.Colors !== false)
    {
        const palette = Palette(Colors, props.Colors ?? 8);
        if (palette.length > 0)
        {
            Quantize(grid, palette, props.Dither, Math.sqrt(dx * dy));
        }
    }

    return grid;
}
