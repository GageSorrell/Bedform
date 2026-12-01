# Spatial widgets demonstration

A self-contained BDS world for the spatial widget fixture (`Bedform-ty2k.17`)
and real-client acceptance (`Bedform-ty2k.18`). It runs from its own server
directory with its own copy of the engine, so it never touches
`C:\MineCraft\Server` or its worlds.

## Start it

From the repository root:

```sh
npm run demo:widgets --workspace @sorrell/widget-demo
```

Or run `Start Demonstration.cmd` in
`Addon/WidgetDemo/Demonstration/widgets/server`. This launcher runs the bundled
server directly, so the prepared folder can be used without Node or the source
checkout. Connect on NetherNet port **19133**. The server also sets
`server-portv6` to **19134**. Stop any other demonstration using those ports
first. Enter `stop` in the server console to
save and shut down. The npm launcher prints the LAN address after startup.
If Windows Firewall blocks LAN access, the repository's administrator-approved
`npm run firewall:configure` sets the allow rule for the fixed executable path.

Connect from Minecraft Bedrock and accept the resource packs. Players join in
creative mode and receive a bow, arrows, and the **Widget Key**.

## What to try

1. Look south from spawn. The **Use test** panel is at eye level to the right.
   Aim at either button
   with an empty hand and press Use. A successful activation increments the
   shared counter. The server console records whether it received and cancelled
   a native proxy interaction.
2. Equip the bow, hold Use while aimed at the same button, then release while
   still aiming. The action bar shows the routed gesture and the counter
   increments on activation. In the back row, draw the bow on the slider or
   scrollbar thumb and sweep your aim while holding Use.
3. Join with a second player to see the same counter and compare the **Only …
   sees this** panels. The title and pointer readout belong to each player.

Ordinary Use needs to be within three blocks. If a client press does not reach
the proxy, aim at the button and enter `/scriptevent widget_demo:activate` to
exercise the direct route. A direct activation does not produce a proxy event
in the console.

For the focus and Use latency trial, see [WidgetDemo latency capture](Documentation/Latency.md).
For bow hold/release, world Use, Attack and the resource-pack input probe, see
[WidgetDemo client input qualification](Documentation/ClientInput.md).
Compare fixed per-control cells and a panel-sized native target using the
[stationary target trial](Documentation/AnchoredTargets.md).

Controls are drawn by Canvas actors whose hover follows each client's camera
every frame. See [entity-backed widgets](Documentation/WidgetActors.md), which
also lists the controls that keep server-resolved particle hover. Run
`/scriptevent widget_demo:visuals particles` to compare the original particle
art. The earlier [camera focus trial](Documentation/CameraFocus.md) is now part
of the default actor path.

WidgetDemo uses 64 layout pixels per block, so its 160-pixel cards are 2.5
blocks wide. One layout pixel represents one large Mojangles pixel or widget-art
texel. The Pause and Quit controls use 28-pixel button heights, a 4-pixel panel
inset and a 2-pixel gap, based on the captured vanilla pause UI. The back row
sits eight blocks south of spawn. The frame layout
is beyond the Gallery on the left and Text calibration is beyond the private
Status panel on the right. Between them are these panels:

1. **Gallery.** An imperative BedformCanvas surface with no React. It shows
   vanilla button, toggle, slot and HUD art at GUI scale, plus a marquee of
   legacy-computing and octant glyph particles. The glyph textures are white
   and are tinted per glyph; the marquee scrolls inside a clipping viewport.
2. **Controls.** A counter with − and + buttons, a toggle and a click-to-set
   slider. The toggle thumb hits the opposite edge in 150 ms at 20 server ticks
   per second, then rebounds twice and settles flush. The track color and state
   marks transition during the slide. Use the slider where you want the value. **No line** hides your
   pointer line but still works. **Near only** has a five-block maximum
   distance: walk closer for it to become usable.
3. **Access.** **Take a turn** sits under an access controller that admits one
   player at a time: a second player gets a red line until the first looks
   away. **Lock to me** and **Unlock** change the controller on the next input
   update. **Needs the key** requires the Widget Key in your hand (magenta line
   otherwise), and **Disabled** is disabled.
4. **Scrolling.** A clipped list with a `"hover"` scrollbar. Aim at the list's
   right edge to reveal the scrollbar, privately for you. Use on a row picks it;
   Use on the rail centers the thumb at your aim. Use on the square arrows steps
   the offset by 16 layout pixels. **Up** and **Down** scroll by one row.
   **Track** cycles through hover, always, and hidden. The stone pillar in front
   of the list blocks the pointer, which shows world occlusion.
5. **Status.** A private panel that only you see. It follows your pointer
   through `useSyncExternalStore`: target, distance, and either "ready" or the
   reason you are denied.

The cursor is a fixed-length diagonal line beside the crosshair. The client
draws it in the HUD, so sweeping the camera or switching between near and far
widgets keeps the line in the same place and at the same length. The server
still updates visibility and color from each player's pointer state.

Use `/widget cursor false` to hide your cursor, or `/widget cursor true` to
restore it. Your preference is saved per player. Targeting, hover, and Use
continue to work with the cursor hidden.

Pointer line colors:

| Color | Meaning |
| --- | --- |
| White | A plain surface |
| Cyan | A control you can use |
| Orange (briefly) | You pressed Use on it |
| Red | Another player has the seat, or the seat is locked |
| Magenta | You are not holding the required key |
| Gray | The control is disabled |

With two players, try the seat, the lock and the hover scrollbar together:
each player has their own pointer, hover and status panel.

## Client acceptance

- **Text calibration.** Take a straight-on screenshot of the four numbered
  lines. Measure from the same edge of the first `│` to the same edge of the
  second `│` in each line, ignoring the extra `∣` after that span.
  1. Stock large font. Compare the bracket span with the brown 54-pixel ruler.
  2. Mojangles selected by the renderer's blank U+2065 cells. Compare its span with line 3.
  3. Stock fine font selected by `∣`. Compare the span with the blue 33.5-pixel ruler.
  4. Stock fine font with one extra Canvas switch cell inside the bracket span.
     Look for ink before the first M and compare its span with line 3.

  Lines 2 and 3 should have matching bracket spans. For lines 1 and 3,
  `0.0266 × bracket span / ruler span` estimates native blocks per large-font
  pixel, with both spans measured in screenshot pixels.
  Compare the Ten-only and Ten-with-Ω samples for baseline and row pitch.
- **Glyph tint.** In the Gallery, compare the four identical octant glyphs
  beside the HUD icons. Their tints are default, explicit `#4D4D4D`,
  `#187BA4`, and `#187BA4` at half alpha. Run `/scriptevent widget_demo:depth`
  to compare blended alpha with the default depth-writing material. Look for
  seams and flicker in both modes while moving and watching the marquee.
- **Input and audience.** Try ordinary Use and bow gestures with both a
  controller and touch. Sweep between near and far controls and check that the
  HUD line stays fixed beside the crosshair, including while turning quickly.
  Check that the line disappears when aiming at **No line** and reappears on
  another eligible surface. On two clients, check that both see the same
  Use counter and each sees their own Status title, pointer and hover. Record
  ordinary Use separately from the direct activation command.
- **Frame layout.** Use **R** to change the recipe state and **±** to resize the
  panel. Aim at the disabled **?**. Inspect tab placement, title centering,
  content insets, overlap and clipping as the width changes.

Record the client version, device and input method with each result. The
original [glyph measurement procedure](../DduiImageDemo/ReadMe.md) requires a
separate DduiImageDemo session and an on-screen, joined Windows Bedrock client.
Run it after stopping WidgetDemo because both use port 19133. Its
`dist/glyph-probe/summary.txt` compares the captures to its bundled width table.

## Known limits

- **Painting.** The particle painting in `Script/Backend.ts` is
  demonstration-only. It uses neutral white tint for precolored widget textures
  so their baked colors show through. Button bevels use one layout pixel
  per border texel. Labels turn white on green
  hover and press states, independently for each player. Bedform's own widget backend, the real Button, Slot and
  Bar artwork components, and nine-sliced frames are separate open issues.
  Text uses Bedform's TextPrimitive surface, including the Mojangles, Legacy
  and Ten modes. The frame specimen uses rectangular fills and demo buttons.
  Rounded vanilla frame and tab artwork, component-managed ItemStack and Mob
  actors, and their two-client entity audience checks require their own
  implementations. The Gallery samples standalone Canvas assets.
- **Text orientation.** Canvas surfaces and pointer targeting treat a View's
  +Z side as its front. Text uses the same front. Run
  `/scriptevent widget_demo:text_flip` to compare the two yaw orientations.
- **Particle depth.** Canvas's usual particle material (`particles_blend`)
  never writes depth, so stacked widget layers draw in the client's particle
  order and flicker like z-fighting. The demo starts with the depth-writing
  `_oriented_depth` variants (`particles_alpha`). They are alpha-tested, and
  they may be visible from one side only. Run `/scriptevent widget_demo:depth`
  to compare the two. Minecraft for Windows 26.65 showed stable front-facing
  widget stacking with the depth variants and 0.03-block item spacing.
- **Panel backgrounds.** Light gray backgrounds use persistent flat entity
  geometry, colored `#C6C6C6` with an emissive material. Each player has a
  private status title and readout on the same shared blank backing plate.
  The controls use Canvas actors by default, and the scrolling gallery always uses particles.
- **Client checks.** Hand placement, line thickness and text scale are tracked
  in `ty2k.18`.

## Rebuild it

```sh
npm run demo:prepare --workspace @sorrell/widget-demo
```

Set `BDS_PATH` to an extracted stable BDS installation before preparing the
server when `C:\MineCraft\Server` is unavailable.

Preparing rebuilds BedformCanvas and the demo packs, then recreates the server
from the tracked `TestWorld/level.dat` flat creative seed, keeping any previous
server directory as a timestamped backup. The server must be stopped first.
The ground strip and pillar are built once, on the first start.

Smoke check without a client, from this directory:

```sh
node --import tsx ../../Script/Deprecated/Demonstration/Source/start.mts --server Demonstration/widgets/server --stop-after-ready
```

Host checks: `npm run check --workspace @sorrell/widget-demo`.
