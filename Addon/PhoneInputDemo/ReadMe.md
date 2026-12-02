# Phone input demonstration

A small BDS world for trying `bedform/Spatial/PhoneInput` on a real client and
phone. The add-on is built from Bedform's sources, and the world is a flat
Creative, Peaceful world with Beta APIs enabled, because phone input needs the
beta `@minecraft/server-net` module. The server has its own copy of the engine
in `Demonstration/phone-input/server`, so `C:\MineCraft\Server` and its worlds
are never touched.

## Start it

From the repository root:

```sh
npm run demo:phone-text    # live typing from the phone
npm run demo:phone-image   # one photo from the phone
```

Each script builds the packs for its mode and then starts the server. The first
run copies the engine from `C:\MineCraft\Server` (or `BDS_PATH`) and creates
the world. Later runs replace only the packs, so the world is kept and both
modes share it.

Connect on port **19133**. The server sets `server-portv6` to **19134**. Every
demonstration uses these ports, so stop any other one first. The launcher
prints the LAN address once the server is ready. Enter `stop` in the console,
or press Ctrl+C, to save and shut down. If Windows Firewall blocks LAN clients,
run `npm run firewall:configure` from the repository root once. This step needs
administrator approval.

## What happens

You join on the grass at spawn, facing south. A phone input session opens for
you at once, and its framed prompt stands four blocks in front of you, on your
left. The prompt shows a QR code and a seven-character code.

1. Scan the QR code with your phone, or open `bedform.dev` and enter the code.
2. Your phone shows four digits. Walk within three blocks of the prompt, check
   that the prompt shows the same digits, and press **Approve** by pressing
   Use with an empty hand.

What you see after approving depends on the mode:

- **Text** (`demo:phone-text`). A panel titled *Typed on your phone* appears
  on your right. It shows your draft live as you type, with the most recent
  named key, such as Enter, below it. It shows the last 480 characters.
- **Image** (`demo:phone-image`). Choose or take a photo on your phone and send
  it. The phone sends at most 256 pixels along the longest edge. Once BDS has
  checked the upload, a panel titled *Your photo* appears on your right. It
  draws the photo with the spatial `Image` widget at `Resolution` 128, which
  is 128 samples along the longest edge. A square photo is 64 by 32 octant
  cells, because each cell holds 2 by 4 samples.

When a session ends, the prompt says why, and a button below it starts a new
one. `/scriptevent phone_input_demo:restart` does the same.

## Relay

By default the add-on connects to Bedform's hosted relay. To use a different
relay, set `PHONE_INPUT_RELAY_URL` when the scripts build the pack:

```powershell
$env:PHONE_INPUT_RELAY_URL = "wss://example.invalid/functions/v1/phone-input/bds"
npm run demo:phone-text
```

## Checks

```sh
npm run check --workspace @sorrell/phone-input-demo
```

The add-on reuses the widget demonstration's particle backend
(`Addon/WidgetDemo/Script/Backend.ts`) to draw frames and buttons, so keep the
two add-ons side by side.
