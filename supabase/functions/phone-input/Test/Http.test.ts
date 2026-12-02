/**
 * Transport tests over a real `Deno.serve`: the origin allowlist, the gateway address header, BDS
 * endpoints refusing browsers, strict small request bodies, CORS preflight, and a WebSocket round
 * trip between a BDS socket and a phone socket.
 *
 * @module @bedform/phone-input-relay/Test/Http.test
 *
 * @file      Http.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { CreateHandler, ParseOrigins, ProductionOrigins } from "../Source/Http.ts";
import { ProtocolVersion } from "../Source/Protocol.ts";
import { type Harness, WithHarness } from "./Support/Harness.ts";

const Origin = "https://bedform.dev";

interface Server
{
    readonly base: string;
    readonly socket: string;
    Close(): Promise<void>;
}

function Serve(H: Harness): Server
{
    const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, CreateHandler(H.Relay(0), {
        AllowedOrigins: ParseOrigins(undefined),
        Upgrade: (Request: Request) => Deno.upgradeWebSocket(Request)
    }));
    const base = `http://127.0.0.1:${server.addr.port}/phone-input`;
    return { base, socket: base.replace("http:", "ws:"), Close: () => server.shutdown() };
}

async function Post(Url: string, Body: string, Headers: Record<string, string> = {}): Promise<Response>
{
    return await fetch(Url, {
        method: "POST",
        body: Body,
        headers: { "origin": Origin, "cf-connecting-ip": "198.51.100.20", "content-type": "text/plain;charset=UTF-8", ...Headers }
    });
}

/** A WebSocket client that queues incoming frames. */
class Socket
{
    private readonly frames: Record<string, unknown>[] = [];
    private readonly waiters: (() => void)[] = [];
    public readonly opened: Promise<void>;
    public readonly closed: Promise<number>;

    public constructor(public readonly socket: WebSocket)
    {
        this.opened = new Promise((Resolve, Reject) =>
        {
            socket.onopen = () => Resolve();
            socket.onerror = () => Reject(new Error("socket error"));
        });
        this.closed = new Promise((Resolve) => socket.addEventListener("close", (Event) => Resolve(Event.code)));
        socket.onmessage = (Event: MessageEvent) =>
        {
            this.frames.push(JSON.parse(Event.data as string));
            this.waiters.splice(0).forEach((Wake) => Wake());
        };
    }

    public Send(Frame: Record<string, unknown>): void
    {
        this.socket.send(JSON.stringify(Frame));
    }

    public async Next(Type: string): Promise<Record<string, unknown>>
    {
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline)
        {
            const index = this.frames.findIndex((Frame) => Frame.type === Type);
            if (index >= 0)
            {
                return this.frames.splice(index, 1)[0]!;
            }

            await new Promise<void>((Resolve) =>
            {
                this.waiters.push(Resolve);
                setTimeout(Resolve, 100);
            });
        }

        throw new Error(`no ${Type} frame`);
    }
}

function Connect(Url: string, Headers: Record<string, string>): Socket
{
    // Deno's WebSocket accepts request headers as a non-standard option.
    return new Socket(new WebSocket(Url, { headers: Headers } as unknown as string[]));
}

Deno.test("origins: production by default; only exact https origins, or http for localhost", () =>
{
    assertEquals([ ...ParseOrigins(undefined) ], [ ...ProductionOrigins ]);
    assertEquals([ ...ParseOrigins("https://preview.bedform.dev, http://localhost:3000, http://evil.example, https://x.example/path, nonsense") ],
        [ "https://preview.bedform.dev", "http://localhost:3000" ]);
});

