# Spatial phone input

`bedform/Spatial/PhoneInput` lets an add-on on a dedicated server ask one player
for input from their phone:

- **Live keyboard.** Text typed on the phone arrives in Minecraft as the player
  types. Named key actions arrive too, such as Enter or ArrowUp, and with
  terminal controls, Ctrl and Alt chords.
- **Image request.** The player sends one still photo, chosen from the phone's
  library or taken with its camera.

The player scans the QR code in a framed in-game prompt, or goes to
`bedform.dev` and types the seven-character code. The phone then shows a
four-digit proof, and the player approves it in game. Only then does input
reach the add-on.

The entry point is opt-in. Importing it starts nothing. Every session of an
add-on shares one outbound WebSocket to the Bedform relay, opened when the first
session starts and closed shortly after the last one ends.

## Requirements

Phone input runs only on Bedrock Dedicated Server, because only BDS loads
`@minecraft/server-net`.

1. Depend on the module in the behavior pack's `manifest.json`:

   ```json
   { "module_name": "@minecraft/server-net", "version": "1.0.0-beta" }
   ```

   Because the module is in beta, the world needs the Beta APIs experiment.

2. Allow the module on the server in `config/default/permissions.json`, or in
   `config/<behavior pack UUID>/permissions.json` for this pack only:

   ```json
   { "allowed_modules": [ "@minecraft/server", "@minecraft/server-net" ] }
   ```

3. Install `@bedform/server-net` next to `bedform`, and configure phone input
   once, before any session opens:

   ```ts
   import * as Server from "@minecraft/server";
   import * as ServerNet from "@bedform/server-net";
   import * as PhoneInput from "bedform/Spatial/PhoneInput";

   PhoneInput.Configure({ Server, Net: ServerNet });
   ```

   `RelayUrl` overrides the hosted relay, for example for a self-hosted relay
   or for tests.

## Live keyboard

```ts
const session = PhoneInput.CreateLiveKeyboardSession({
    Player: player,
    AddonId: "example:notes",
    DisplayName: "Notes",
    InitialText: note.Text,
    OnInput: (input) =>
    {
        if (input.Kind === "text")
        {
            note.Text = input.Text;
        }
        else if (input.Key === "Enter")
        {
            note.Save();
        }
    },
    OnEnd: (reason) => console.warn(`Notes input ended: ${ reason }`)
});

// Mount the prompt as a top-level child of the player's spatial View.
<View Dimension="minecraft:overworld">{ session.Prompt }</View>
```

`OnInput` receives either of these:

- `{ Kind: "text", Text }`: the whole current draft, sent only when it changed.
- `{ Kind: "key", Key, Ctrl, Alt, Text }`: a named key action, with the draft as
  it was at that moment.

Inputs arrive in the order the player made them. Every snapshot typed before a
key action is delivered before that action. Duplicate frames after a reconnect
are dropped. Without `TerminalControls: true`, which defaults to false, Ctrl and
Alt chords are dropped.

## Image request

