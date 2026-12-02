/**
 * A dependency-free QR Code encoder (byte mode, error correction level M, versions 1 to 10) and a
 * minimal grayscale PNG writer, so phone input prompts render their public link locally through the
 * spatial Image component without any network request.
 *
 * @module bedform/Spatial/Internal/PhoneInput/QrCode
 *
 * @file      QrCode.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The modules of an encoded symbol, row by row; true is dark.
 *
 * @category Model
 * @since 1.0.0
 */
export interface QrMatrix
{
    readonly Version: number;
    readonly Size: number;
    readonly Modules: ReadonlyArray<ReadonlyArray<boolean>>;
}

/** Error-correction codewords per block at level M, indexed by version. */
const EccPerBlock: ReadonlyArray<number> = [ 0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26 ];

/** Error-correction blocks at level M, indexed by version. */
const EccBlocks: ReadonlyArray<number> = [ 0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5 ];

/** Level M's two format bits. */
const LevelBits: number = 0;

/** The widest version this encoder supports. */
const MaxVersion: number = 10;

/**
 * Data and function modules available in a version.
 *
 * @category Getter
 * @since 1.0.0
 */
function RawModules(Version: number): number
{
    let result: number = (16 * Version + 128) * Version + 64;
    if (Version >= 2)
    {
        const alignments: number = Math.floor(Version / 7) + 2;
        result -= (25 * alignments - 10) * alignments - 55;
        if (Version >= 7)
        {
            result -= 36;
        }
    }

    return result;
}

/**
 * Data codewords available in a version at level M.
 *
 * @category Getter
 * @since 1.0.0
 */
function DataCodewords(Version: number): number
{
    return Math.floor(RawModules(Version) / 8) - EccPerBlock[Version]! * EccBlocks[Version]!;
}

/**
 * Centre coordinates of the alignment patterns along one axis.
 *
 * @category Getter
 * @since 1.0.0
 */
function AlignmentPositions(Version: number): Array<number>
{
    if (Version === 1)
    {
        return [];
    }

    const count: number = Math.floor(Version / 7) + 2;
    const step: number = Math.ceil((Version * 4 + 4) / (count * 2 - 2)) * 2;
    const result: Array<number> = [ 6 ];
    for (let position: number = Version * 4 + 10; result.length < count; position -= step)
    {
        result.splice(1, 0, position);
    }

    return result;
}

/**
 * Multiplies two GF(256) elements modulo the QR polynomial 0x11D.
 *
 * @category Math
 * @since 1.0.0
 */
function Multiply(X: number, Y: number): number
{
    let result: number = 0;
    for (let bit: number = 7; bit >= 0; bit--)
    {
        result = result << 1 ^ (result >>> 7) * 0x1_1d;
        result ^= (Y >>> bit & 1) * X;
    }

    return result & 0xff;
}

/**
 * The Reed-Solomon generator polynomial of a degree, highest term omitted.
 *
 * @category Math
 * @since 1.0.0
 */
function Generator(Degree: number): Array<number>
{
    const result: Array<number> = new Array<number>(Degree).fill(0);
    result[Degree - 1] = 1;
    let root: number = 1;
    for (let index: number = 0; index < Degree; index++)
    {
        for (let term: number = 0; term < Degree; term++)
        {
            result[term] = Multiply(result[term]!, root) ^ (result[term + 1] ?? 0);
        }

        root = Multiply(root, 0x02);
    }

    return result;
}

/**
 * The Reed-Solomon remainder of a data block.
 *
 * @category Math
 * @since 1.0.0
 */
function Remainder(Data: ReadonlyArray<number>, Divisor: ReadonlyArray<number>): Array<number>
{
    const result: Array<number> = new Array<number>(Divisor.length).fill(0);
    for (const byte of Data)
    {
        const factor: number = byte ^ result.shift()!;
        result.push(0);
        Divisor.forEach((Coefficient: number, Index: number): void =>
        {
            result[Index] = result[Index]! ^ Multiply(Coefficient, factor);
        });
    }

    return result;
}

