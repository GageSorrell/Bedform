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

1. Walk onto the stone strip south of spawn and face south. It has 26 showcases
   from east to west. Each framed panel names its
   component and labels the examples inside. At **FramedPanel**, choose
   **Open modal** to try the dimmed background and the **Confirm** and **Close**
   actions. The **Button** station includes
   light-blue hover, purple, raised, and disabled samples. On the **Input** and
   **TextArea** stations, press Use on a field to open a form with a text box,
   **Confirm** and **Cancel**. Live fields show your text as you type. The
   unchanged field keeps its look until you confirm, and the concealed field
   shows only `...` while you edit. Other players at the station see the same
   field. **Mob** shows its layout footprint while the native model renderer is
   in development.

   At **Modal**, use **Add one**, then **Reset...** to open the in-world dialog.
   The station dims and **Add one** stops responding while the dialog is open.
   **Close** keeps the count. **Reset** sets it to zero and closes the dialog.
   Visitors at the station share the same counter and dialog.
   Between **Slider** and **Input**, **Path and Edge** shows linear and
   quadratic paths with particle guides and a cubic edge with an arrowhead.
   With an empty hand, look at the arrowhead within three blocks and press Use.
   Move your aim inside the edge's area and press Use again to place the
   endpoint. Sneak during a drag to cancel it.
2. Head north to the original demo. The **Use test** panel is at eye level near
   Z −102.5. Walk to its north side and face south. Aim at either button
   with an empty hand and press Use. A successful activation increments the
   shared counter. The server console records whether it received and cancelled
   a native proxy interaction.
3. Equip the bow, hold Use while aimed at the same button, then release while
   still aiming. The action bar shows the routed gesture and the counter
   increments on activation. In the back row, draw the bow on the slider or
   scrollbar thumb and sweep your aim while holding Use.
4. Join with a second player to see the same counter and compare the **Only …
   sees this** panels. The title and pointer readout belong to each player.
5. On the **Controls** card, aim at **No line** for light-blue hover with a white
   label. The face turns blue on the next frame; the label turns white a server
   tick later. **Near only** uses the Realms purple palette and darkens on hover.

Ordinary Use needs to be within three blocks. If a client press does not reach
the proxy, aim at the button and enter `/scriptevent widget_demo:activate` to
exercise the direct route. A direct activation does not produce a proxy event
in the console.

**Inventory slots** is in the back row between Access and Controls. Compare its
empty slot, stick and stack of 64 grass blocks with your inventory. **Cycle last
slot** changes the fourth slot from 16 cobblestone to a single Widget Key
(a custom flat item) to empty. The first two connected players get different
items on their private status panels. With two clients, cycle the shared slot
from one client and check that both see the change. At the private panel,
one client should see only an emerald and the other only a grass block.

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
sits at Z −108, with a matching stone strip at Z −107 to −103. The frame layout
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
   The **Slider** showcase compares continuous input with a marked rail that
   snaps in 10% increments. Set `Step` on a Slider to a positive interval from
   `Min`. The final stop is `Max`, even when the final interval is shorter.
   The thumb and fill ease to each new value over 350 ms, with a forward
   overshoot and a smaller reverse overshoot. At the end stops the thumb can
   extend briefly by up to a quarter of its width.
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

**HUD bars** is past **Frame layout** on the left when facing south. It shows
health, hunger, armor, air, experience, and boss health at the same value and
maximum. **−1** and **+1** change the sample value, **Max** cycles through 20,
10, and 0, and **Next style** changes the appearance of the last bar in place.

When you aim at a control you can use, a translucent hollow square appears
2 cm in front of the hit and replaces the native crosshair. It lies flat on the
widget and is extruded out of it toward you, so at an angle you see the darker
faces inside its hole and along its outside. Only faces turned toward you are
drawn, and each pixel shows only the nearest face of each square. The main
square has the beam's color at 45% opacity, and its angular size stays
constant as you move. Its extrusion is 4 cm at the reference distance. Press
shrinks its size, stroke, and depth together to 83% over 80 ms. Release
reverses the change over 100 ms. The main square fades in over 120 ms. Then a
second square of the same color fades in over another 120 ms while sliding
from 10 cm to 12 cm toward you along the surface normal. It grows from 125%
to 150% of the main square's size, with half its stroke width and one quarter
of its opacity. When you aim away, the decoration retracts and fades out at
the last hit, then the main square fades out there.

The beam runs from the estimated hand, extended up to 40 cm back toward your
eye, to the hit. The player-side tip fades from 50% opacity to a faint section
and disappears as you approach the widget. The middle 40% is clear. Beyond it,
the beam eases back into view, then fades to fully transparent at the cursor.
The entire beam fades in and out over 120 ms. Use the square to locate the hit on
the widget. Only your client draws your beam and cursor. Your client
positions them every frame, using the hit plane and input state sent by the
server. Ordinary Use supplies a short press pulse. Bow gestures supply a
held state and release. This demo uses the Bedrock camera and estimated hand
with controller-style ray timing. Native Use reach, audience, and occlusion
still govern activation within the 10-block hit-test range.
[Meta raycasting specifications](https://developers.meta.com/vr/design/raycasting_specs/)

Use `/widget cursor false` to hide the beam and cursor and restore the native
crosshair. Use `/widget cursor true` to re-enable the demo visuals. Your
preference is saved per player. Targeting, hover, and Use continue to work.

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
  controller and touch. Sweep between near and far controls, including while turning
  quickly, standing and walking. Check that the beam reaches from the
  estimated hand to the hit and the cursor keeps its apparent size on actionable controls.
  Hold and release the bow to check that the square and its stroke shrink smoothly.
  Look away to check the fade and native crosshair restore. Aim at **No line**
  and check that the cursor still shows. On two clients, check that both see the same
  Use counter and each sees their own Status title, pointer and hover. Record
  ordinary Use separately from the direct activation command.
- **Frame layout.** Use the **book** button to toggle recipe selection. Move the
  pointer away and check that its selected face stays depressed. Use **?** to
  toggle help and **×** to collapse and reopen the panel. Look along the panel
  at an angle and check that its top edge covers the lower edge of the toolbar
  in both widths.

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
  hover and press states, independently for each player. Text uses Bedform's
  TextPrimitive surface, including the Mojangles, Legacy and Ten modes. Use the
  frame specimen's × tab to switch from the wide crafting panel to the narrow
  loading panel titled “Connecting,” then back. Compare the centered title,
  rounded outline, and translucent well with the world-loading and connecting
  screens. The Gallery samples standalone Canvas assets.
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
  Showcase frames also use persistent Canvas actors. The original exhibits only
  send text and particles to nearby players. The scrolling gallery uses particles.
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
