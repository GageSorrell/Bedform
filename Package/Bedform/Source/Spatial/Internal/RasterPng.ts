/**
 * Bounded PNG decoding for Bedrock, including indexed color and Adam7 interlacing.
 *
 * @module bedform/Spatial/Internal/RasterPng
 *
 * @file      RasterPng.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import Pako from "pako";
import type { Raster } from "./RasterSource.js";

/**
 * Start, step and dimensions of one PNG scanline pass.
 *
 * @category Model
 * @since 1.0.0
 */
type Pass = readonly [ x: number, y: number, dx: number, dy: number ];

/**
 * Scanline dimensions and destination coordinates for a nonempty PNG pass.
 *
 * @category Model
 * @since 1.0.0
 */
interface PassGeometry {
    readonly Bytes: number;
    readonly Columns: number;
    readonly Dx: number;
    readonly Dy: number;
    readonly Rows: number;
    readonly X: number;
    readonly Y: number;
}

const Adam7: ReadonlyArray<Pass> = [ [ 0, 0, 8, 8 ], [ 4, 0, 8, 8 ], [ 0, 4, 4, 8 ],
    [ 2, 0, 4, 4 ], [ 0, 2, 2, 4 ], [ 1, 0, 2, 2 ], [ 0, 1, 1, 2 ] ];
const Linear: ReadonlyArray<Pass> = [ [ 0, 0, 1, 1 ] ];
const ChannelCounts = [ 1, 0, 3, 1, 2, 0, 4 ];

/**
 * Predicts a PNG Paeth-filtered byte from its three decoded neighbors.
 *
 * @category Decoding
 * @since 1.0.0
 */
function Paeth(left: number, above: number, diagonal: number): number
{
    const prediction = left + above - diagonal;
    const a = Math.abs(prediction - left);
    const b = Math.abs(prediction - above);
    const c = Math.abs(prediction - diagonal);
    return a <= b && a <= c ? left : b <= c ? above : diagonal;
}

/**
 * Reverses one PNG row filter. Previous bytes in the current row have already been decoded.
 *
 * @throws { Error } If the raster specifies an unsupported row filter.
 *
 * @category Decoding
 * @since 1.0.0
 */
function Unfilter(data: Uint8Array, start: number, length: number, stride: number, previous: boolean): void
{
    const filter = data[start - 1];
    if (filter > 4)
    {
        throw new Error("Invalid PNG row filter.");
    }

    if (!filter)
    {
        return;
    }

    for (let index = 0; index < length; index++)
    {
        const at = start + index;
        const left = index >= stride ? data[at - stride] : 0;
        const above = previous ? data[at - length - 1] : 0;
        const diagonal = previous && index >= stride ? data[at - length - 1 - stride] : 0;
        data[at] += filter === 1 ? left : filter === 2 ? above : filter === 3
            ? (left + above) >> 1 : Paeth(left, above, diagonal);
    }
}

/**
 * Reads one unsigned sample from a row at the encoded bit depth.
 *
 * @category Decoding
 * @since 1.0.0
 */
function Read(data: Uint8Array, start: number, index: number, depth: number): number
{
    if (depth === 8)
    {
        return data[start + index];
    }

    if (depth === 16)
    {
        return data[start + index * 2] << 8 | data[start + index * 2 + 1];
    }

    const bit = index * depth;
    return data[start + (bit >> 3)] >> (8 - depth - (bit & 7)) & (1 << depth) - 1;
}