/**
 * Splits data into blocks, appends error correction and interleaves the codewords.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Interleave(Data: ReadonlyArray<number>, Version: number): Array<number>
{
    const blocks: number = EccBlocks[Version]!;
    const ecc: number = EccPerBlock[Version]!;
    const raw: number = Math.floor(RawModules(Version) / 8);
    const shortBlocks: number = blocks - raw % blocks;
    const shortLength: number = Math.floor(raw / blocks);
    const divisor: Array<number> = Generator(ecc);
    const data: Array<Array<number>> = [];
    const corrections: Array<Array<number>> = [];
    for (let block: number = 0, offset: number = 0; block < blocks; block++)
    {
        const length: number = shortLength - ecc + (block < shortBlocks ? 0 : 1);
        const slice: Array<number> = Data.slice(offset, offset + length);
        offset += length;
        data.push(slice);
        corrections.push(Remainder(slice, divisor));
    }

    const result: Array<number> = [];
    for (let index: number = 0; index <= shortLength - ecc; index++)
    {
        for (const block of data)
        {
            if (index < block.length)
            {
                result.push(block[index]!);
            }
        }
    }

    for (let index: number = 0; index < ecc; index++)
    {
        for (const block of corrections)
        {
            result.push(block[index]!);
        }
    }

    return result;
}

/**
 * Encodes UTF-8 text in byte mode for a version, padded to its data capacity.
 *
 * @category Encoding
 * @since 1.0.0
 */
function EncodeData(Bytes: ReadonlyArray<number>, Version: number): Array<number>
{
    const capacity: number = DataCodewords(Version) * 8;
    const bits: Array<number> = [];
    const append = (Value: number, Length: number): void =>
    {
        for (let bit: number = Length - 1; bit >= 0; bit--)
        {
            bits.push(Value >>> bit & 1);
        }
    };

    append(0b0100, 4);
    append(Bytes.length, Version <= 9 ? 8 : 16);
    for (const byte of Bytes)
    {
        append(byte, 8);
    }

    append(0, Math.min(4, capacity - bits.length));
    append(0, (8 - bits.length % 8) % 8);
    for (let pad: number = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11)
    {
        append(pad, 8);
    }

    const result: Array<number> = [];
    for (let index: number = 0; index < bits.length; index += 8)
    {
        let byte: number = 0;
        for (let bit: number = 0; bit < 8; bit++)
        {
            byte = byte << 1 | bits[index + bit]!;
        }

        result.push(byte);
    }

    return result;
}

/**
 * UTF-8 bytes of a string.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Utf8(Text: string): Array<number>
{
    const result: Array<number> = [];
    for (const character of Text)
    {
        const point: number = character.codePointAt(0)!;
        if (point < 0x80)
        {
            result.push(point);
        }
        else if (point < 0x8_00)
        {
            result.push(0xc0 | point >>> 6, 0x80 | point & 0x3f);
        }
        else if (point < 0x1_00_00)
        {
            result.push(0xe0 | point >>> 12, 0x80 | point >>> 6 & 0x3f, 0x80 | point & 0x3f);
        }
        else
        {
            result.push(0xf0 | point >>> 18, 0x80 | point >>> 12 & 0x3f, 0x80 | point >>> 6 & 0x3f,
                0x80 | point & 0x3f);
        }
    }

    return result;
}

/**
 * True when the data mask pattern inverts the module at a position.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Masked(Mask: number, X: number, Y: number): boolean
{
    switch (Mask)
    {
        case 0: return (X + Y) % 2 === 0;
        case 1: return Y % 2 === 0;
        case 2: return X % 3 === 0;
        case 3: return (X + Y) % 3 === 0;
        case 4: return (Math.floor(X / 3) + Math.floor(Y / 2)) % 2 === 0;
        case 5: return X * Y % 2 + X * Y % 3 === 0;
        case 6: return (X * Y % 2 + X * Y % 3) % 2 === 0;
        default: return ((X + Y) % 2 + X * Y % 3) % 2 === 0;
    }
}

/**
 * A symbol under construction: module values and which modules are function patterns.
 *
 * @category Model
 * @since 1.0.0
 */
class Symbol
{
    public readonly Dark: Array<Array<boolean>>;

    public readonly Function: Array<Array<boolean>>;

