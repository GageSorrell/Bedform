/**
 * The relay's HTTP surface: WebSocket upgrades for BDS and phones, and the lookup, decline and
 * page-closed endpoints. It enforces the browser origin allowlist, requires the gateway-observed
 * address, bounds request bodies and fails closed on anything unexpected.
 *
 * @module @bedform/phone-input-relay/Http
 *
 * @file      Http.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { type Address, AddressHeader, CanonicalAddress } from "./Address.ts";
import { Endpoint, ErrorCode, Limit } from "./Protocol.ts";
import type { HttpResult, Relay, RelaySocket, SocketHandle } from "./Relay.ts";

/**
 * The browser origins allowed in production.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ProductionOrigins: readonly string[] = Object.freeze([ "https://bedform.dev", "https://www.bedform.dev" ]);

/**
 * Upgrades a request to a WebSocket, as `Deno.upgradeWebSocket` does.
 *
 * @category Model
 * @since 1.0.0
 */
export type Upgrade = (Request: Request) => { socket: WebSocket; response: Response };

/**
 * Transport configuration.
 *
 * @category Model
 * @since 1.0.0
 */
export interface HttpOptions
{
    /** Exact origins (scheme, host and port) allowed for the phone endpoints. */
    readonly AllowedOrigins: ReadonlySet<string>;
    readonly Upgrade: Upgrade;
}

