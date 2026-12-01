/**
 * Generates the Bedform logo and the launcher's Tauri icon set: a 9 by 9 bedrock-style noise texture in
 * Bedrock's three greys, overlaid with a centred off-white creeper face drawn on its own 6 by 6 grid, whose
 * pixels are independent of the texture's. Every output is scaled with nearest-neighbour sampling, so
 * texels and face pixels stay crisp at all sizes. A dark variant, with a lighter texture and a dark face,
 * is rendered from the same pixels for Windows' dark mode.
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

/**
 * The logo's colour schemes: each lists the texture's colours, darkest first, followed by the face's colour;
 * indices match {@link Texture}. `Light` is the logo itself, in Bedrock's greys with an off-white face.
 * `Dark` is the variant for dark backgrounds: every grey is raised by the same amount, which keeps the gaps
 * between them, and so the texture's pattern, unchanged, and the face takes a warm near-black that mirrors
 * the off-white and stands out sharply against the bright texture.
 */
const Palette = Object.freeze({
    Light: Object.freeze([ "#333333", "#575757", "#979797", "#ece8df" ]),
    Dark: Object.freeze([ "#989898", "#bcbcbc", "#fcfcfc", "#0f0d09" ])
} as const);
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
    "111010202",
    "100000112",
    "201001011",
    "110121100",
    "221000022",
    "111111101",
    "210001012"
]);

/**
 * The creeper face on its own grid; `X` marks a face pixel. It follows the classic creeper face: two by two
 * eyes, a two-wide nose, a four-wide mouth and two one-wide legs.
 */
const Face: ReadonlyArray<string> = Object.freeze([
    "XX..XX",
    "XX..XX",
    "..XX..",
    ".XXXX.",
    ".XXXX.",
    ".X..X."
]);
const FaceResolution = 6;

/**
 * Logo units per texel. Positions are measured in logo units so that both the texel edges and the face
 * pixel edges fall on whole units; the SVG master uses them as its coordinates.
 */
const TexelSize = 10;

/** The width of one face pixel in logo units, so that the face spans three fifths of the logo. */
const FacePixelSize = 9;

/** The logo-unit offset of the face from the top and left edges, which centres it. */
const FaceOrigin = (Resolution * TexelSize - FaceResolution * FacePixelSize) / 2;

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

/**
 * ICO frame sizes. Besides the usual sizes, they include every small (16 px) and taskbar (24 px) icon size
 * at the display scales Windows offers up to 300%, so that Windows finds an exact frame instead of
 * resampling a neighbouring one.
 */
const IcoSizes: ReadonlyArray<number> = Object.freeze([
    16, 20, 24, 28, 30, 32, 36, 40, 42, 48, 54, 56, 60, 64, 72, 96, 256
]);

/**
 * Returns the palette index of every texel in row-major order, after checking the texture and face
 * definitions.
 *
 * @throws { Error } When the texture or face definition has the wrong shape or an unknown colour.
 *
 * @category Tools
 * @since 1.0.0
 */
function compose(): ReadonlyArray<number>
{
    if (Texture.length !== Resolution || Face.length !== FaceResolution)
    {
        throw new Error("The logo definition has the wrong number of rows.");
    }

    if (Face.some((row: string): boolean => row.length !== FaceResolution))
    {
        throw new Error("A row of the face definition has the wrong length.");
    }

    const pixels: Array<number> = [];
    for (let y = 0; y < Resolution; ++y)
    {
        const row = Texture[y] ?? "";
        if (row.length !== Resolution)
        {
            throw new Error(`Row ${ y } of the texture definition has the wrong length.`);
        }

        for (let x = 0; x < Resolution; ++x)
        {
            const texel = Number(row[x]);
            if (!(texel >= 0 && texel < FaceColour))
            {
                throw new Error(`Texel (${ x }, ${ y }) is not a bedrock colour.`);
            }

            pixels.push(texel);
        }
    }

    return pixels;
}

/**
 * Returns whether the face covers the face pixel at the given column and row, which may lie outside the
 * face's grid.
 *
 * @category Tools
 * @since 1.0.0
 */
