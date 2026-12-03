/**
 * Entry point of the `phone-input` Edge Function: wires the relay to Postgres, private Realtime
 * Broadcast and Deno's WebSocket server. Missing configuration fails closed with 503.
 *
 * @module @bedform/phone-input-relay/index
 *
 * @file      index.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { RealtimeBus } from "./Source/Bus.ts";
import { SecureRandom } from "./Source/Crypto.ts";
import { CreateHandler, ParseOrigins } from "./Source/Http.ts";
import { Limit } from "./Source/Protocol.ts";
import { ConsoleLogger, DefaultRelayLimits, Relay } from "./Source/Relay.ts";
import { PostgresStore } from "./Source/Store.ts";

const Environment = (Name: string): string | undefined => Deno.env.get(Name)?.trim() || undefined;

function DecodeSecret(Text: string | undefined): Uint8Array | undefined
{
    if (Text === undefined)
    {
        return undefined;
    }

    try
    {
        const binary: string = atob(Text.replace(/-/gu, "+").replace(/_/gu, "/"));
        const bytes: Uint8Array = Uint8Array.from(binary, (Character) => Character.charCodeAt(0));
        return bytes.byteLength >= 32 ? bytes : undefined;
    }
    catch
    {
        return undefined;
    }
}

const databaseUrl: string | undefined = Environment("SUPABASE_DB_URL");
const supabaseUrl: string | undefined = Environment("SUPABASE_URL");
const serviceRoleKey: string | undefined = Environment("SUPABASE_SERVICE_ROLE_KEY");
const secret: Uint8Array | undefined = DecodeSecret(Environment("PHONE_INPUT_SECRET"));

if (databaseUrl === undefined || supabaseUrl === undefined || serviceRoleKey === undefined || secret === undefined)
{
    console.log(JSON.stringify({ event: "fault", code: "configuration" }));
    Deno.serve(() => new Response(JSON.stringify({ error: "unavailable" }), { status: 503, headers: { "content-type": "application/json" } }));
}
else
{
    const relay: Relay = new Relay({
        Store: new PostgresStore(databaseUrl, { resumeWindowMs: Limit.ResumeWindowMs, leaseTtlMs: DefaultRelayLimits.LeaseTtlMs }),
        Bus: new RealtimeBus(supabaseUrl, serviceRoleKey),
        Clock: { Now: (): number => Date.now() },
        Logger: ConsoleLogger,
        Random: SecureRandom,
        Secret: secret,
        PublicUrl: Environment("PHONE_INPUT_PUBLIC_URL") ?? "https://bedform.dev/pair/"
    });

    const timer: ReturnType<typeof setInterval> = setInterval(() => void relay.Tick(), 1_000);
    addEventListener("beforeunload", () =>
    {
        clearInterval(timer);
        void relay.Shutdown();
    });

    Deno.serve(CreateHandler(relay, {
        AllowedOrigins: ParseOrigins(Environment("PHONE_INPUT_ALLOWED_ORIGINS")),
        Upgrade: (Request: Request) => Deno.upgradeWebSocket(Request)
    }));
}