/**
 * Parses a comma-separated origin list, keeping only well-formed `https` origins (and `http` for
 * localhost, for development).
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParseOrigins(List: string | undefined): ReadonlySet<string>
{
    const origins: string[] = List === undefined || List.trim().length === 0 ? [ ...ProductionOrigins ] : List.split(",");
    const result: Set<string> = new Set();
    for (const entry of origins)
    {
        try
        {
            const url: URL = new URL(entry.trim());
            const local: boolean = url.hostname === "localhost" || url.hostname === "127.0.0.1";
            if ((url.protocol === "https:" || (local && url.protocol === "http:")) && url.origin === entry.trim().replace(/\/$/u, ""))
            {
                result.add(url.origin);
            }
        }
        catch
        {
            // Ignore malformed entries: an unusable allowlist only ever refuses more.
        }
    }

    return result;
}

/**
 * Builds the request handler for `Deno.serve`.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function CreateHandler(Relay: Relay, Options: HttpOptions): (Request: Request) => Promise<Response>
{
    return async (Request: Request): Promise<Response> =>
    {
        const endpoint: string = new URL(Request.url).pathname.split("/").filter((Part) => Part.length > 0).pop() ?? "";
        const origin: string | null = Request.headers.get("origin");
        const allowed: boolean = origin !== null && Options.AllowedOrigins.has(origin);
        const cors: Record<string, string> = allowed && origin !== null
            ? { "access-control-allow-origin": origin, "vary": "Origin" }
            : { "vary": "Origin" };
        const ip: Address | undefined = CanonicalAddress(Request.headers.get(AddressHeader));

        if (endpoint === Endpoint.Bds)
        {
            // BDS (server-net) sends no Origin; a browser always does, so it cannot pose as BDS.
            if (origin !== null || ip === undefined)
            {
                return Json({ status: 403, body: { error: ErrorCode.Forbidden } }, {});
            }

            return Upgrade(Request, Options.Upgrade, (Socket) => Relay.AttachBds(Socket, ip));
        }

        if (endpoint === Endpoint.Phone)
        {
            if (!allowed || ip === undefined)
            {
                return Json({ status: 403, body: { error: ErrorCode.Forbidden } }, {});
            }

            return Upgrade(Request, Options.Upgrade, (Socket) => Relay.AttachPhone(Socket, ip));
        }

        if (endpoint !== Endpoint.Lookup && endpoint !== Endpoint.Decline && endpoint !== Endpoint.PageClosed)
        {
            return Json({ status: 404, body: { error: ErrorCode.NotFound } }, {});
        }

        if (Request.method === "OPTIONS")
        {
            return allowed
                ? new Response(null, {
                    status: 204,
                    headers: {
                        ...cors,
                        "access-control-allow-methods": "POST",
                        "access-control-allow-headers": "content-type",
                        "access-control-max-age": "600"
                    }
                })
                : Json({ status: 403, body: { error: ErrorCode.Forbidden } }, {});
        }

        if (Request.method !== "POST")
        {
            return Json({ status: 405, body: { error: ErrorCode.Malformed } }, cors);
        }

        if (!allowed || ip === undefined)
        {
            return Json({ status: 403, body: { error: ErrorCode.Forbidden } }, cors);
        }

        const body: Record<string, unknown> | undefined = await ReadBody(Request);
        if (body === undefined)
        {
            return Json({ status: 400, body: { error: ErrorCode.Malformed } }, cors);
        }

        const keys: string[] = Object.keys(body);
        if (endpoint === Endpoint.Lookup)
        {
            return keys.length === 1 && typeof body.code === "string"
                ? Json(await Relay.Lookup(body.code, ip), cors)
                : Json({ status: 400, body: { error: ErrorCode.Malformed } }, cors);
        }

        if (endpoint === Endpoint.Decline)
        {
            return keys.length === 2 && typeof body.code === "string" && typeof body.reason === "string"
                ? Json(await Relay.Decline(body.code, body.reason, ip), cors)
                : Json({ status: 400, body: { error: ErrorCode.Malformed } }, cors);
        }

        return keys.length === 1 && typeof body.token === "string"
            ? Json(await Relay.PageClosed(body.token, ip), cors)
            : Json({ status: 400, body: { error: ErrorCode.Malformed } }, cors);
    };
}

function Json(Result: HttpResult, Headers: Record<string, string>): Response
{
    return new Response(JSON.stringify(Result.body), {
        status: Result.status,
        headers: { ...Headers, "content-type": "application/json", "cache-control": "no-store" }
    });
}

/** Reads a JSON object body of at most {@link Limit.HttpBodyMaxBytes}, sent as JSON or text/plain. */
async function ReadBody(Request: Request): Promise<Record<string, unknown> | undefined>
{
    const type: string = (Request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (type !== "application/json" && type !== "text/plain")
    {
        return undefined;
    }

    const length: number = Number(Request.headers.get("content-length") ?? "0");
    if (length > Limit.HttpBodyMaxBytes || Request.body === null)
    {
        return undefined;
    }

    const reader: ReadableStreamDefaultReader<Uint8Array> = Request.body.getReader();
    const parts: Uint8Array[] = [];
    let total: number = 0;
    while (true)
    {
        const { done, value } = await reader.read();
        if (done)
        {
            break;
        }

        total += value.byteLength;
        if (total > Limit.HttpBodyMaxBytes)
        {
            await reader.cancel();
            return undefined;
        }

        parts.push(value);
    }

    const bytes: Uint8Array = new Uint8Array(total);
    let offset: number = 0;
    for (const part of parts)
    {
        bytes.set(part, offset);
        offset += part.byteLength;
    }

    try
    {
        const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
    }
    catch
    {
        return undefined;
    }
}

function Upgrade(Request: Request, Upgrader: Upgrade, Attach: (Socket: RelaySocket) => SocketHandle): Response
{
    if ((Request.headers.get("upgrade") ?? "").toLowerCase() !== "websocket")
    {
        return Json({ status: 426, body: { error: ErrorCode.Malformed } }, {});
    }

    const { socket, response } = Upgrader(Request);
    const pending: string[] = [];
    let closeRequest: [ number, string ] | undefined;
    const relaySocket: RelaySocket = {
        Send: (Text: string): void =>
        {
            if (socket.readyState === WebSocket.OPEN)
            {
                socket.send(Text);
            }
            else if (socket.readyState === WebSocket.CONNECTING)
            {
                pending.push(Text);
            }
        },
        Close: (Code: number, Reason: string): void =>
        {
            if (socket.readyState === WebSocket.OPEN)
            {
                socket.close(Code, Reason);
            }
            else if (socket.readyState === WebSocket.CONNECTING)
            {
                closeRequest = [ Code, Reason ];
            }
        }
    };
    const handle: SocketHandle = Attach(relaySocket);
    socket.onopen = (): void =>
    {
        for (const text of pending.splice(0))
        {
            socket.send(text);
        }

        if (closeRequest !== undefined)
        {
            socket.close(...closeRequest);
        }
    };
    socket.onmessage = (Event: MessageEvent): void =>
    {
        if (typeof Event.data === "string")
        {
            handle.Message(Event.data);
        }
        else
        {
            handle.Binary();
        }
    };
    socket.onclose = (Event: CloseEvent): void => handle.Closed(Event.code);
    socket.onerror = (): void => {};
    return response;
}