    /**
     * Allocates a blank symbol of a version and draws its function patterns.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(public readonly Version: number, public readonly Size: number = Version * 4 + 17)
    {
        this.Dark = Array.from({ length: Size }, (): Array<boolean> => new Array<boolean>(Size).fill(false));
        this.Function = Array.from({ length: Size },
            (): Array<boolean> => new Array<boolean>(Size).fill(false));
        this.DrawFunctionPatterns();
    }

    /**
     * Sets a function module.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public Set(X: number, Y: number, Dark: boolean): void
    {
        this.Dark[Y]![X] = Dark;
        this.Function[Y]![X] = true;
    }

    /**
     * Draws the format bits for a mask.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public DrawFormat(Mask: number): void
    {
        const data: number = LevelBits << 3 | Mask;
        let remainder: number = data;
        for (let index: number = 0; index < 10; index++)
        {
            remainder = remainder << 1 ^ (remainder >>> 9) * 0x5_37;
        }

        const bits: number = (data << 10 | remainder) ^ 0x54_12;
        const bit = (Index: number): boolean => (bits >>> Index & 1) !== 0;
        for (let index: number = 0; index <= 5; index++)
        {
            this.Set(8, index, bit(index));
        }

        this.Set(8, 7, bit(6));
        this.Set(8, 8, bit(7));
        this.Set(7, 8, bit(8));
        for (let index: number = 9; index < 15; index++)
        {
            this.Set(14 - index, 8, bit(index));
        }

        for (let index: number = 0; index < 8; index++)
        {
            this.Set(this.Size - 1 - index, 8, bit(index));
        }

        for (let index: number = 8; index < 15; index++)
        {
            this.Set(8, this.Size - 15 + index, bit(index));
        }

        this.Set(8, this.Size - 8, true);
    }

    /**
     * Places interleaved codewords in the zigzag order, skipping function modules.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public DrawCodewords(Codewords: ReadonlyArray<number>): void
    {
        let index: number = 0;
        for (let right: number = this.Size - 1; right >= 1; right -= 2)
        {
            if (right === 6)
            {
                right = 5;
            }

            for (let vertical: number = 0; vertical < this.Size; vertical++)
            {
                for (let column: number = 0; column < 2; column++)
                {
                    const x: number = right - column;
                    const upward: boolean = (right + 1 & 2) === 0;
                    const y: number = upward ? this.Size - 1 - vertical : vertical;
                    if (!this.Function[y]![x] && index < Codewords.length * 8)
                    {
                        this.Dark[y]![x] = (Codewords[index >>> 3]! >>> 7 - (index & 7) & 1) !== 0;
                        index++;
                    }
                }
            }
        }
    }

    /**
     * Inverts the data modules that a mask selects; applying it twice undoes it.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public ApplyMask(Mask: number): void
    {
        for (let y: number = 0; y < this.Size; y++)
        {
            for (let x: number = 0; x < this.Size; x++)
            {
                if (!this.Function[y]![x] && Masked(Mask, x, y))
                {
                    this.Dark[y]![x] = !this.Dark[y]![x];
                }
            }
        }
    }

    /**
     * Scores the symbol with the standard penalty rules; lower is better.
     *
     * @category Getter
     * @since 1.0.0
     */
    public Penalty(): number
    {
        let result: number = 0;
        const size: number = this.Size;
        const line = (Get: (Index: number) => boolean): void =>
        {
            let run: number = 1;
            for (let index: number = 1; index <= size; index++)
            {
                if (index < size && Get(index) === Get(index - 1))
                {
                    run++;
                    continue;
                }

                if (run >= 5)
                {
                    result += run - 2;
                }

                run = 1;
            }

            for (let index: number = 0; index + 7 <= size; index++)
            {
                const pattern: string = Array.from({ length: 7 }, (_: unknown, Offset: number): string =>
                    Get(index + Offset) ? "1" : "0").join("");
                if (pattern === "1011101")
                {
                    const before: boolean = index >= 4 &&
                        [ 1, 2, 3, 4 ].every((Back: number): boolean => !Get(index - Back));
                    const after: boolean = index + 11 <= size &&
                        [ 7, 8, 9, 10 ].every((Ahead: number): boolean => !Get(index + Ahead));
                    if (before || after)
                    {
                        result += 40;
                    }
                }
            }
        };

        for (let index: number = 0; index < size; index++)
        {
            line((Column: number): boolean => this.Dark[index]![Column]!);
            line((Row: number): boolean => this.Dark[Row]![index]!);
        }

        let dark: number = 0;
        for (let y: number = 0; y < size; y++)
        {
            for (let x: number = 0; x < size; x++)
            {
                const value: boolean = this.Dark[y]![x]!;
                dark += value ? 1 : 0;
                if (x + 1 < size && y + 1 < size && value === this.Dark[y]![x + 1] &&
                    value === this.Dark[y + 1]![x] && value === this.Dark[y + 1]![x + 1])
                {
                    result += 3;
                }
            }
        }

        const total: number = size * size;
        result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
        return result;
    }

