/**
 * Generates the Bedform logo and the launcher's Tauri icon set from a 9 by 9 pixel definition: a
 * bedrock-style noise texture in Bedrock's three greys with a centred 5 by 5 off-white creeper face whose
 * pixels each replace exactly one texture pixel. Large outputs are scaled with nearest-neighbour sampling, so
 * texels stay crisp; small ones average each pixel's texel coverage, so the face keeps its proportions.
 *
 * @module @bedform/application/Tool/Icon
 *
 * @file      Icon.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { crc32, deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";

const IconDirectory = fileURLToPath(new URL("../Host/icons/", import.meta.url));
const Resolution = 9;

/** The smallest output size scaled by nearest neighbour; there, texel widths differ by under a sixth. */
const CrispSize = 64;

/** The texture's colours, darkest first, followed by the face's off-white; indices match {@link Texture}. */
const Palette: ReadonlyArray<string> = Object.freeze([ "#333333", "#575757", "#979797", "#ece8df" ]);
const FaceColour = 3;

/**
 * The bedrock texture, one digit per texel indexing {@link Palette}. It was annealed from a shuffle of
 * the 16 by 16 reference texture's colour proportions toward the reference's two by two pattern and
 * neighbour statistics scaled to 9 by 9 (wrapping at the edges, so it still tiles), and light texels were
 * kept away from the face.
 */
const Texture: ReadonlyArray<string> = Object.freeze([
    "000120000",
    "121000001",
    "111212202",
    "100000112",
    "201001011",
    "110121100",
    "221000022",
    "111111101",
    "210001012"
]);

/**
 * The creeper face at the texture's resolution; `X` marks a face pixel. The face's 5 by 5 bounds sit two
 * pixels from every edge, so the face is centred on the texture.
 */
const Face: ReadonlyArray<string> = Object.freeze([
    ".........",
    ".........",
    "..XX.XX..",
    "..XX.XX..",
    "....X....",
    "...XXX...",
    "...X.X...",
    ".........",
    "........."
]);

/** ICNS entry types holding PNG data, keyed by their pixel size; several sizes serve two types. */
const IcnsTypes: ReadonlyArray<readonly [ string, number ]> = Object.freeze([
    [ "icp4", 16 ],
    [ "icp5", 32 ],
    [ "ic11", 32 ],
    [ "icp6", 64 ],
    [ "ic12", 64 ],
    [ "ic07", 128 ],
    [ "ic08", 256 ],
    [ "ic13", 256 ],
    [ "ic09", 512 ],
    [ "ic14", 512 ],
    [ "ic10", 1024 ]
] as const);

const IcoSizes: ReadonlyArray<number> = Object.freeze([ 16, 24, 32, 48, 64, 256 ]);

/**
 * Returns the palette index of every logo pixel in row-major order, placing the face over the texture.
 *
 * @throws { Error } When the texture or face definition has the wrong shape or an unknown colour.
 *
 * @category Tools
 * @since 1.0.0
 */
function compose(): ReadonlyArray<number>
{
    if (Texture.length !== Resolution || Face.length !== Resolution)
    {
        throw new Error("The logo definition has the wrong number of rows.");
    }

    const pixels: Array<number> = [];
    for (let y = 0; y < Resolution; ++y)
    {
        const row = Texture[y] ?? "";
        const faceRow = Face[y] ?? "";
        if (row.length !== Resolution || faceRow.length !== Resolution)
        {
            throw new Error(`Row ${ y } of the logo definition has the wrong length.`);
        }

        for (let x = 0; x < Resolution; ++x)
        {
            const texel = Number(row[x]);
            if (!(texel >= 0 && texel < FaceColour))
            {
                throw new Error(`Texel (${ x }, ${ y }) is not a bedrock colour.`);
            }

            pixels.push(faceRow[x] === "X" ? FaceColour : texel);
        }
    }

    return pixels;
}

/**
 * Converts a `#rrggbb` palette entry to its red, green and blue bytes.
 *
 * @category Tools
 * @since 1.0.0
 */
function channels(colour: string): readonly [ number, number, number ]
{
    const value = Number.parseInt(colour.slice(1), 16);
    return [ value >> 16 & 0xFF, value >> 8 & 0xFF, value & 0xFF ];
}

/**
 * Wraps data in a PNG chunk of the given type, with its length and CRC.
 *
 * @category Tools
 * @since 1.0.0
 */
function chunk(type: string, data: Buffer): Buffer
{
    const header = Buffer.alloc(8);
    header.writeUInt32BE(data.length, 0);
    header.write(type, 4, "latin1");
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([ header.subarray(4), data ])), 0);
    return Buffer.concat([ header, data, checksum ]);
}

/**
 * Converts an sRGB channel byte to linear light between 0 and 1.
 *
 * @category Tools
 * @since 1.0.0
 */
function linear(channel: number): number
{
    const value = channel / 255;
    return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/**
 * Converts linear light between 0 and 1 to an sRGB channel byte.
 *
 * @category Tools
 * @since 1.0.0
 */
function encoded(value: number): number
{
    const channel = value <= 0.003_130_8 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, channel)) * 255);
}

/**
 * Returns the colour of one output pixel of a logo rendered at the given size. Sizes that are a multiple
 * of the resolution, or at least {@link CrispSize}, take the texel under the pixel's centre; smaller sizes
 * average every texel the pixel covers in linear light, weighted by the area it covers.
 *
 * @category Tools
 * @since 1.0.0
 */