This example also keeps the player near the easel that shows the image. The
anchor is described under [Ending a session](#ending-a-session).

```ts
const request = PhoneInput.RequestPhoneImage({
    Player: player,
    AddonId: "example:gallery",
    DisplayName: "Gallery",
    Purpose: "A picture for your easel",
    MaxEdge: 512,
    Termination: {
        Anchor: { Entity: easel, MaxDistance: 12, DistanceGrace: 20 },
        EndOnDeath: true
    },
    OnImage: (image) =>
    {
        // image.Bytes is ready to pass as a spatial Image Source.
        easel.Show(image.Bytes, image.Width, image.Height);
    }
});

<View Dimension="minecraft:overworld">{ request.Prompt }</View>
```

`MaxEdge` bounds the longest edge in pixels. It defaults to 1024 and can be at
most 2048. `Purpose` is optional, at most 80 characters, and appears both on
the phone and in the prompt.

Before the request acknowledges an upload to the relay, BDS checks it:

1. It reassembles the chunks in memory and checks the length and the SHA-256
   digest.
2. It confirms that the bytes really are a JPEG or PNG, and that a PNG is not
   animated.
3. It decodes the image once with Bedform's runtime decoder and checks the
   declared width and height and `MaxEdge`.

If any check fails, BDS sends the phone a stable reason so it can retry:
`length_mismatch`, `digest_mismatch`, `unsupported_media`, `decode_failed`,
`dimensions_mismatch` or `too_large`. The third failure in a request ends it
with `upload_rejections`. Once every check passes, `OnImage` is called exactly
once and the request ends with `image_received`. Bedform never writes the bytes
anywhere.

> **Treat every received image as untrusted user content.** The phone screens
> the image on the device before sending it. A modified client can bypass that
> screening. Operators remain responsible for how images are shown in their
> worlds and for how long they are kept.

## Status and the prompt

`session.Status` is an immutable snapshot, and `session.Subscribe(listener)`
reports each change. `State` is one of:

| State        | Meaning                                                                      |
| ------------ | ---------------------------------------------------------------------------- |
| `connecting` | The relay has not yet issued a code.                                          |
| `waiting`    | `Code` and `Url` are ready to show.                                           |
| `claimed`    | A phone shows `Proof`. Approve or Reject it in the prompt.                    |
| `approved`   | Input is accepted.                                                            |
| `paused`     | Input is paused. `PauseCause` is `player_left` or `out_of_area`.              |
| `receiving`  | An image is arriving. `Progress` counts chunks.                               |
| `received`   | Terminal: the image arrived (`image_received`).                               |
| `rejected`   | Terminal: a proof, acknowledgement, quota or protocol check failed.           |
| `expired`    | Terminal: a timeout ran out.                                                  |
| `closed`     | Terminal: anything else.                                                      |

Every terminal status carries `Reason`. `Countdown` holds the most urgent
warning during its last 30 seconds. It is one of the in-game AFK timer
(`afk`), the distance grace (`distance`), the relay's idle budget (`idle`), or
the reconnect grace after the player leaves (`grace`). The player's action bar
shows the same countdown.

`LiveKeyboardPrompt` and `PhoneImagePrompt` render a `FramedPanel` with the
following:

- the link as a QR code, generated locally with a light quiet zone
- the code
- what will happen
- the proof, with Approve and Reject
- Close
- once the session has ended, its reason and how to start again

Only the owning player can use the prompt's buttons. `session.Prompt` is a
ready-made element of the matching prompt.

## Ending a session

All durations are in seconds. Durations that the relay enforces can shorten its
ceiling but never extend it. Longer values are clamped, and BDS sends the
effective values when the session opens.

| Setting           | Default      | Effect                                                                                  |
| ----------------- | ------------ | --------------------------------------------------------------------------------------- |
| `DisconnectGrace` | 60 (ceiling) | How long a player who leaves after approval can take to rejoin. 0 ends at once.         |
| `AfkTimeout`      | 300          | How long there can be neither in-game activity nor accepted phone input.                |
| `MaxLifetime`     | 1800         | The hard cap on an approved session.                                                     |
| `IdleBudget`      | 120 / 600    | Tighter `Initial` and `Max` limits for the relay's adaptive idle budget.                |
| `Anchor`          | none         | `{ Dimension, Location }` or `{ Entity }`, with `MaxDistance` and optional `DistanceGrace`. |
| `EndOnDeath`      | false        | End the session when the player dies.                                                   |

BDS watches for the following in-game conditions:

- **Leaving.** Leaving before approval ends the session. Leaving after approval
  pauses input and starts the grace. A player who rejoins with the same player
  ID in time resumes the session, and the prompt shows again in their view.
- **AFK.** BDS samples position, rotation and movement input twice a second.
  Movement under 0.15 blocks and turns under 3 degrees count as jitter, not
  activity. Accepted phone input counts as activity, so a player who stands
  still and types stays in the session. The AFK timer also runs before
  approval.
- **Distance.** A different dimension counts as out of range. Without a
  `DistanceGrace`, leaving the range ends the session at once. With one, input
  pauses while the player is out of range, and the grace restarts after they
  return. Text typed in the meantime is applied when they return. If an entity
  anchor is removed, the session ends.
- **Teardown.** `Dispose()` ends the session with `session_disposed`.
  Unmounting the last prompt ends it with `prompt_disposed`, unless the player
  has left. A `Widget` whose `Disposed` becomes true, such as a spatial
  Renderer root, ends it with `widget_removed`.
- **Supersession and shutdown.** Opening a new session for the same player and
  add-on ends the older one with `superseded`. A world shutdown or script
  reload ends every session with `bds_shutdown`.

The relay ends sessions on its own clock as well. Its reasons include the
following:

- code expiry: `code_expired_never_opened` and `code_expired_unclaimed`
- proof problems: `proof_timeout`, `claim_abandoned` and `second_phone_claim`
- timeouts: `idle_timeout`, `page_closed` and `lifetime_reached`
- connection loss: `bds_connection_lost` and `phone_connection_lost`
- abuse and quotas: `wrong_kind_frames`, `malformed_frames` and
  `quota_exhausted`
- operators: `operator_revoked` and `admission_disabled`
- the phone: `phone_ended` and `acknowledgement_declined`

`TerminationReason` lists every reason, and `ReasonText` gives the
plain-language text that the prompt shows for each one.

After a session ends, these guarantees hold:

- `OnEnd` has been called exactly once, with the first reason recorded.
- `OnInput` and `OnImage` are never called again.
- Partial image chunks have been discarded.
- Late input is dropped without being acknowledged.

Logs record only reasons and timing, never typed text or image bytes.

## Connection

Each add-on ID, matched case-insensitively, keys one connection, which also
keys the relay's quotas. The relay rotates its workers. After a socket is lost,
the connection reconnects with backoff and resumes its sessions within the
relay's 30-second resume window. If it cannot resume in time, every session on
it ends with `bds_connection_lost`. Each message from the relay is at most
20,480 bytes, the most that `@minecraft/server-net` delivers.
