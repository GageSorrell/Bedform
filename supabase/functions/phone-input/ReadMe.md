# Phone input relay

The `phone-input` Supabase Edge Function relays typed text, key actions and one image at a time from a player's phone to a Bedrock Dedicated Server (BDS) add-on. BDS and the phone page each hold a WebSocket to the relay. Neither ever holds a Supabase credential: pairing codes, four-digit proofs, socket leases and resume tokens authenticate them.

- [`Source/Protocol.ts`](Source/Protocol.ts) is the wire contract: frames, validators, termination reasons, error and close codes, timing ceilings and limits. It has no imports, so the BDS package (q56.4) and the phone page (q56.5) consume it directly.
- [`Source/Relay.ts`](Source/Relay.ts) is the relay. [`Source/Store.ts`](Source/Store.ts) calls the transitions in the private `phone_input` schema ([migration](../../migrations/20261202000000_phone_input.sql)). [`Source/Bus.ts`](Source/Bus.ts) carries messages between workers over private Realtime Broadcast.
- [`Source/Idle.ts`](Source/Idle.ts) is the adaptive idle budget (q56.8) as a pure model.
- [`Source/Http.ts`](Source/Http.ts) handles routing, the origin allowlist, the gateway address header and request bodies. [`index.ts`](index.ts) wires everything together from the environment.

## Endpoints

All endpoints are under `https://<project-ref>.supabase.co/functions/v1/phone-input/`.

| Path | Caller | Rules |
| --- | --- | --- |
| `bds` | BDS (`@minecraft/server-net`) | WebSocket. Refused when the request has an `Origin` header, because browsers always send one. |
| `phone` | Phone page | WebSocket. Requires an allowed `Origin`. |
| `lookup` | Phone page | `POST {code}`. Returns the kind, add-on name, purpose and image limits without claiming the code. |
| `decline` | Phone page | `POST {code, reason}`. Unclaimed codes only; `sendBeacon` friendly. |
| `page-closed` | Phone page | `POST {token}`. The page's `pagehide` beacon. |

Every endpoint keys its limits on `cf-connecting-ip`, the address the gateway observed (q56.2). Spoofable headers such as `X-Forwarded-For` are ignored, and a request without a single valid address is refused. The `POST` endpoints accept `application/json` or `text/plain` bodies of at most 1 KiB with exactly the listed keys.

Pairing codes are seven Crockford Base32 characters whose first character is a digit. The page's static routes (`terms`, `content-policy` and so on) all start with a letter, so `bedform.dev/<code>` never collides with a route.

## Configuration

| Variable | Required | Meaning |
| --- | --- | --- |
| `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Yes | Provided by Supabase in hosted functions. Used only inside the function. |
| `PHONE_INPUT_SECRET` | Yes | At least 32 random bytes, base64. Keys the HMAC digests of codes and player IDs. |
| `PHONE_INPUT_ALLOWED_ORIGINS` | No | Comma-separated exact origins. Defaults to `https://bedform.dev,https://www.bedform.dev`. `http` is accepted only for `localhost`. |
| `PHONE_INPUT_PUBLIC_URL` | No | Prefix of the pairing link. Defaults to `https://bedform.dev/`. |

When a required variable is missing or malformed, the function answers every request with `503` and logs only `{"event":"fault","code":"configuration"}`.

Changing `PHONE_INPUT_SECRET` invalidates every open code and stored player digest. Rotate it only when no sessions are live, for example right after disabling public admission.

## Deploying

The relay has not been deployed yet. Deploying changes the hosted project, so do it deliberately:

1. Apply the migration: `supabase db push`.
2. Set the secret:

   ```sh
   supabase secrets set PHONE_INPUT_SECRET="$(openssl rand -base64 48)"
   ```

3. In the dashboard, open **Realtime → Settings** and turn off **Allow public access**, so that only private channels exist. The relay's service role joins the private `phone-input:*` topics. Add no `realtime.messages` policy that would let `anon` or `authenticated` join them.
4. Deploy the function: `supabase functions deploy phone-input`. [`config.jsonc`](../../config.jsonc) sets `verify_jwt` to `false` for it, because neither BDS nor the phone holds a Supabase JWT.

## Operating

The `phone_input` schema is reachable only by its owner, through the SQL editor or `psql`. The Data API roles (`anon`, `authenticated`, `service_role` and `authenticator`) cannot use it.

```sql
-- Live sessions, without digests.
select id, kind, state, paused, created_at, approved_at from phone_input.session_view where state <> 'terminal';

-- End one session. Workers notice within two seconds and close both sockets.
select phone_input.operator_revoke('00000000-0000-0000-0000-000000000000');

-- Stop all new connections, codes and claims, and end every live session.
select phone_input.set_public_admission(false);
select phone_input.set_public_admission(true);
```

Logs contain only `session_ended` lines (reason, kind and timing) and `fault` lines (a code). Typed text, image bytes, codes, player IDs and the image acknowledgement never reach the database or the logs.

## Testing

`deno task verify` typechecks, lints and runs every test. The test tool creates a throwaway PostgreSQL cluster with `initdb`, so it needs the PostgreSQL server binaries (`initdb`, `pg_ctl`) on `PATH`, or their directory in `PG_BIN`. It does not need Docker or a Supabase project. Each test gets a fresh database cloned from a migrated template, simulated workers on an in-memory bus, and a simulated clock. Before applying the migration, the template grants global default privileges to every Data API role, so the schema tests check the worst case a hosted project could present.

```sh
cd supabase/functions/phone-input
deno task verify
deno task test Test/Image.test.ts   # one suite
```
