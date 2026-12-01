/**
 * Raster inputs and Bedrock-compatible decoding for spatial Image.
 *
 * @module bedform/Spatial/Internal/RasterSource
 *
 * @file      RasterSource.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Third-party notices for `@stacksjs/ts-avif` and `@stacksjs/ts-webp`.
 * ts-avif copyright (c) 2024 Open Web Foundation. ts-webp by Stacks.js contributors.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * @license MIT
 */

/* eslint-disable @typescript-eslint/triple-slash-reference -- The codec aliases are ambient. */
/// <reference path="./RasterCodecs.d.ts" />
/* eslint-enable @typescript-eslint/triple-slash-reference */

import { type Animation, DecodeGif } from "./RasterAnimation.js";
import DecodeJpeg from "jpeg-js/lib/decoder.js";
import { DecodePng } from "./RasterPng.js";
import { GifReader } from "omggif/omggif.js";
import type { ImageHttp } from "../ComponentTypes.js";

/**
 * A Blob-compatible source with a binary read method. Bedrock consumers can also pass raw bytes.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface ImageBlob {
    readonly size?: number;
    readonly arrayBuffer: () => PromiseLike<ArrayBuffer>;
}

/**
 * Encoded PNG, JPEG, WebP, AVIF or GIF data as bytes, a Blob, base64 or a base64 data URL.
 *
 * @category Model
 * @since 1.0.0
 */
export type RasterInput = string | ArrayBuffer | Uint8Array | ImageBlob;

/**
 * A decoded image in straight-alpha RGBA byte order. Pixels holds the poster of an animation.
 * AspectRatio preserves the source shape when rounding a downscaled preview to whole samples.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Raster {
    readonly Animation?: Animation;
    readonly AspectRatio?: number;
    readonly Width: number;
    readonly Height: number;
    readonly Pixels: Uint8Array;
}

const MaxBytes = 8 * 1_024 * 1_024;
const MaxPixels = 4 * 1_024 * 1_024;
const Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * The runtime surface of the AVIF decoder.
 *
 * @category Model
 * @since 1.0.0
 */
type AvifCodec = typeof import("bedform-internal:avif");

/**
 * The runtime surface of the WebP decoder.
 *
 * @category Model
 * @since 1.0.0
 */
type WebpCodec = typeof import("bedform-internal:webp");

let avifCodec: Promise<AvifCodec> | undefined;

/**
 * Decodes the standard base64 alphabet into bounded typed-array storage.
 *
 * @throws { Error } If the alphabet or padding is invalid.
 *
 * @category Decoding
 * @since 1.0.0
 */
function DecodeBase64(base64: string): Uint8Array
{
    const encoded = base64.replace(/\s/gu, "");
    const value = encoded.replace(/={1,2}$/u, "");
    if (/[^A-Za-z0-9+/]/u.test(value) || value.length % 4 === 1 ||
        (encoded.length !== value.length && encoded.length % 4 !== 0))
    {
        throw new Error("Invalid base64 image data.");
    }

    const result = new Uint8Array(Math.floor(value.length * 6 / 8));
    let bits = 0;
    let count = 0;
    let offset = 0;
    for (const character of value)
    {
        bits = bits << 6 | Alphabet.indexOf(character);
        count += 6;
        if (count >= 8)
        {
            count -= 8;
            result[offset++] = bits >> count & 255;
        }
    }

    return result;
}

/**
 * Decodes the library's bundled base64 data into a byte string on Bedrock.
 *
 * @category Decoding
 * @since 1.0.0
 */
function DecodeByteString(value: string): string
{
    const bytes = DecodeBase64(value);
    let result = "";
    for (let at = 0; at < bytes.length; at += 1_024)
    {
        result += String.fromCharCode(...bytes.subarray(at, at + 1_024));
    }

    return result;
}

/**
 * Temporarily supplies a codec intrinsic that is unavailable in the host.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
function SupplyIntrinsic(target: object, name: string, value: unknown): () => void
{
    if (typeof Reflect.get(target, name) === "function")
    {
        return (): void => {};
    }

    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true,
        value });
    return (): void =>
    {
        if (Reflect.get(target, name) === value)
        {
            if (descriptor)
            {
                Object.defineProperty(target, name, descriptor);
            }
            else
            {
                Reflect.deleteProperty(target, name);
            }
        }
    };
}

/**
 * Initializes the AVIF decoder once. Its bundled tables use Uint8Array.fromBase64 at import time.
 *
 * @category Loading
 * @since 1.0.0
 */
