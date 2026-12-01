/**
 * Encodes inline colors and byte-safe visual lines shared by spatial layout and native presentation.
 *
 * @module bedform/Spatial/Internal/TextLines
 *
 * @file      TextLines.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Measurement from "../Measurement.js";
import type { Line, Run } from "../Layout.js";
import { TextFont, type TextProps } from "../ComponentTypes.js";
import { Canvas } from "./TextMetrics.generated.js";
import { Tint } from "../../Canvas/Surface.js";

/**
 * Bedrock formatting colors, including its material colors and current blue.
 *
 * @category Constant
 * @since 1.0.0
 */
const Palette = Object.freeze({
    0: "#000000",
    1: "#0000AA",
    2: "#00AA00",
    3: "#00AAAA",
    4: "#AA0000",
    5: "#AA00AA",
    6: "#FFAA00",
    7: "#C5C5C5",
    8: "#545454",
    9: "#447FFF",
    a: "#55FF55",
    b: "#54FFFF",
    c: "#FF5555",
    d: "#FF55FF",
    e: "#FFFF55",
    f: "#FFFFFF",
    g: "#DDD605",
    h: "#E3D4D1",
    i: "#CECACA",
    j: "#443A3B",
    m: "#971607",
    n: "#B4684D",
    p: "#DEB12D",
    q: "#47A036",
    s: "#2CBAA8",
    t: "#21497B",
    u: "#9A5CC6",
    v: "#EB7114"
});
// The stock Unicode page's U+2065 cell has no ink. Canvas PUA alone does not select the fine font.
const SwitchCharacter = "\u2065";
const SwitchAdvance = Measurement.GlyphWidth(SwitchCharacter.codePointAt(0)!, TextFont.Mojangles);
// The 16-row Canvas cell reserves rows 4–13 for capitals and keeps descending ink on a separate row.
const TenCellHeight = 16;
const TenLineCharacters = 42;

/**
 * A transmitted visual line, retaining source offsets and the advance of the encoded payload.
 * `PaddedWidth` is the total advance including both font switches, when present.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PreparedLine extends Line {
    readonly Encoded: string;
    readonly PaddedWidth: number;
    readonly PrefixWidth: number;
    readonly Height: number;
    readonly Font: NonNullable<TextProps["Font"]>;
}

/**
 * The nominal line pitch of a font in layout pixels. Legacy lines that need the fine font fall back
 * to the shorter Unicode pitch.
 *
 * @category Getter
 * @since 1.0.0
 */
export function LinePitch(font: TextProps["Font"]): number
{
    return font === TextFont.Ten ? TenCellHeight
        : font === TextFont.Legacy ? Measurement.Limits.LargePitch : Measurement.Limits.UnicodePitch;
}

/**
 * Places the visible line within the available width, leaving overwide glyphs at the start.
 *
 * @category Converting
 * @since 1.0.0
 */
export function LineOffset(visible: number, available: number, align: TextProps["TextAlign"]): number
{
    const remaining = Math.max(0, available - visible);
    return align === "center" ? remaining / 2 : align === "end" ? remaining : 0;
}

/**
 * Resolves nested colors to the nearest Bedrock color; reset restores the exact outer native color.
 * Alpha cannot vary within a TextPrimitive and must match the outer color.
 *
 * @throws { Error } If inline alpha differs from the outer color.
 *
 * @category Encoding
 * @since 1.0.0
 */
function ColorCode(color: TextProps["Color"], base: TextProps["Color"]): string
{
    const value = Tint(color);
    const outer = Tint(base);
    if (value.alpha !== outer.alpha)
    {
        throw new Error("Nested Text alpha must match its outer Text.");
    }

    if (value.red === outer.red && value.green === outer.green && value.blue === outer.blue)
    {
        return "§r";
    }

    let best = "f";
    let distance = Infinity;
    for (const [ code, hex ] of Object.entries(Palette))
    {
        const candidate = Tint(hex);
        const next = (candidate.red - value.red) ** 2 + (candidate.green - value.green) ** 2 +
            (candidate.blue - value.blue) ** 2;
        if (next < distance)
        {
            best = code;
            distance = next;
        }
    }

    return `§${best}`;
}

/**
 * A source token expands to zero or more native characters before entering the line wrapper.
 *
 * @category Model
 * @since 1.0.0
 */
interface Token {
    readonly Source: string;
    readonly Encoded: string;
    readonly Formatting: boolean;
    readonly Run?: Run;
}

/**
 * Text transformed once per layout, regardless of how often its available width is measured.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Substitution {
    readonly Lines: ReadonlyArray<ReadonlyArray<Token>>;
    readonly ForceFine: boolean;
}

/**
 * Collects nonfatal font substitutions with their originating inline Text identity.
 *
 * @category Model
 * @since 1.0.0
 */
export type Report = (message: string, run?: Run) => void;

/**
 * An unsupported source character with its inline component identity for error-boundary routing.
 *
 * @category Error
 * @since 1.0.0
 */