/**
 * Decodes PNG's default image. Output and decompression allocations are bounded by caller-checked
 * dimensions. Ancillary metadata and non-default APNG frames do not affect pixels.
 *
 * @throws { Error } If the header, palette, compression or scanlines are invalid.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function DecodePng(bytes: Uint8Array, Width: number, Height: number): Raster
{
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const mode = bytes[25];
    const depth = bytes[24];
    const channels = ChannelCounts[mode];
    if (view.getUint32(4) !== 0x0D_0A_1A_0A || view.getUint32(8) !== 13 ||
        view.getUint32(12) !== 0x49_48_44_52 ||
        !channels || ![ 1, 2, 4, 8, 16 ].includes(depth) || (mode === 3 && depth > 8) ||
        (mode !== 0 && mode !== 3 && depth < 8) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1)
    {
        throw new Error("Invalid PNG header.");
    }

    const compressed = new Uint8Array(bytes.length);
    let compressedLength = 0;
    let complete = false;
    let palette: Uint8Array | undefined;
    let transparent: Uint8Array | undefined;
    for (let offset = 33; offset + 12 <= bytes.length;)
    {
        const size = view.getUint32(offset);
        const type = view.getUint32(offset + 4);
        const end = offset + 12 + size;
        if (end > bytes.length)
        {
            throw new Error("Truncated PNG chunk.");
        }

        const chunk = bytes.subarray(offset + 8, end - 4);
        switch (type)
        {
            case 0x49_44_41_54:
                compressed.set(chunk, compressedLength);
                compressedLength += size;
                break;
            case 0x50_4C_54_45:
                palette = chunk;
                break;
            case 0x74_52_4E_53:
                transparent = chunk;
                break;
            case 0x49_45_4E_44:
                complete = size === 0;
                break;
        }

        if (complete)
        {
            break;
        }

        offset = end;
    }

    if (!complete || !compressedLength)
    {
        throw new Error("Truncated PNG image.");
    }

    if (mode === 3 && (!palette?.length || palette.length % 3 || palette.length > 768))
    {
        throw new Error("Invalid PNG palette.");
    }

    const passes = (bytes[28] === 1 ? Adam7 : Linear).flatMap(([ X, Y, Dx, Dy ]: Pass): Array<PassGeometry> =>
    {
        const Columns = Math.ceil((Width - X) / Dx);
        const Rows = Math.ceil((Height - Y) / Dy);
        return Columns > 0 && Rows > 0 ? [ { Bytes: Math.ceil(Columns * channels * depth / 8),
            Columns,
            Dx,
            Dy,
            Rows,
            X,
            Y } ] : [];
    });
    const size = passes.reduce((total: number, pass: PassGeometry): number =>
        total + (pass.Bytes + 1) * pass.Rows, 0);
    const scanlines = new Uint8Array(size);
    const inflate = new Pako.Inflate({ windowBits: 15 });
    let written = 0;
    inflate.onData = (chunk: Uint8Array): void =>
    {
        if (written + chunk.length > scanlines.length)
        {
            throw new Error("PNG scanlines exceed the image dimensions.");
        }

        scanlines.set(chunk, written);
        written += chunk.length;
    };

    if (!inflate.push(compressed.subarray(0, compressedLength), true) || written !== scanlines.length)
    {
        throw new Error("PNG scanlines do not match the image dimensions.");
    }

    const Pixels = new Uint8Array(Width * Height * 4);
    const stride = Math.ceil(channels * depth / 8);
    const maximum = (1 << depth) - 1;
    const key = transparent &&
        new DataView(transparent.buffer, transparent.byteOffset, transparent.byteLength);
    const keyRed = key && key.byteLength >= 2 ? key.getUint16(0) : -1;
    const keyGreen = key && key.byteLength >= 6 ? key.getUint16(2) : -1;
    const keyBlue = key && key.byteLength >= 6 ? key.getUint16(4) : -1;
    let offset = 0;
    for (const pass of passes)
    {
        for (let row = 0; row < pass.Rows; row++)
        {
            const start = offset + 1;
            Unfilter(scanlines, start, pass.Bytes, stride, row > 0);
            for (let column = 0; column < pass.Columns; column++)
            {
                const index = column * channels;
                const at = 4 * ((pass.Y + row * pass.Dy) * Width + pass.X + column * pass.Dx);
                const red = Read(scanlines, start, index, depth);
                if (mode === 3)
                {
                    const color = red * 3;
                    if (color >= palette!.length)
                    {
                        throw new Error("Invalid PNG palette index.");
                    }

                    Pixels[at] = palette![color];
                    Pixels[at + 1] = palette![color + 1];
                    Pixels[at + 2] = palette![color + 2];
                    Pixels[at + 3] = transparent?.[red] ?? 255;
                    continue;
                }

                const gray = mode === 0 || mode === 4;
                const green = gray ? red : Read(scanlines, start, index + 1, depth);
                const blue = gray ? red : Read(scanlines, start, index + 2, depth);
                const keyed = red === keyRed && (gray || green === keyGreen && blue === keyBlue);
                const alpha = channels % 2 === 0 ? Read(scanlines, start, index + channels - 1, depth)
                    : keyed ? 0 : maximum;
                Pixels[at] = Math.round(red * 255 / maximum);
                Pixels[at + 1] = Math.round(green * 255 / maximum);
                Pixels[at + 2] = Math.round(blue * 255 / maximum);
                Pixels[at + 3] = Math.round(alpha * 255 / maximum);
            }

            offset += pass.Bytes + 1;
        }
    }

    return { Height,
        Pixels,
        Width };
}