async function LoadAvif(): Promise<AvifCodec>
{
    const restoreBase64 = SupplyIntrinsic(Uint8Array, "fromBase64", DecodeBase64);
    const restoreAtob = SupplyIntrinsic(globalThis, "atob", DecodeByteString);
    try
    {
        return await import("@stacksjs/ts-avif/index.js" as string) as AvifCodec;
    }
    finally
    {
        restoreAtob();
        restoreBase64();
    }
}

/**
 * Reads the AVIF auxiliary alpha identifiers, which the codec treats as UTF-8 strings.
 *
 * @category Decoding
 * @since 1.0.0
 */
class AvifTextDecoder
{
    /**
     * Decodes the input as UTF-8. A malformed auxiliary identifier cannot match the codec's alpha URNs.
     *
     * @category Decoding
     * @since 1.0.0
     */
    public decode(bytes: Uint8Array): string
    {
        if (bytes.length > 128)
        {
            return "";
        }

        try
        {
            return decodeURIComponent(Array.from(bytes, (byte: number): string =>
                "%" + byte.toString(16).padStart(2, "0")).join(""));
        }
        catch
        {
            return "";
        }
    }
}

/**
 * Decodes AVIF with the codec's optional alpha-metadata reader available in restricted realms.
 *
 * @category Decoding
 * @since 1.0.0
 */
async function Avif(bytes: Uint8Array): Promise<Raster>
{
    const { decode, getAvifMetadata } = await (avifCodec ??= LoadAvif());
    const restoreTextDecoder = SupplyIntrinsic(globalThis, "TextDecoder", AvifTextDecoder);
    const restoreAtob = SupplyIntrinsic(globalThis, "atob", DecodeByteString);

    try
    {
        const info = getAvifMetadata(bytes);
        CheckDimensions(info.width, info.height);
        const { width: Width, height: Height, data: Pixels } = decode(bytes);
        CheckDimensions(Width, Height);
        return { Height,
            Pixels,
            Width };
    }
    finally
    {
        restoreAtob();
        restoreTextDecoder();
    }
}

/**
 * Requests an image through Bedrock's string-only HTTP response contract.
 *
 * @throws { Error } If the request fails or native text conversion has corrupted binary data.
 *
 * @category Loading
 * @since 1.0.0
 */
export async function Download(url: string, http: ImageHttp): Promise<RasterInput>
{
    const { body, status } = await http.get(url);
    if (status < 200 || status >= 300)
    {
        throw new Error(`Spatial Image request failed with HTTP ${status}.`);
    }

    // Some transports preserve high bytes in their runtime string. Bedrock endpoints can always
    // send a base64 string or data URL to avoid losses from UTF-8 conversion.
    if (/^(?:\u0089PNG|\u00FF\u00D8|GIF8|RIFF[\s\S]{4}WEBP|[\s\S]{4}ftyp)/u.test(body))
    {
        if (body.length > MaxBytes)
        {
            throw new Error("Invalid binary image response. Serve base64 through server-net.");
        }

        const bytes = new Uint8Array(body.length);
        for (let index = 0; index < bytes.length; index++)
        {
            const byte = body.charCodeAt(index);
            if (byte > 255)
            {
                throw new Error("Invalid binary image response. Serve base64 through server-net.");
            }

            bytes[index] = byte;
        }

        return bytes;
    }

    if (body.includes("\uFFFD"))
    {
        throw new Error("server-net could not preserve the image bytes. Serve base64 or provide Image.Load.");
    }

    return body.trim();
}

/**
 * Rejects oversized images before allocating their full raster.
 *
 * @throws { RangeError } If either source dimension exceeds the supported limits.
 *
 * @category Validation
 * @since 1.0.0
 */
function CheckDimensions(width: number, height: number): void
{
    if (!width || !height || width > 4_096 || height > 4_096 || width * height > MaxPixels)
    {
        throw new RangeError("Spatial Image supports up to 4,194,304 source pixels and 4,096 per edge.");
    }
}