function sample(pixels: ReadonlyArray<number>, size: number, x: number, y: number): ReadonlyArray<number>
{
    const colours = Palette.map(channels);
    const texelColour = (texelX: number, texelY: number): ReadonlyArray<number> =>
        colours[pixels[texelY * Resolution + texelX] ?? 0] ?? [ 0, 0, 0 ];

    if (size % Resolution === 0 || size >= CrispSize)
    {
        return texelColour(
            Math.floor((x + 0.5) * Resolution / size),
            Math.floor((y + 0.5) * Resolution / size));
    }

    const scale = Resolution / size;
    const total = [ 0, 0, 0 ];

    for (let texelY = Math.floor(y * scale); texelY < Math.min(Resolution, Math.ceil((y + 1) * scale)); ++texelY)
    {
        const height = Math.min(texelY + 1, (y + 1) * scale) - Math.max(texelY, y * scale);

        for (let texelX = Math.floor(x * scale); texelX < Math.min(Resolution, Math.ceil((x + 1) * scale)); ++texelX)
        {
            const width = Math.min(texelX + 1, (x + 1) * scale) - Math.max(texelX, x * scale);
            const weight = width * height / (scale * scale);

            texelColour(texelX, texelY).forEach((channel: number, index: number): void =>
            {
                total[index] = (total[index] ?? 0) + linear(channel) * weight;
            });
        }
    }

    return total.map(encoded);
}

/**
 * Encodes the logo as an opaque RGBA PNG of the given size; see {@link sample} for how pixels are chosen.
 *
 * @category Tools
 * @since 1.0.0
 */
function png(pixels: ReadonlyArray<number>, size: number): Buffer
{
    const stride = size * 4 + 1;
    const raw = Buffer.alloc(stride * size);
    for (let y = 0; y < size; ++y)
    {
        for (let x = 0; x < size; ++x)
        {
            raw.set([ ...sample(pixels, size, x, y), 0xFF ], y * stride + 1 + x * 4);
        }
    }

    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header.set([ 8, 6, 0, 0, 0 ], 8);
    return Buffer.concat([
        Buffer.from([ 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A ]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw, { level: 9 })),
        chunk("IEND", Buffer.alloc(0))
    ]);
}

/**
 * Builds a Windows ICO file whose frames are PNG images of the given sizes.
 *
 * @category Tools
 * @since 1.0.0
 */
function ico(pixels: ReadonlyArray<number>): Buffer
{
    const frames = IcoSizes.map((size: number): Buffer => png(pixels, size));
    const header = Buffer.alloc(6 + 16 * frames.length);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(frames.length, 4);
    let offset = header.length;
    frames.forEach((frame: Buffer, index: number): void =>
    {
        const size = IcoSizes[index] ?? 0;
        const entry = 6 + 16 * index;
        header.writeUInt8(size >= 256 ? 0 : size, entry);
        header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
        header.writeUInt16LE(1, entry + 4);
        header.writeUInt16LE(32, entry + 6);
        header.writeUInt32LE(frame.length, entry + 8);
        header.writeUInt32LE(offset, entry + 12);
        offset += frame.length;
    });
    return Buffer.concat([ header, ...frames ]);
}

/**
 * Builds a macOS ICNS file whose entries are PNG images.
 *
 * @category Tools
 * @since 1.0.0
 */
function icns(pixels: ReadonlyArray<number>): Buffer
{
    const entries = IcnsTypes.map(([ type, size ]: readonly [ string, number ]): Buffer =>
    {
        const data = png(pixels, size);
        const header = Buffer.alloc(8);
        header.write(type, 0, "latin1");
        header.writeUInt32BE(data.length + 8, 4);
        return Buffer.concat([ header, data ]);
    });
    const header = Buffer.alloc(8);
    header.write("icns", 0, "latin1");
    const length = entries.reduce((total: number, entry: Buffer): number => total + entry.length, 8);

    header.writeUInt32BE(length, 4);
    return Buffer.concat([ header, ...entries ]);
}

/**
 * Builds the scalable SVG master of the logo, merging each row's runs of one colour into a rectangle.
 *
 * @category Tools
 * @since 1.0.0
 */
function svg(pixels: ReadonlyArray<number>): string
{
    const rectangles: Array<string> = [];
    for (let y = 0; y < Resolution; ++y)
    {
        let start = 0;
        for (let x = 1; x <= Resolution; ++x)
        {
            const colour = pixels[y * Resolution + start];
            if (x === Resolution || pixels[y * Resolution + x] !== colour)
            {
                const fill = Palette[colour ?? 0] ?? "";
                const width = x - start;

                rectangles.push(`  <rect x="${ start }" y="${ y }" width="${ width }" height="1"`
                    + ` fill="${ fill }"/>`);
                start = x;
            }
        }
    }

    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ Resolution } ${ Resolution }"`
            + " shape-rendering=\"crispEdges\">",
        "  <title>Bedform</title>",
        ...rectangles,
        "</svg>",
        ""
    ].join("\n");
}

const Pixels = compose();
const Outputs: ReadonlyArray<readonly [ string, Buffer | string ]> = [
    [ "Source.svg", svg(Pixels) ],
    [ "32x32.png", png(Pixels, 32) ],
    [ "128x128.png", png(Pixels, 128) ],
    [ "128x128@2x.png", png(Pixels, 256) ],
    [ "icon.png", png(Pixels, 512) ],
    [ "icon.ico", ico(Pixels) ],
    [ "icon.icns", icns(Pixels) ]
];
for (const [ name, data ] of Outputs)
{
    await writeFile(join(IconDirectory, name), data);
    console.log(`Wrote Host/icons/${ name }.`);
}
