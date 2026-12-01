/**
 * Types for explicit raster codec entry points that operate on Bedrock typed arrays.
 *
 * @module bedform/Spatial/Internal/RasterCodecs
 *
 * @file      RasterCodecs.d.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

declare module "omggif/omggif.js"
{
    export { GifReader } from "omggif";
}

declare module "bedform-internal:webp"
{
    export function decode(data: Uint8Array): { data: Uint8Array; width: number; height: number };
    export function parseRiff(data: Uint8Array): Array<{ fourCC: string; data: Uint8Array }>;
    export function getWebpInfo(chunks: ReturnType<typeof parseRiff>): { width: number; height: number };
}

declare module "bedform-internal:avif"
{
    export function decode(data: Uint8Array): { data: Uint8Array; width: number; height: number };
    export function getAvifMetadata(data: Uint8Array): { width: number; height: number };
}

declare module "jpeg-js/lib/decoder.js"
{
    /**
     * Decodes JPEG into RGBA with the decoder's typed-array mode enabled.
     *
     * @category Decoding
     * @since 1.0.0
     */
    const Decode: (bytes: Uint8Array, options: {
        readonly maxMemoryUsageInMB: number;
        readonly maxResolutionInMP: number;
        readonly useTArray: true;
    }) => { readonly width: number;
        readonly height: number;
        readonly data: Uint8Array };

    export default Decode;
}