    /**
     * Draws finder, separator, timing, alignment and version patterns and reserves the format area.
     *
     * @category Mutation
     * @since 1.0.0
     */
    private DrawFunctionPatterns(): void
    {
        const size: number = this.Size;
        for (let index: number = 0; index < size; index++)
        {
            this.Set(6, index, index % 2 === 0);
            this.Set(index, 6, index % 2 === 0);
        }

        for (const [ cx, cy ] of [ [ 3, 3 ], [ size - 4, 3 ], [ 3, size - 4 ] ] as const)
        {
            for (let dy: number = -4; dy <= 4; dy++)
            {
                for (let dx: number = -4; dx <= 4; dx++)
                {
                    const x: number = cx + dx;
                    const y: number = cy + dy;
                    if (x >= 0 && x < size && y >= 0 && y < size)
                    {
                        const distance: number = Math.max(Math.abs(dx), Math.abs(dy));
                        this.Set(x, y, distance !== 2 && distance !== 4);
                    }
                }
            }
        }

        const positions: Array<number> = AlignmentPositions(this.Version);
        for (let i: number = 0; i < positions.length; i++)
        {
            for (let j: number = 0; j < positions.length; j++)
            {
                const corner: boolean = i === 0 && j === 0 || i === 0 && j === positions.length - 1 ||
                    i === positions.length - 1 && j === 0;
                if (corner)
                {
                    continue;
                }

                for (let dy: number = -2; dy <= 2; dy++)
                {
                    for (let dx: number = -2; dx <= 2; dx++)
                    {
                        this.Set(positions[i]! + dx, positions[j]! + dy,
                            Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
                    }
                }
            }
        }

        this.DrawFormat(0);
        if (this.Version >= 7)
        {
            let remainder: number = this.Version;
            for (let index: number = 0; index < 12; index++)
            {
                remainder = remainder << 1 ^ (remainder >>> 11) * 0x1f_25;
            }

            const bits: number = this.Version << 12 | remainder;
            for (let index: number = 0; index < 18; index++)
            {
                const dark: boolean = (bits >>> index & 1) !== 0;
                const a: number = size - 11 + index % 3;
                const b: number = Math.floor(index / 3);
                this.Set(a, b, dark);
                this.Set(b, a, dark);
            }
        }
    }
}

/**
 * Encodes text as the smallest QR symbol at level M, choosing the mask with the lowest penalty.
 *
 * @throws { RangeError } If the text does not fit version 10.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function EncodeQr(Text: string): QrMatrix
{
    const bytes: Array<number> = Utf8(Text);
    let version: number = 1;
    const needed = (Version: number): number => 4 + (Version <= 9 ? 8 : 16) + bytes.length * 8;
    while (version <= MaxVersion && needed(version) > DataCodewords(version) * 8)
    {
        version++;
    }

    if (version > MaxVersion)
    {
        throw new RangeError("QR text is too long.");
    }

    const codewords: Array<number> = Interleave(EncodeData(bytes, version), version);
    const symbol: Symbol = new Symbol(version);
    symbol.DrawCodewords(codewords);
    let best: number = 0;
    let lowest: number = Number.POSITIVE_INFINITY;
    for (let mask: number = 0; mask < 8; mask++)
    {
        symbol.ApplyMask(mask);
        symbol.DrawFormat(mask);
        const penalty: number = symbol.Penalty();
        if (penalty < lowest)
        {
            lowest = penalty;
            best = mask;
        }

        symbol.ApplyMask(mask);
    }

    symbol.ApplyMask(best);
    symbol.DrawFormat(best);
    return Object.freeze({
        Modules: Object.freeze(symbol.Dark.map((Row: Array<boolean>): ReadonlyArray<boolean> =>
            Object.freeze([ ...Row ]))),
        Size: symbol.Size,
        Version: version
    });
}

let crcTable: Uint32Array | undefined;

/**
 * The CRC-32 of PNG chunk bytes.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Crc32(Bytes: Uint8Array): number
{
    if (crcTable === undefined)
    {
        crcTable = new Uint32Array(256);
        for (let index: number = 0; index < 256; index++)
        {
            let value: number = index;
            for (let bit: number = 0; bit < 8; bit++)
            {
                value = (value & 1) !== 0 ? 0xed_b8_83_20 ^ value >>> 1 : value >>> 1;
            }

            crcTable[index] = value >>> 0;
        }
    }

    let crc: number = 0xff_ff_ff_ff;
    for (const byte of Bytes)
    {
        crc = crcTable[(crc ^ byte) & 0xff]! ^ crc >>> 8;
    }

    return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/**
 * Writes a big-endian 32-bit integer.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Uint32(Value: number): Array<number>
{
    return [ Value >>> 24 & 0xff, Value >>> 16 & 0xff, Value >>> 8 & 0xff, Value & 0xff ];
}

/**
 * Encodes one PNG chunk.
 *
 * @category Encoding
 * @since 1.0.0
 */
function Chunk(Type: string, Data: ReadonlyArray<number>): Array<number>
{
    const type: Array<number> = Array.from(Type, (Character: string): number => Character.charCodeAt(0));
    const body: Uint8Array = Uint8Array.from([ ...type, ...Data ]);
    return [ ...Uint32(Data.length), ...body, ...Uint32(Crc32(body)) ];
}

/**
 * Wraps bytes in a zlib stream of stored (uncompressed) deflate blocks.
 *
 * @category Encoding
 * @since 1.0.0
 */
function StoredZlib(Bytes: Uint8Array): Array<number>
{
    const result: Array<number> = [ 0x78, 0x01 ];
    for (let offset: number = 0; offset < Bytes.length || offset === 0; offset += 65_535)
    {
        const length: number = Math.min(65_535, Bytes.length - offset);
        const last: boolean = offset + length >= Bytes.length;
        result.push(last ? 1 : 0, length & 0xff, length >>> 8, ~length & 0xff, ~length >>> 8 & 0xff);
        for (let index: number = 0; index < length; index++)
        {
            result.push(Bytes[offset + index]!);
        }

        if (last)
        {
            break;
        }
    }

    let a: number = 1;
    let b: number = 0;
    for (const byte of Bytes)
    {
        a = (a + byte) % 65_521;
        b = (b + a) % 65_521;
    }

    result.push(...Uint32((b << 16 | a) >>> 0));
    return result;
}

/**
 * Renders a QR symbol as an 8-bit grayscale PNG with a light quiet zone of `QuietZone` modules and
 * `Scale` pixels per module: black modules on white, the highest contrast a scanner can get.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function QrPng(Matrix: QrMatrix, QuietZone: number = 4, Scale: number = 1): Uint8Array
{
    const side: number = (Matrix.Size + QuietZone * 2) * Scale;
    const rows: Uint8Array = new Uint8Array((side + 1) * side);
    for (let y: number = 0; y < side; y++)
    {
        rows[y * (side + 1)] = 0;
        for (let x: number = 0; x < side; x++)
        {
            const mx: number = Math.floor(x / Scale) - QuietZone;
            const my: number = Math.floor(y / Scale) - QuietZone;
            const dark: boolean = Matrix.Modules[my]?.[mx] === true;
            rows[y * (side + 1) + 1 + x] = dark ? 0 : 255;
        }
    }

    const header: Array<number> = [ ...Uint32(side), ...Uint32(side), 8, 0, 0, 0, 0 ];
    return Uint8Array.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        ...Chunk("IHDR", header),
        ...Chunk("IDAT", StoredZlib(rows)),
        ...Chunk("IEND", [])
    ]);
}
