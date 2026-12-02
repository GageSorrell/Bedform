/**
 * Keyed digests and opaque credentials. Codes and player IDs are stored only as HMAC-SHA-256 digests
 * under the relay secret; resume credentials are 256-bit random tokens stored as SHA-256 digests.
 *
 * @module @bedform/phone-input-relay/Crypto
 *
 * @file      Crypto.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Fills a byte array with random bytes.
 *
 * @category Model
 * @since 1.0.0
 */
export type RandomSource = (Bytes: Uint8Array) => void;

/**
 * The platform's cryptographically secure random source.
 *
 * @category Constant
 * @since 1.0.0
 */
export const SecureRandom: RandomSource = (Bytes: Uint8Array): void =>
{
    crypto.getRandomValues(Bytes);
};

/**
 * Computes keyed and unkeyed digests as lowercase hexadecimal.
 *
 * @category Model
 * @since 1.0.0
 */
export class Digester
{
    private readonly key: Promise<CryptoKey>;

    /**
     * Imports the relay secret, which must be at least 32 bytes.
     *
     * @throws { Error } When the secret is shorter than 32 bytes.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Secret: Uint8Array)
    {
        if (Secret.byteLength < 32)
        {
            throw new Error("The phone input relay secret must be at least 32 bytes.");
        }

        this.key = crypto.subtle.importKey("raw", new Uint8Array(Secret), { name: "HMAC", hash: "SHA-256" }, false, [ "sign" ]);
    }

    /**
     * HMAC-SHA-256 of the labelled parts, joined unambiguously.
     *
     * @category Hashing
     * @since 1.0.0
     */
    public async Keyed(Label: string, ...Parts: string[]): Promise<string>
    {
        const message: Uint8Array<ArrayBuffer> = new TextEncoder().encode(JSON.stringify([ Label, ...Parts ]));
        const signature: ArrayBuffer = await crypto.subtle.sign("HMAC", await this.key, message);
        return Hex(new Uint8Array(signature));
    }

    /**
     * SHA-256 of a credential.
     *
     * @category Hashing
     * @since 1.0.0
     */
    public async Plain(Value: string): Promise<string>
    {
        const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(Value));
        return Hex(new Uint8Array(digest));
    }
}

/**
 * A fresh opaque credential: 32 random bytes as unpadded base64url (43 characters).
 *
 * @category Constructor
 * @since 1.0.0
 */
export function NewToken(Random: RandomSource): string
{
    const bytes: Uint8Array = new Uint8Array(32);
    Random(bytes);
    let binary: string = "";
    for (const byte of bytes)
    {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

/**
 * A random version 4 UUID drawn from `Random`.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function NewUuid(Random: RandomSource): string
{
    const bytes: Uint8Array = new Uint8Array(16);
    Random(bytes);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex: string = Hex(bytes);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function Hex(Bytes: Uint8Array): string
{
    return Array.from(Bytes, (Byte) => Byte.toString(16).padStart(2, "0")).join("");
}
