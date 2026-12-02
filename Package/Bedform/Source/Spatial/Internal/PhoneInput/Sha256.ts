/**
 * Incremental SHA-256 for Bedrock scripts, which have no Web Crypto. Phone image chunks are hashed as
 * they arrive, so verifying a 2 MiB upload never costs one long tick.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Sha256
 *
 * @file      Sha256.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

const RoundConstants: Uint32Array = Uint32Array.from([
    0x42_8a_2f_98, 0x71_37_44_91, 0xb5_c0_fb_cf, 0xe9_b5_db_a5, 0x39_56_c2_5b, 0x59_f1_11_f1,
    0x92_3f_82_a4, 0xab_1c_5e_d5, 0xd8_07_aa_98, 0x12_83_5b_01, 0x24_31_85_be, 0x55_0c_7d_c3,
    0x72_be_5d_74, 0x80_de_b1_fe, 0x9b_dc_06_a7, 0xc1_9b_f1_74, 0xe4_9b_69_c1, 0xef_be_47_86,
    0x0f_c1_9d_c6, 0x24_0c_a1_cc, 0x2d_e9_2c_6f, 0x4a_74_84_aa, 0x5c_b0_a9_dc, 0x76_f9_88_da,
    0x98_3e_51_52, 0xa8_31_c6_6d, 0xb0_03_27_c8, 0xbf_59_7f_c7, 0xc6_e0_0b_f3, 0xd5_a7_91_47,
    0x06_ca_63_51, 0x14_29_29_67, 0x27_b7_0a_85, 0x2e_1b_21_38, 0x4d_2c_6d_fc, 0x53_38_0d_13,
    0x65_0a_73_54, 0x76_6a_0a_bb, 0x81_c2_c9_2e, 0x92_72_2c_85, 0xa2_bf_e8_a1, 0xa8_1a_66_4b,
    0xc2_4b_8b_70, 0xc7_6c_51_a3, 0xd1_92_e8_19, 0xd6_99_06_24, 0xf4_0e_35_85, 0x10_6a_a0_70,
    0x19_a4_c1_16, 0x1e_37_6c_08, 0x27_48_77_4c, 0x34_b0_bc_b5, 0x39_1c_0c_b3, 0x4e_d8_aa_4a,
    0x5b_9c_ca_4f, 0x68_2e_6f_f3, 0x74_8f_82_ee, 0x78_a5_63_6f, 0x84_c8_78_14, 0x8c_c7_02_08,
    0x90_be_ff_fa, 0xa4_50_6c_eb, 0xbe_f9_a3_f7, 0xc6_71_78_f2
]);

/**
 * An incremental SHA-256 digest. Update may be called any number of times before HexDigest, which
 * finishes the digest; later updates throw.
 *
 * @category Model
 * @since 1.0.0
 */
export class Sha256
{
    private readonly State: Uint32Array = Uint32Array.from([
        0x6a_09_e6_67, 0xbb_67_ae_85, 0x3c_6e_f3_72, 0xa5_4f_f5_3a, 0x51_0e_52_7f, 0x9b_05_68_8c,
        0x1f_83_d9_ab, 0x5b_e0_cd_19
    ]);

    private readonly Block: Uint8Array = new Uint8Array(64);

    private readonly Words: Uint32Array = new Uint32Array(64);

    private Buffered: number = 0;

    private Length: number = 0;

    private Finished: boolean = false;

    /**
     * Adds bytes to the digest.
     *
     * @throws { Error } If the digest has already been finished.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public Update(Bytes: Uint8Array): this
    {
        if (this.Finished)
        {
            throw new Error("SHA-256 digest is already finished.");
        }

        this.Length += Bytes.length;
        let offset: number = 0;
        while (offset < Bytes.length)
        {
            const take: number = Math.min(64 - this.Buffered, Bytes.length - offset);
            this.Block.set(Bytes.subarray(offset, offset + take), this.Buffered);
            this.Buffered += take;
            offset += take;
            if (this.Buffered === 64)
            {
                this.Compress();
                this.Buffered = 0;
            }
        }

        return this;
    }

    /**
     * Finishes the digest and returns it as 64 lowercase hexadecimal digits.
     *
     * @category Getter
     * @since 1.0.0
     */
    public HexDigest(): string
    {
        if (!this.Finished)
        {
            const bits: number = this.Length * 8;
            this.Block[this.Buffered++] = 0x80;
            if (this.Buffered > 56)
            {
                this.Block.fill(0, this.Buffered);
                this.Compress();
                this.Buffered = 0;
            }

            this.Block.fill(0, this.Buffered, 56);
            const high: number = Math.floor(bits / 0x1_00_00_00_00);
            const low: number = bits >>> 0;
            for (let index: number = 0; index < 4; index++)
            {
                this.Block[56 + index] = high >>> (24 - index * 8) & 0xff;
                this.Block[60 + index] = low >>> (24 - index * 8) & 0xff;
            }

            this.Compress();
            this.Finished = true;
        }

        let hex: string = "";
        for (const word of this.State)
        {
            hex += word.toString(16).padStart(8, "0");
        }

        return hex;
    }

    /**
     * Compresses the buffered 64-byte block into the state.
     *
     * @category Mutation
     * @since 1.0.0
     */
    private Compress(): void
    {
        const words: Uint32Array = this.Words;
        const block: Uint8Array = this.Block;
        for (let index: number = 0; index < 16; index++)
        {
            words[index] = (block[index * 4]! << 24 | block[index * 4 + 1]! << 16 |
                block[index * 4 + 2]! << 8 | block[index * 4 + 3]!) >>> 0;
        }

        for (let index: number = 16; index < 64; index++)
        {
            const w15: number = words[index - 15]!;
            const w2: number = words[index - 2]!;
            const s0: number = (w15 >>> 7 | w15 << 25) ^ (w15 >>> 18 | w15 << 14) ^ w15 >>> 3;
            const s1: number = (w2 >>> 17 | w2 << 15) ^ (w2 >>> 19 | w2 << 13) ^ w2 >>> 10;
            words[index] = words[index - 16]! + s0 + words[index - 7]! + s1 >>> 0;
        }

        const state: Uint32Array = this.State;
        let a: number = state[0]!;
        let b: number = state[1]!;
        let c: number = state[2]!;
        let d: number = state[3]!;
        let e: number = state[4]!;
        let f: number = state[5]!;
        let g: number = state[6]!;
        let h: number = state[7]!;
        for (let index: number = 0; index < 64; index++)
        {
            const s1: number = (e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7);
            const choice: number = e & f ^ ~e & g;
            const t1: number = h + s1 + choice + RoundConstants[index]! + words[index]! >>> 0;
            const s0: number = (a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10);
            const majority: number = a & b ^ a & c ^ b & c;
            const t2: number = s0 + majority >>> 0;
            h = g;
            g = f;
            f = e;
            e = d + t1 >>> 0;
            d = c;
            c = b;
            b = a;
            a = t1 + t2 >>> 0;
        }

        state[0] = state[0]! + a >>> 0;
        state[1] = state[1]! + b >>> 0;
        state[2] = state[2]! + c >>> 0;
        state[3] = state[3]! + d >>> 0;
        state[4] = state[4]! + e >>> 0;
        state[5] = state[5]! + f >>> 0;
        state[6] = state[6]! + g >>> 0;
        state[7] = state[7]! + h >>> 0;
    }
}
