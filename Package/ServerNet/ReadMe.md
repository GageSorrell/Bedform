# `@bedform/server-net`

Bedform's counterpart to [`@minecraft/server-net`](https://www.npmjs.com/package/@minecraft/server-net).

It re-exports all of `@minecraft/server-net`, which it requires as an exact peer dependency: the game provides the module at runtime, so your add-on's manifest must declare the matching module version.
Bedform adds its extensions here, and where an extension replaces a first-party export, it shadows it.

## Local server information

`GetServerInformation()` queries `GET /v1/join` on the local Bedrock Dedicated Server over IPv4
loopback. It defaults to port `19132`. If the server uses a custom `server-port`, pass it as
`GetServerInformation(port)`. The add-on needs access to `@minecraft/server-net`, and the server
needs to serve the NetherNet endpoint.

```ts
import * as Result from "@bedform/effect/Result";
import { GetServerInformation } from "@bedform/server-net";

const information = await GetServerInformation();
if (Result.isSuccess(information))
{
    console.warn(`${information.success.name}: ${information.success.players}/${information.success.maxPlayers}`);
}
```

The validated document contains `name`, `protocol`, `version`, `level`, `players`, `maxPlayers`, and
`gameType`. The failure variant reports an invalid port, a request failure, an unsuccessful HTTP
status, or a schema error when the response body cannot be decoded.

## Versions

This package's version is the version of `@minecraft/server-net` that it tracks, followed by a channel suffix:
`-dev.N` on the `Master` branch and `-beta.N` on the `Beta` branch. For example, this release tracks
`@minecraft/server-net@1.0.0-beta.1.26.60-stable`.
