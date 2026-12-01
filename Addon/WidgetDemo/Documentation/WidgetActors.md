# Entity-backed widgets

WidgetDemo draws its shared controls with Canvas actors by default. That covers
the original exhibits north of spawn and every component showcase on the stone
strip. Each client resolves hover from its own camera every frame, instead of
waiting for the next server tick. Rebuild and start the demo using
[the demo instructions](../ReadMe.md#rebuild-it), then sweep the crosshair across
any panel. Buttons (including light-blue and purple ones), tab buttons, the Lamp
Toggle, the slider and the list's hover-revealed scrollbar should all change on
the next frame, with no 50 ms steps.

Run `/scriptevent widget_demo:visuals particles` to compare with the original
particle path and its tick-rate hover. Use `visuals entities` to return. The
older `visuals focus` is now an alias for `entities`. If no player remains in
the overworld, the demo retires the actors and resumes particles.

## Client-local hover

Bedform's [client-local focus](../../../Package/Bedform/Documentation/spatial-focus.md)
decides which controls a client can hover by itself, and describes their hit
rectangles. The server publishes each rectangle once, as a size and an offset
from the actor, and arms local focus. The client's Molang reconstructs its
camera ray and tests the rectangle and reach against it. Several viewers can
hover different controls on the same shared actors. Hover reaches as far as the
pointer's 64-block range, or a control's `MaxDistance` (five blocks for
**Near only**).

These controls stay on per-viewer particles with server-resolved hover:

- **Take a turn** and **Needs the key**, whose access seat and required item
  differ per viewer.
- List rows that are not wholly inside the list's clip. Fully visible rows
  exclude the scrollbar strip, because the track wins there.
- Any control a block hides from a viewer in reach. Every four ticks, the
  server raycasts from each nearby viewer's eye to the control's center and
  inset corners. The stone pillar in front of the list is the example. A
  control returns to actors once its lines are clear.
- Private panels, and Views that do not face north.

Hover is visual only. Use, access, callbacks and the pointer beam's visibility
and color still follow the server Pointer. Accepted press, disabled and checked
states still wait for the server, and shared actors show a press by any
viewer. Button labels keep their resting color on locally focused controls,
so they do not change a tick after the face. A light-blue Button is the
exception: its face needs a white label, so the label follows the server's
hover a tick after the face. Tab icons likewise take their hover ink from the
server.

## Model and motion

Buttons, tab buttons, slider layers and scrollbar layers use the generic
`widget_visual_skin` actor. A recipe tab's face sits in the same inset box as
its particle art, and a selected tab rests pressed and darkens under hover. A
subtle documentation or close square is hidden at rest and shows a flat hover
or press background. Canvas preloads each widget art resampled into a
six-texel nine-slice cell. The render controller selects that state's texture
every frame. A root bone scales a unit square to the committed size. Each of
the nine slice bones then rescales about its outer edge. Corners and edges
therefore keep the same border thickness as the particle art at any size.
A negative skin hides the actor, as a hover-only scrollbar is at rest. A slider
uses three actors (track, progress and thumb). A scrollbar uses a rail and thumb,
plus one actor per arrow when enabled. All scrollbar parts use the committed
track as their client-local hover rectangle, and the thumb changes art on hover.
If the gesture owner aims off the track, private particles keep the hover bar
visible for that viewer until the gesture ends. Other viewers keep their own
camera-based reveal. The scrollbar offset follows accepted server-tick input.
The Lamp Toggle keeps its dedicated actor. All of them prioritize disabled,
then accepted press, then hover, then normal. The models use
`entity_emissive_alpha` with the same emissive mask as the demo's panel plates.
The script publishes authoritative changes to state, size, scroll and value at
tick rate. The resource pack reads them at render time.
[Entity properties](https://learn.microsoft.com/en-us/minecraft/creator/documents/introductiontoentityproperties)
· [Render controllers](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/visualreference/render_controller.v1.8.0)

After a checked-state change reaches the client, the thumb slides for 150 ms,
then makes two inward rebounds over another 200 ms. The seven track textures
blend the track colors and state marks in steps during the slide. The thumb's
position uses the frame delta and is continuous between endpoints. A new
target starts from the currently displayed position. First render starts
at the current checked endpoint. If a viewer reconnects while the demo is
running, a recreated actor initializes from the current React state. A server
restart resets the demo's React state and removes previously saved actors.
[Minecraft client entity scripts](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/visualreference/actor_resource_definition.v1.10.0)
· [Minecraft frame delta](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions/query_delta_time)

The actors have no collision box. Pointer casting and native Use still use
the committed layout and the existing proxy, including while the thumb moves.
Switching to particles removes the actors and restores the corresponding
particle artwork.

## Verification

A real client confirmed instant hover on the `-` and `+` Buttons in WidgetDemo
1.0.14. In 1.0.15, host tests check several things. Slice bones tile the
committed rectangle and keep border thickness. Skin cells preserve each art's
corners, edges and middle texels. Each actor layer matches the box and border
that particle painting draws. Policy-controlled, clipped, overlapping and
host-blocked controls stay on particles. The nine-slice actor and the occlusion
gate have not yet been seen on a real client.

WidgetDemo 1.0.34 extends the actors to the showcase roots, light-blue Buttons
and tab buttons. Actors are keyed by root, so each shared root reconciles its
own controls. Host tests check those candidates, the tab skin states and the
per-root retirement. A real client has not yet confirmed them.

The generated MoLang evaluated at 60 and 144 fps in the host tests. Those
tests checked initial pose, reversal from the displayed position, both
rebounds, and all four skin states. The isolated BedformCanvas fixture
on BDS 1.26.63.1 build 53340801 verified that both actor types spawn, accept
state, stay fixed, and can be removed. A saved Toggle retained its checked
state and dimensions after a BDS restart. The native ray continued to reach the
same proxy, and the fresh layout probe selected the same control as the visual
state changed. WidgetDemo host tests exercised actor identity, layout changes,
startup cleanup and the return to particles.

A real-client comparison of WidgetDemo 1.0.10 found that the entity Toggle
flickered less and the thumb animation looked smooth. The track covered
the thumb in that build. WidgetDemo 1.0.11 places the thumb on the opposite
side of the track plane. Confirm the new layering in both checked states
and during motion. Frame timestamps and sub-tick latency remain unmeasured.
