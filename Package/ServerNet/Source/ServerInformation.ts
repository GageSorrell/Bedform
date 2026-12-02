/**
 * Queries the local Bedrock Dedicated Server's NetherNet status endpoint.
 *
 * @module @bedform/server-net/ServerInformation
 *
 * @file      ServerInformation.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Effect from "@bedform/effect/Effect";
import * as Schema from "@bedform/effect/Schema";
import type { HttpResponse } from "@minecraft/server-net";
import type { Result } from "@bedform/effect/Result";
import { http } from "@minecraft/server-net";

const ServerInformationSchema = Schema.Struct({
    gameType: Schema.Int,
    level: Schema.String,
    maxPlayers: Schema.Natural,
    name: Schema.String,
    players: Schema.Natural,
    protocol: Schema.Natural,
    version: Schema.String
});

const DecodeServerInformation = Schema.decodeResult(Schema.fromJsonString(ServerInformationSchema));

/**
 * The status document advertised by the server's `GET /v1/join` endpoint.
 * `gameType` is the server's numeric default game mode.
 *
 * @category Model
 * @since 1.0.0
 */
export type ServerInformation = typeof ServerInformationSchema.Type;

/**
 * An invalid TCP port, a failed native HTTP request, an unsuccessful HTTP status,
 * or a schema error for an invalid response body.
 *
 * @category Error
 * @since 1.0.0
 */
export type ServerInformationError =
    | { readonly _tag: "InvalidPort";
        readonly port: number }
    | { readonly _tag: "RequestFailed";
        readonly cause: unknown }
    | { readonly _tag: "UnexpectedStatus";
        readonly status: number }
    | Schema.SchemaError;

/**
 * Retrieves and validates the local server's NetherNet status document over IPv4 loopback.
 * Pass the server's `server-port` when it differs from the default of `19132`.
 *
 * @category Getter
 * @since 1.0.0
 */
export function GetServerInformation(
    port: number = 19_132
): Promise<Result<ServerInformation, ServerInformationError>>
{
    return Effect.runPromise(Effect.result(Effect.gen(function* ()
    {
        if (!Number.isInteger(port) || port < 1 || port > 65_535)
        {
            return yield* Effect.fail({ _tag: "InvalidPort",
                port } as const);
        }

        const response: HttpResponse = yield* Effect.tryPromise({
            catch: (cause: unknown) => ({ _tag: "RequestFailed",
                cause } as const),
            try: () => http.get(`http://127.0.0.1:${port}/v1/join`)
        });
        if (response.status < 200 || response.status >= 300)
        {
            return yield* Effect.fail({ _tag: "UnexpectedStatus",
                status: response.status } as const);
        }

        return yield* Effect.fromResult(DecodeServerInformation(response.body));
    })));
}