Deno.test("socket endpoints: BDS refuses browsers, the phone needs an allowed origin, both need the gateway address", () => WithHarness(async (H) =>
{
    const server = Serve(H);
    try
    {
        const upgrade = { "upgrade": "websocket", "connection": "Upgrade", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" };
        const cases: [ string, Record<string, string>, number ][] = [
            [ "bds", { ...upgrade, "cf-connecting-ip": "203.0.113.10", "origin": Origin }, 403 ],
            [ "bds", { ...upgrade }, 403 ],
            [ "bds", { ...upgrade, "cf-connecting-ip": "203.0.113.10, 10.0.0.1" }, 403 ],
            [ "bds", { "cf-connecting-ip": "203.0.113.10" }, 426 ],
            [ "phone", { ...upgrade, "cf-connecting-ip": "198.51.100.20" }, 403 ],
            [ "phone", { ...upgrade, "cf-connecting-ip": "198.51.100.20", "origin": "https://evil.example" }, 403 ],
            [ "phone", { ...upgrade, "origin": Origin, "x-forwarded-for": "198.51.100.20" }, 403 ],
            [ "unknown", { "origin": Origin, "cf-connecting-ip": "198.51.100.20" }, 404 ]
        ];
        for (const [ endpoint, headers, status ] of cases)
        {
            const response = await fetch(`${server.base}/${endpoint}`, { headers });
            await response.body?.cancel();
            assertEquals(response.status, status, `${endpoint} ${JSON.stringify(headers)}`);
        }
    }
    finally
    {
        await server.Close();
    }
}));

Deno.test("a real WebSocket round trip pairs a BDS socket and a phone socket", () => WithHarness(async (H) =>
{
    const server = Serve(H);
    const bds = Connect(`${server.socket}/bds`, { "cf-connecting-ip": "203.0.113.10" });
    const phone = Connect(`${server.socket}/phone`, { "cf-connecting-ip": "198.51.100.20", "origin": Origin });
    try
    {
        await bds.opened;
        bds.Send({ type: "hello", v: ProtocolVersion, addonId: "bedform:test", addonName: "Test Add-on" });
        assertEquals((await bds.Next("welcome")).limits !== undefined, true);
        bds.Send({ type: "open", ref: "ref-1", player: "player-1", kind: "keyboard" });
        const opened = await bds.Next("opened");

        await phone.opened;
        phone.Send({ type: "claim", v: ProtocolVersion, code: String(opened.code).toLowerCase() });
        const claimed = await phone.Next("claimed");
        assertEquals((await bds.Next("status")).proof, claimed.proof);
        bds.Send({ type: "approve", session: opened.session as string });
        assertEquals((await phone.Next("status")).status, "approved");
        phone.Send({ type: "text", seq: 1, text: "over the wire" });
        assertEquals((await bds.Next("text")).text, "over the wire");

        // Binary frames are a protocol violation.
        phone.socket.send(new Uint8Array([ 1, 2, 3 ]));
        phone.socket.send(new Uint8Array([ 1, 2, 3 ]));
        phone.socket.send(new Uint8Array([ 1, 2, 3 ]));
        assertEquals((await phone.Next("status")).reason, "malformed_frames");
        assertEquals(await phone.closed, 4000);
    }
    finally
    {
        bds.socket.close();
        phone.socket.close();
        await bds.closed;
        await phone.closed;
        await H.Settle();
        await server.Close();
    }
}));

Deno.test("lookup, decline and page-closed accept small text/plain or JSON bodies with exact keys", () => WithHarness(async (H) =>
{
    const server = Serve(H);
    try
    {
        const bds = H.Bds(0);
        await bds.Hello();
        const { code } = await bds.Open("player-1", "image", { image: { purpose: "A banner" } });

        const preflight = await fetch(`${server.base}/lookup`, { method: "OPTIONS", headers: { "origin": Origin, "access-control-request-method": "POST" } });
        await preflight.body?.cancel();
        assertEquals(preflight.status, 204);
        assertEquals(preflight.headers.get("access-control-allow-origin"), Origin);
        const refused = await fetch(`${server.base}/lookup`, { method: "OPTIONS", headers: { "origin": "https://evil.example" } });
        await refused.body?.cancel();
        assertEquals(refused.status, 403);

        const lookup = await Post(`${server.base}/lookup`, JSON.stringify({ code }));
        assertEquals(lookup.status, 200);
        assertEquals(lookup.headers.get("access-control-allow-origin"), Origin);
        assertEquals(lookup.headers.get("cache-control"), "no-store");
        const body = await lookup.json();
        assertEquals(body.kind, "image");
        assertEquals(body.purpose, "A banner");
        assertEquals(Object.keys(body).sort(), [ "addonName", "image", "kind", "purpose" ]);

        const json = await Post(`${server.base}/lookup`, JSON.stringify({ code }), { "content-type": "application/json" });
        assertEquals(json.status, 200);
        await json.body?.cancel();

        const bad: [ string, string, Record<string, string>, number ][] = [
            [ "lookup", JSON.stringify({ code, extra: 1 }), {}, 400 ],
            [ "lookup", JSON.stringify([ code ]), {}, 400 ],
            [ "lookup", JSON.stringify({ code: "x".repeat(2_000) }), {}, 400 ],
            [ "lookup", JSON.stringify({ code }), { "content-type": "application/x-www-form-urlencoded" }, 400 ],
            [ "lookup", JSON.stringify({ code }), { "origin": "https://evil.example" }, 403 ],
            [ "decline", JSON.stringify({ code }), {}, 400 ],
            [ "page-closed", JSON.stringify({ token: "A".repeat(43), code }), {}, 400 ]
        ];
        for (const [ endpoint, payload, headers, status ] of bad)
        {
            const response = await Post(`${server.base}/${endpoint}`, payload, headers);
            await response.body?.cancel();
            assertEquals(response.status, status, `${endpoint} ${payload.slice(0, 40)}`);
        }

        const get = await fetch(`${server.base}/lookup`, { headers: { "origin": Origin, "cf-connecting-ip": "198.51.100.20" } });
        await get.body?.cancel();
        assertEquals(get.status, 405);

        const declined = await Post(`${server.base}/decline`, JSON.stringify({ code, reason: "acknowledgement_declined" }));
        assertEquals(declined.status, 200);
        await declined.body?.cancel();
        assertEquals(bds.Of("status").at(-1)?.reason, "acknowledgement_declined");
    }
    finally
    {
        await server.Close();
    }
}));

Deno.test("the guess limit keys on the gateway address and ignores spoofed forwarding headers", () => WithHarness(async (H) =>
{
    const server = Serve(H);
    try
    {
        const statuses: number[] = [];
        for (let Index = 0; Index < 22; Index++)
        {
            const response = await Post(`${server.base}/lookup`, JSON.stringify({ code: "4ABCDEF" }), { "x-forwarded-for": `192.0.2.${Index}`, "x-real-ip": `192.0.2.${Index}` });
            statuses.push(response.status);
            await response.body?.cancel();
        }

        assertEquals(statuses.slice(0, 20).every((Status) => Status === 404), true, statuses.join());
        assertEquals(statuses.slice(20), [ 429, 429 ]);
        const other = await Post(`${server.base}/lookup`, JSON.stringify({ code: "4ABCDEF" }), { "cf-connecting-ip": "198.51.100.21" });
        await other.body?.cancel();
        assert(other.status === 404);
    }
    finally
    {
        await server.Close();
    }
}));