/**
 * Returns bounded encoded bytes without relying on browser globals.
 *
 * @throws { Error } If the input is invalid or exceeds the encoded byte budget.
 *
 * @category Decoding
 * @since 1.0.0
 */
async function Bytes(input: RasterInput): Promise<Uint8Array>
{
    if (typeof input === "string")
    {
        if (input.length > Math.ceil(MaxBytes / 3) * 4 + 128)
        {
            throw new RangeError("Spatial Image supports up to 8 MiB of encoded data.");
        }

        const base64 = /^data:/iu.test(input)
            ? /^data:(?:image\/(?:png|jpeg|jpg|gif|webp|avif|gifv)|video\/(?:mp4|webm));base64,([\s\S]*)$/iu
                .exec(input)?.[1]
            : input;
        if (base64 === undefined)
        {
            throw new Error("Expected a supported raster base64 data URL.");
        }

        return DecodeBase64(base64);
    }

    if (input instanceof Uint8Array)
    {
        return input;
    }

    if (input instanceof ArrayBuffer)
    {
        return new Uint8Array(input);
    }

    if (input.size !== undefined && input.size > MaxBytes)
    {
        throw new RangeError("Spatial Image supports up to 8 MiB of encoded data.");
    }

    return new Uint8Array(await input.arrayBuffer());
}

/**
 * Sniffs and decodes supported web raster formats without Node APIs.
 *
 * @category Decoding
 * @since 1.0.0
 */
export async function Decode(input: RasterInput): Promise<Raster>
{
    const bytes = await Bytes(input);
    if (bytes.length > MaxBytes)
    {
        throw new RangeError("Spatial Image supports up to 8 MiB of encoded data.");
    }

    if (bytes.length >= 33 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71)
    {
        const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = header.getUint32(16);
        const height = header.getUint32(20);
        CheckDimensions(width, height);
        return DecodePng(bytes, width, height);
    }

    if (bytes[0] === 0xFF && bytes[1] === 0xD8)
    {
        const { width: Width, height: Height, data: Pixels } = DecodeJpeg(bytes, {
            maxMemoryUsageInMB: 64,
            maxResolutionInMP: MaxPixels / 1e6,
            useTArray: true
        });
        CheckDimensions(Width, Height);
        return { Height,
            Pixels,
            Width };
    }

    if (bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70 && bytes.length >= 13)
    {
        CheckDimensions(bytes[6] | bytes[7] << 8, bytes[8] | bytes[9] << 8);
        return DecodeGif(new GifReader(bytes), bytes);
    }

    if (bytes.length >= 12 && FourCC(bytes, 0) === "RIFF" && FourCC(bytes, 8) === "WEBP")
    {
        const codec = await import("@stacksjs/ts-webp/index.js" as string) as WebpCodec;
        const { decode, getWebpInfo, parseRiff } = codec;
        const chunks = parseRiff(bytes);
        const image = chunks.find((chunk: typeof chunks[number]): boolean => chunk.fourCC === "VP8L") ??
            chunks.find((chunk: typeof chunks[number]): boolean => chunk.fourCC === "VP8 ");
        if (!image)
        {
            throw new Error("Spatial Image requires a still WebP. Convert animated WebP to GIF.");
        }

        const info = getWebpInfo([ image ]);
        CheckDimensions(info.width, info.height);
        const { width: Width, height: Height, data: Pixels } = decode(bytes);
        return { Height,
            Pixels,
            Width };
    }

    if (bytes.length >= 16 && FourCC(bytes, 4) === "ftyp")
    {
        const boxEnd = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
        for (let at = 8; at + 4 <= Math.min(boxEnd, bytes.length, 256); at += at === 8 ? 8 : 4)
        {
            if ([ "avif", "avis" ].includes(FourCC(bytes, at)))
            {
                return Avif(bytes);
            }
        }

        throw new Error("Spatial Image requires GIFV video to be converted to GIF before decoding.");
    }

    if (bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3)
    {
        throw new Error("Spatial Image requires GIFV video to be converted to GIF before decoding.");
    }

    throw new Error("Unsupported raster image. Spatial Image accepts PNG, JPEG, WebP, AVIF and GIF.");
}

/**
 * Reads the four ASCII bytes of an image or video container identifier.
 *
 * @category Decoding
 * @since 1.0.0
 */
function FourCC(bytes: Uint8Array, offset: number): string
{
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}