export class UnsupportedGlyph extends Error
{
    constructor(message: string, readonly NodeId?: number)
    {
        super(message);
    }
}

/**
 * Returns the Canvas Ten stand-in for printable ASCII, using the capital for lowercase letters.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Ten(character: string): string | undefined
{
    let code = character.codePointAt(0)!;
    if (code < 0x20 || code > 0x7E)
    {
        return undefined;
    }

    if (code >= 0x61 && code <= 0x7A)
    {
        code -= 0x20;
    }

    return String.fromCodePoint(Canvas.TenBase + code - 0x20 - (code >= 0x7B ? 26 : 0));
}

/**
 * Applies the chosen fallback once per unsupported source character. Explicit source line breaks
 * and original UTF-16 offsets survive substitution, including when wrapping splits a replacement.
 *
 * @throws { Error } If text contains NUL, a fixed replacement is invalid, or fallback is Error.
 *
 * @category Transforming
 * @since 1.0.0
 */
export function Substitute(value: string, runs: ReadonlyArray<Run>, props: TextProps,
    report?: Report): Substitution
{
    if (value.includes("\u0000"))
    {
        throw new Error("Text cannot contain U+0000.");
    }

    const font = props.Font ?? TextFont.Mojangles;
    const fallback = props.Fallback ?? TextFont.Mojangles;
    const native = (character: string): string | undefined =>
    {
        if (character === "\n" || character === "\u0000" || character === "§")
        {
            return undefined;
        }

        if (font === TextFont.Ten)
        {
            return Ten(character);
        }

        return font === TextFont.Mojangles || Measurement.HasGlyph(character.codePointAt(0)!, TextFont.Legacy)
            ? character : undefined;
    };

    if (font !== TextFont.Mojangles && typeof fallback === "object" &&
        [ ...fallback.Replace ].some((character: string) => native(character) === undefined))
    {
        throw new Error(`Text Fallback.Replace must contain only ${font} characters.`);
    }

    let forceFine = false;
    let offset = 0;
    let runIndex = 0;
    const lines = value.split("\n").map((line: string, index: number): ReadonlyArray<Token> =>
    {
        let column = 0;
        const tokens = (line.match(/§.|[^]/gu) ?? []).map((source: string): Token =>
        {
            while (runIndex < runs.length && offset >= runs[runIndex].Start + runs[runIndex].Length)
            {
                runIndex++;
            }

            const run = runs[runIndex]?.Start <= offset ? runs[runIndex] : undefined;
            const start = column;
            offset += source.length;
            column += source.length;
            const formatting = source.startsWith("§");
            let encoded = source;
            if (formatting)
            {
                const code = source.slice(1).toLowerCase();
                if (!(code in Palette) && code !== "r" &&
                    !(code.length === 1 && "klo".includes(code) && props.Measure))
                {
                    throw new Error(`Unsupported Text formatting ${source}.`);
                }

                if (font === TextFont.Ten)
                {
                    encoded = "";
                }
            }
            else
            {
                const glyph = native(source);
                if (glyph !== undefined)
                {
                    encoded = glyph;
                }
                else if (fallback === TextFont.Mojangles)
                {
                    forceFine ||= font === TextFont.Legacy && props.FallbackScope === "Text";
                }
                else if (fallback === "Error")
                {
                    const location = `line ${index + 1}, offset ${start}`;
                    throw new UnsupportedGlyph(
                        `${font} Text cannot render ${JSON.stringify(source)} at ${location}.`, run?.Id
                    );
                }
                else
                {
                    const replacement = typeof fallback === "function" ? fallback(source, start, line)
                        : typeof fallback === "object" ? fallback.Replace : "";
                    encoded = "";
                    let accepted = "";
                    let omitted = "";
                    for (const character of replacement)
                    {
                        const mapped = native(character);
                        if (mapped === undefined)
                        {
                            omitted += character;
                        }
                        else
                        {
                            accepted += character;
                            encoded += mapped;
                        }
                    }

                    const action = accepted
                        ? `Replaced ${JSON.stringify(source)} with ${JSON.stringify(accepted)}`
                        : `Omitted ${JSON.stringify(source)}`;
                    const detail = omitted
                        ? `; omitted unsupported replacement ${JSON.stringify(omitted)}`
                        : "";
                    const location = `line ${index + 1}, offset ${start}`;
                    report?.(`${action} in ${font} Text at ${location}${detail}.`, run);
                }
            }

            return { Encoded: encoded,
                Formatting: formatting,
                Run: run,
                Source: source };
        });
        offset++;
        return tokens;
    });
    return { ForceFine: forceFine,
        Lines: lines };
}

/**
 * Selects the client font and measures the encoded payload, excluding the switch from visible width.
 *
 * @throws { RangeError } If a custom measure returns an invalid width.
 *
 * @category Encoding
 * @since 1.0.0
 */
