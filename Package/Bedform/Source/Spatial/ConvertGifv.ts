/**
 * Converts GIFV video bytes into a Bedrock-compatible animated GIF on a Node.js host.
 *
 * @module bedform/Spatial/ConvertGifv
 *
 * @file      ConvertGifv.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { FramesPerSecond } from "./Internal/RasterAnimation.js";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { tmpdir } from "node:os";

const Run = promisify(execFile);
const MaxBytes = 8 * 1_024 * 1_024;
const MaxSeconds = 30;

/**
 * Converts an MP4 or WebM payload to a looping GIF with no audio. FFmpeg must be available on
 * the Node.js host. Output is capped at 12 frames per second, 192 pixels per edge, and 30 seconds.
 * The optional executable overrides the FFmpeg path.
 *
 * @throws { Error } If the payload is unsupported, oversized, or FFmpeg fails.
 *
 * @category Converting
 * @since 1.0.0
 */
export async function ConvertGifv(bytes: Uint8Array, executable: string = "ffmpeg"): Promise<Uint8Array>
{
    const mp4 = bytes[4] === 102 && bytes[5] === 116 && bytes[6] === 121 && bytes[7] === 112;
    const webm = bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3;
    if (bytes.length > MaxBytes || !(mp4 || webm))
    {
        throw new Error("GIFV conversion requires MP4 or WebM bytes no larger than 8 MiB.");
    }

    const directory = await mkdtemp(join(tmpdir(), "bedform-gifv-"));
    try
    {
        const input = join(directory, "input");
        await writeFile(input, bytes);
        const size = "scale=w='min(iw,192)':h='min(ih,192)':force_original_aspect_ratio=decrease";
        const filter = `fps=${FramesPerSecond},${size},split[video][palette];` +
            "[palette]palettegen[p];[video][p]paletteuse";
        // Limit the input before FFmpeg buffers frames for global palette generation.
        const { stdout } = await Run(executable, [
            "-hide_banner", "-loglevel", "error", "-nostdin", "-protocol_whitelist", "file,pipe",
            "-f", mp4 ? "mov" : "matroska", "-t", String(MaxSeconds), "-i", input,
            "-map", "0:v:0", "-an", "-vf", filter, "-frames:v", String(MaxSeconds * FramesPerSecond),
            "-loop", "0", "-f", "gif", "pipe:1"
        ], { encoding: "buffer",
            maxBuffer: MaxBytes,
            timeout: 30_000,
            windowsHide: true });
        if (stdout.length < 13 || stdout[0] !== 71 || stdout[1] !== 73 || stdout[2] !== 70)
        {
            throw new Error("FFmpeg did not produce a GIF.");
        }

        return stdout;
    }
    finally
    {
        await rm(directory, { force: true,
            recursive: true });
    }
}