function isFace(column: number, row: number): boolean
{
    return column >= 0 && column < FaceResolution && Face[row]?.[column] === "X";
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
 * Returns the colour of one output pixel of the logo rendered at the given size: the face's colour when the
 * pixel's centre lies on a face pixel, and otherwise the texel under the centre. Every texel and face pixel
 * edge lies a multiple of nine logo units from the logo's edge, so at any even size no edge passes through a
 * pixel centre; the centred face therefore stays symmetric and crisp even where the size is not a multiple
 * of either grid.
 *
 * @category Tools
 * @since 1.0.0
 */
function sample(
    pixels: ReadonlyArray<number>,
    palette: ReadonlyArray<string>,
    size: number,
    x: number,
    y: number
): ReadonlyArray<number>
{
    const unitX = (x + 0.5) * Resolution * TexelSize / size;
    const unitY = (y + 0.5) * Resolution * TexelSize / size;
    const face = isFace(
        Math.floor((unitX - FaceOrigin) / FacePixelSize),
        Math.floor((unitY - FaceOrigin) / FacePixelSize)
    );
    const texel = pixels[Math.floor(unitY / TexelSize) * Resolution + Math.floor(unitX / TexelSize)] ?? 0;

    return channels(palette[face ? FaceColour : texel] ?? "#000000");
}

/**
 * Encodes the logo in the given palette as an opaque RGBA PNG of the given size; see {@link sample} for how
 * pixels are chosen.
 *
 * @category Tools
 * @since 1.0.0
 */
function png(pixels: ReadonlyArray<number>, palette: ReadonlyArray<string>, size: number): Buffer
{
    const stride = size * 4 + 1;
    const raw = Buffer.alloc(stride * size);
    for (let y = 0; y < size; ++y)
    {
        for (let x = 0; x < size; ++x)
        {
            raw.set([ ...sample(pixels, palette, size, x, y), 0xFF ], y * stride + 1 + x * 4);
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
 * Builds a Windows ICO file whose frames are PNG images of the logo in the given palette at {@link IcoSizes}.
 *
 * @category Tools
 * @since 1.0.0
 */
function ico(pixels: ReadonlyArray<number>, palette: ReadonlyArray<string>): Buffer
{
    const frames = IcoSizes.map((size: number): Buffer => png(pixels, palette, size));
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
 * Builds a macOS ICNS file whose entries are PNG images of the logo in the given palette.
 *
 * @category Tools
 * @since 1.0.0
 */
function icns(pixels: ReadonlyArray<number>, palette: ReadonlyArray<string>): Buffer
{
    const entries = IcnsTypes.map(([ type, size ]: readonly [ string, number ]): Buffer =>
    {
        const data = png(pixels, palette, size);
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
 * Returns one SVG rectangle in logo units.
 *
 * @category Tools
 * @since 1.0.0
 */
function rectangle(x: number, y: number, width: number, height: number, fill: string): string
{
    return `  <rect x="${ x }" y="${ y }" width="${ width }" height="${ height }" fill="${ fill }"/>`;
}

/**
 * Builds the scalable SVG master of the logo in the given palette, in logo units: the texture, then the
 * face over it, merging each row's runs of one colour into a rectangle.
 *
 * @category Tools
 * @since 1.0.0
 */
function svg(pixels: ReadonlyArray<number>, palette: ReadonlyArray<string>): string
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
                const width = (x - start) * TexelSize;
                rectangles.push(rectangle(start * TexelSize, y * TexelSize, width, TexelSize,
                    palette[colour ?? 0] ?? ""));
                start = x;
            }
        }
    }

    for (let row = 0; row < FaceResolution; ++row)
    {
        for (let column = 0; column < FaceResolution; ++column)
        {
            if (!isFace(column, row) || isFace(column - 1, row))
            {
                continue;
            }

            let end = column + 1;
            while (isFace(end, row))
            {
                ++end;
            }

            rectangles.push(rectangle(FaceOrigin + column * FacePixelSize, FaceOrigin + row * FacePixelSize,
                (end - column) * FacePixelSize, FacePixelSize, palette[FaceColour] ?? ""));
        }
    }

    const extent = Resolution * TexelSize;
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ extent } ${ extent }"`
            + " shape-rendering=\"crispEdges\">",
        "  <title>Bedform</title>",
        ...rectangles,
        "</svg>",
        ""
    ].join("\n");
}

const Pixels = compose();
/**
 * The generated files. `icon-dark.ico` is not part of Tauri's icon set: the host embeds it and shows it in
 * place of `icon.ico` in the title bar and taskbar while Windows is in dark mode.
 */
const Outputs: ReadonlyArray<readonly [ string, Buffer | string ]> = [
    [ "Source.svg", svg(Pixels, Palette.Light) ],
    [ "SourceDark.svg", svg(Pixels, Palette.Dark) ],
    [ "32x32.png", png(Pixels, Palette.Light, 32) ],
    [ "128x128.png", png(Pixels, Palette.Light, 128) ],
    [ "128x128@2x.png", png(Pixels, Palette.Light, 256) ],
    [ "icon.png", png(Pixels, Palette.Light, 512) ],
    [ "icon.ico", ico(Pixels, Palette.Light) ],
    [ "icon-dark.ico", ico(Pixels, Palette.Dark) ],
    [ "icon.icns", icns(Pixels, Palette.Light) ]
];
for (const [ name, data ] of Outputs)
{
    await writeFile(join(IconDirectory, name), data);
    console.log(`Wrote Host/icons/${ name }.`);
}