function EncodeLine(body: string, props: TextProps, forceFine: boolean):
Pick<PreparedLine, "Encoded" | "Font" | "Height" | "PaddedWidth" | "PrefixWidth" | "Width">
{
    const font = props.Font ?? TextFont.Mojangles;
    const visible = body.replace(/§./gu, "");
    const points = [ ...visible ].map((character: string) => character.codePointAt(0)!);
    const isLarge = (code: number): boolean => Measurement.HasGlyph(code, TextFont.Legacy);
    const large = points.every(isLarge);
    const ten = font === TextFont.Ten;
    const legacy = font === TextFont.Legacy && large && !forceFine;
    const selected = ten ? TextFont.Ten : legacy ? TextFont.Legacy : TextFont.Mojangles;
    const needsSwitch = !legacy && points.some(isLarge) && points.every((code: number) =>
        isLarge(code) || (code >= Canvas.First && code < Canvas.First + Canvas.Advances.length));
    // Symmetric invisible cells keep the native center independent of their exact advance.
    const switchCell = needsSwitch ? SwitchCharacter : "";
    const measure = (text: string): number =>
    {
        const plain = text.replace(/§[0-9a-jm-np-v]/giu, "");
        const override = props.Measure?.(plain, selected);
        if (override !== undefined)
        {
            if (!Number.isFinite(override) || override < 0)
            {
                throw new RangeError("Text Measure must return a finite nonnegative width.");
            }

            return override;
        }

        let pixels = 0;
        for (const character of plain.replace(/§./gu, ""))
        {
            const code = character.codePointAt(0)!;
            const advance = Canvas.Advances.charCodeAt(code - Canvas.First) - 48;
            pixels += Number.isNaN(advance) ? Measurement.GlyphWidth(code,
                legacy ? TextFont.Legacy : TextFont.Mojangles) : advance;
        }

        return pixels;
    };

    const lineWidth = measure(body);
    const prefixWidth = needsSwitch ? SwitchAdvance : 0;
    return { Encoded: switchCell + body + switchCell,
        Font: selected,
        Height: ten ? TenCellHeight
            : legacy ? Measurement.Limits.LargePitch : Measurement.Limits.UnicodePitch,
        PaddedWidth: lineWidth + 2 * prefixWidth,
        PrefixWidth: prefixWidth,
        Width: lineWidth };
}

/**
 * Encodes and wraps visual lines in the final font, counting substitutions, formatting, font
 * switches in the native UTF-8 byte limit.
 *
 * @throws { Error } If a token exceeds the byte budget or a measurement is invalid.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function Prepare(
    value: string, runs: ReadonlyArray<Run>, props: TextProps, width?: number,
    substituted: Substitution = Substitute(value, runs, props)
): ReadonlyArray<PreparedLine>
{
    const ten = props.Font === TextFont.Ten;
    const finish = (body: string): ReturnType<typeof EncodeLine> =>
        EncodeLine(body, props, substituted.ForceFine);
    const lines: Array<PreparedLine> = [];
    let body = "";
    let source = "";
    let start = 0;
    let y = 0;
    let count = 0;
    let active = "§r";
    let runCode = "§r";
    let current = finish(body);
    const push = (): void =>
    {
        lines.push(Object.freeze({ ...current,
            Length: source.length,
            Start: start,
            Value: source,
            X: LineOffset(current.Width, width ?? current.Width, props.TextAlign),
            Y: y }));
        y += current.Height + (props.LineGap ?? 0);
        start += source.length;
        source = "";
        body = active === "§r" ? "" : active;
        count = 0;
        current = finish(body);
    };

    for (const tokens of substituted.Lines)
    {
        for (const token of tokens)
        {
            if (!token.Encoded)
            {
                source += token.Source;
                continue;
            }

            const nextRun = ten ? "§r" : ColorCode(token.Run?.Color ?? props.Color, props.Color);
            let transition = nextRun !== runCode ? nextRun : "";
            runCode = nextRun;
            const parts = token.Formatting ? [ token.Encoded ] : [ ...token.Encoded ];
            for (const [ index, part ] of parts.entries())
            {
                let candidate = finish(body + transition + part);
                const tooWide = count > 0 && width !== undefined && candidate.Width > width;
                const tooMany = ten && count >= TenLineCharacters;
                const tooLong = Measurement.Utf8Bytes(candidate.Encoded) > Measurement.Limits.LineBytes;
                if (tooWide || tooMany || ((source || count) && tooLong))
                {
                    push();
                    candidate = finish(body + transition + part);
                }

                if (Measurement.Utf8Bytes(candidate.Encoded) > Measurement.Limits.LineBytes)
                {
                    throw new Error("A Text token exceeds the native line byte budget.");
                }

                body += transition + part;
                current = candidate;
                active = transition || active;
                if (token.Formatting)
                {
                    active = /^§[klo]$/iu.test(part) ? active + part : part;
                }
                else
                {
                    count++;
                }

                if (index === 0)
                {
                    source += token.Source;
                }

                transition = "";
            }
        }

        push();
        start++;
    }

    return Object.freeze(lines);
}
