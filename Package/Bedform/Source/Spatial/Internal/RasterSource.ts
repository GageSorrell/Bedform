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

/* eslint-disable @typescript-eslint/triple-slash-reference -- The codec aliases are ambient. */
/// <reference path="./RasterCodecs.d.ts" />
/* eslint-enable @typescript-eslint/triple-slash-reference */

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
 * Encoded PNG, JPEG or GIF data, as bytes, a Blob, base64 or a base64 data URL.
 *
 * @category Model
 * @since 1.0.0
 */
export type RasterInput = string | ArrayBuffer | Uint8Array | ImageBlob;

/**
 * A decoded static image in straight-alpha RGBA byte order.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Raster {
    readonly Width: number;
    readonly Height: number;
    readonly Pixels: Uint8Array;
}

const MaxBytes = 8 * 1_024 * 1_024;
const MaxPixels = 4 * 1_024 * 1_024;
const Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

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
    if (/^(?:\u0089PNG|\u00FF\u00D8|GIF8)/u.test(body))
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

        const base64 = input.startsWith("data:")
            ? /^data:image\/(?:png|jpeg|jpg|gif);base64,([\s\S]*)$/iu.exec(input)?.[1]
            : input;
        if (base64 === undefined)
        {
            throw new Error("Expected a PNG, JPEG or GIF base64 data URL.");
        }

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
 * Sniffs and decodes PNG, JPEG or the first GIF frame without Node APIs.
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
        const reader = new GifReader(bytes);
        const { width: Width, height: Height } = reader;
        const first = reader.frameInfo(0);
        if (first.x + first.width > Width || first.y + first.height > Height)
        {
            throw new Error("GIF frame exceeds the image dimensions.");
        }

        const Pixels = new Uint8Array(Width * Height * 4);
        reader.decodeAndBlitFrameRGBA(0, Pixels);
        return { Height,
            Pixels,
            Width };
    }

    throw new Error("Unsupported raster image. Spatial Image accepts PNG, JPEG and GIF.");
}
