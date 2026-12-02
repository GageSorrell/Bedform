/**
 * Canonical network addresses for quota and guess keys. Only the gateway-observed `cf-connecting-ip`
 * header identifies a client (q56.2); anything missing, multi-valued or malformed fails closed.
 *
 * @module @bedform/phone-input-relay/Address
 *
 * @file      Address.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The only header the relay trusts for client addresses. The Supabase gateway sets it and rejects
 * requests that try to inject it; `Forwarded`, `X-Forwarded-For` and `X-Real-IP` are ignored.
 *
 * @category Constant
 * @since 1.0.0
 */
export const AddressHeader = "cf-connecting-ip" as const;

/**
 * A canonical client address and the key used for limits. IPv4 keys are the dotted address; IPv6 keys
 * are the canonical /64 prefix, because one subscriber usually holds a whole /64.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Address
{
    readonly family: 4 | 6;
    readonly address: string;
    readonly key: string;
}

/**
 * Parses the gateway's address header. Returns `undefined` for anything that is not exactly one IPv4
 * or IPv6 address; IPv4-mapped IPv6 addresses become IPv4.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function CanonicalAddress(Header: string | null | undefined): Address | undefined
{
    if (Header === null || Header === undefined)
    {
        return undefined;
    }

    const text: string = Header.trim();
    if (text.length === 0 || text.length > 64 || /[\s,]/u.test(text))
    {
        return undefined;
    }

    const v4: string | undefined = ParseIpv4(text);
    if (v4 !== undefined)
    {
        return { family: 4, address: v4, key: v4 };
    }

    const groups: number[] | undefined = ParseIpv6(text);
    if (groups === undefined)
    {
        return undefined;
    }

    if (groups.slice(0, 5).every((Group) => Group === 0) && groups[5] === 0xffff)
    {
        const high: number = groups[6] ?? 0;
        const low: number = groups[7] ?? 0;
        const mapped: string = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
        return { family: 4, address: mapped, key: mapped };
    }

    return {
        family: 6,
        address: FormatIpv6(groups),
        key: `${FormatIpv6([ ...groups.slice(0, 4), 0, 0, 0, 0 ])}/64`
    };
}

function ParseIpv4(Text: string): string | undefined
{
    const parts: string[] = Text.split(".");
    if (parts.length !== 4)
    {
        return undefined;
    }

    for (const part of parts)
    {
        if (!/^(?:0|[1-9][0-9]{0,2})$/u.test(part) || Number(part) > 255)
        {
            return undefined;
        }
    }

    return parts.join(".");
}

function ParseIpv6(Text: string): number[] | undefined
{
    if (Text.includes("%") || !/^[0-9A-Fa-f:.]+$/u.test(Text))
    {
        return undefined;
    }

    const halves: string[] = Text.split("::");
    if (halves.length > 2)
    {
        return undefined;
    }

    const head: number[] | undefined = ParseGroups(halves[0] ?? "", halves.length === 1);
    const tail: number[] | undefined = halves.length === 2 ? ParseGroups(halves[1] ?? "", true) : [];
    if (head === undefined || tail === undefined)
    {
        return undefined;
    }

    if (halves.length === 1)
    {
        return head.length === 8 ? head : undefined;
    }

    const missing: number = 8 - head.length - tail.length;
    if (missing < 1)
    {
        return undefined;
    }

    return [ ...head, ...new Array<number>(missing).fill(0), ...tail ];
}

function ParseGroups(Text: string, AllowIpv4Tail: boolean): number[] | undefined
{
    if (Text.length === 0)
    {
        return [];
    }

    const parts: string[] = Text.split(":");
    const groups: number[] = [];
    for (let Index = 0; Index < parts.length; Index++)
    {
        const part: string = parts[Index] ?? "";
        if (Index === parts.length - 1 && AllowIpv4Tail && part.includes("."))
        {
            const v4: string | undefined = ParseIpv4(part);
            if (v4 === undefined)
            {
                return undefined;
            }

            const octets: number[] = v4.split(".").map(Number);
            groups.push(((octets[0] ?? 0) << 8) | (octets[1] ?? 0), ((octets[2] ?? 0) << 8) | (octets[3] ?? 0));
            continue;
        }

        if (!/^[0-9A-Fa-f]{1,4}$/u.test(part))
        {
            return undefined;
        }

        groups.push(Number.parseInt(part, 16));
    }

    return groups;
}

/** RFC 5952 text form: lowercase, no leading zeros, the longest run of two or more zero groups as `::`. */
function FormatIpv6(Groups: readonly number[]): string
{
    let bestStart: number = -1;
    let bestLength: number = 0;
    for (let Index = 0; Index < 8;)
    {
        if (Groups[Index] !== 0)
        {
            Index++;
            continue;
        }

        let end: number = Index;
        while (end < 8 && Groups[end] === 0)
        {
            end++;
        }

        if (end - Index > bestLength && end - Index >= 2)
        {
            bestStart = Index;
            bestLength = end - Index;
        }

        Index = end;
    }

    const text: string[] = Groups.map((Group) => Group.toString(16));
    if (bestStart < 0)
    {
        return text.join(":");
    }

    return `${text.slice(0, bestStart).join(":")}::${text.slice(bestStart + bestLength).join(":")}`;
}
