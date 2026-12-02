/**
 * Composites timed GIF frames and schedules their presentation on Bedrock ticks.
 *
 * @module bedform/Spatial/Internal/RasterAnimation
 *
 * @file      RasterAnimation.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Raster } from "./RasterSource.js";

export namespace GifReader
{
    /**
     * The placement, timing and disposal of one GIF frame, as omggif reports them. Delay is in
     * hundredths of a second, and transparent_index is null when the frame has no transparent color.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Frame
    {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
        readonly delay: number;
        readonly disposal: number;
        readonly transparent_index: number | null;
    }
}

/**
 * The part of omggif's GifReader that GIF decoding uses. Bedform declares it, instead of importing
 * omggif's community types, so published declarations never refer to a types-only package that
 * consumers do not install. loopCount returns null when the GIF has no looping extension.
 *
 * @category Model
 * @since 1.0.0
 */
export interface GifReader
{
    readonly width: number;
    readonly height: number;
    numFrames(): number;
    frameInfo(frame: number): GifReader.Frame;
    loopCount(): number | null;
    decodeAndBlitFrameRGBA(frame: number, pixels: Uint8Array): void;
}

/**
 * Fully composited frames with exclusive end times in milliseconds.
 * Cycles is the total number of plays, or Infinity for continuous looping.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Animation
{
    readonly Cycles: number;
    readonly Ends: ReadonlyArray<number>;
    readonly Frames: ReadonlyArray<Uint8Array>;
}

/**
 * A frame selected at the current presentation time and its next possible change.
 *
 * @category Model
 * @since 1.0.0
 */
interface Selection
{
    readonly Index: number;
    readonly NextTick: number;
}

/**
 * Maximum presentation rate for spatial image animation in frames per second.
 *
 * @category Constant
 * @since 1.0.0
 */
export const FramesPerSecond = 12;
const TicksPerSecond = 20;
const MillisecondsPerSecond = 1_000;

/**
 * Applies transparency and GIF disposal before retaining bounded, independent frames.
 *
 * @throws { Error } If the frame geometry or decoded animation exceeds the supported bounds.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function DecodeGif(reader: GifReader, bytes: Uint8Array): Raster
{
    const { width: Width, height: Height } = reader;
    const count = reader.numFrames();
    const size = Width * Height * 4;
    if (count < 1 || count > 512 || count * size > 64 * 1_024 * 1_024)
    {
        throw new RangeError("Spatial GIF supports up to 512 frames and 64 MiB of decoded frame pixels.");
    }

    const Ends: Array<number> = [];
    const Frames: Array<Uint8Array> = [];
    let canvas = new Uint8Array(size);
    let end = 0;
    const paletteSize = bytes[10] & 0b1000_0000 ? 2 << (bytes[10] & 7) : 0;
    const background = bytes[11];
    const colorOffset = 13 + background * 3;
    const color = paletteSize > background ? bytes.subarray(colorOffset, colorOffset + 3) : undefined;
    for (let index = 0; index < count; index++)
    {
        const frame = reader.frameInfo(index);
        if (!frame.width || !frame.height || frame.x + frame.width > Width || frame.y + frame.height > Height)
        {
            throw new Error("GIF frame exceeds the image dimensions.");
        }

        const previous = frame.disposal === 3 ? canvas.slice() : undefined;
        reader.decodeAndBlitFrameRGBA(index, canvas);
        Frames.push(canvas.slice());
        end += frame.delay < 2 ? 100 : frame.delay * 10;
        Ends.push(end);

        if (previous)
        {
            canvas = previous;
        }
        else if (frame.disposal === 2)
        {
            const opaque = frame.transparent_index === null && color?.length === 3;
            for (let y = frame.y; y < frame.y + frame.height; y++)
            {
                const start = 4 * (y * Width + frame.x);
                canvas.fill(0, start, start + 4 * frame.width);
                if (opaque)
                {
                    for (let x = start; x < start + 4 * frame.width; x += 4)
                    {
                        canvas.set(color, x);
                        canvas[x + 3] = 255;
                    }
                }
            }
        }
    }

    const loops = reader.loopCount();
    const Cycles = loops === 0 ? Infinity : (loops ?? 0) + 1;
    const Animation = count > 1 ? { Cycles,
        Ends,
        Frames } : undefined;
    return { Animation,
        Height,
        Pixels: Frames[0],
        Width };
}

/**
 * Samples the source timeline at up to 12 evenly spaced points per second.
 * Bedrock presents each sample on the first tick at or after its deadline.
 *
 * @category Getter
 * @since 1.0.0
 */
export function SelectFrame(animation: Animation, start: number, tick: number): Selection
{
    const slot = Math.floor((tick - start) * FramesPerSecond / TicksPerSecond);
    const elapsed = slot * MillisecondsPerSecond / FramesPerSecond;
    const duration = animation.Ends.at(-1)!;
    if (elapsed >= duration * animation.Cycles)
    {
        return { Index: animation.Ends.length - 1,
            NextTick: Infinity };
    }

    const cycle = Math.floor(elapsed / duration);
    const time = elapsed - cycle * duration;
    const Index = animation.Ends.findIndex((end: number): boolean => time < end);
    const next = Math.max(slot + 1,
        Math.ceil((cycle * duration + animation.Ends[Index]) * FramesPerSecond / MillisecondsPerSecond));
    return { Index,
        NextTick: start + Math.ceil(next * TicksPerSecond / FramesPerSecond) };
}
