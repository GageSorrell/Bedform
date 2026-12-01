# Entity-backed widget prototype

Rebuild and start WidgetDemo using [the demo instructions](../ReadMe.md#rebuild-it).
Join the overworld with one client and run
`/scriptevent widget_demo:visuals entities` as an operator. The Controls panel's
`-` and `+` Buttons and Lamp Toggle, plus the Access panel's Disabled Button,
use Canvas actors. Aim at the live Buttons and press Use with an empty hand to
see normal, hovered and accepted-press styles. Try the Disabled Button and
compare its skin and lack of activation. The Lamp Toggle supports the same
styles, and Use changes its checked state.

Run `/scriptevent widget_demo:visuals particles` for the original particle path.
Particle mode is the startup default and preserves the latency baseline from
Bedform-yur.1. The near-spawn Pause and Quit buttons continue to use particles.
If a second player joins or the sole viewer leaves the overworld, the demo
retires the prototype actors and resumes particles. These are shared
world entities. The trial is scoped to unclipped, north-facing controls for
one viewer. The separate [camera focus trial](CameraFocus.md) uses the
near-spawn buttons with up to two viewers. Further audience and camera
qualification is covered by Bedform-yur.8.

## Model and motion

Canvas preloads the four styles. A Button animation scales the selected skin
bone on a fixed atlas, and the Toggle uses render-controller texture selection.
Both prioritize disabled, then accepted press, then hover, then normal. The
synced width and height scale a north-facing model at the committed layout position.
The model uses `entity_emissive_alpha` with the same emissive mask as the
demo's panel plates. Toggle track and thumb occupy separate bones with
separate texture selectors. The script publishes authoritative changes to
checked state, style, or dimensions. The resource pack reads them at render
time. [Entity properties](https://learn.microsoft.com/en-us/minecraft/creator/documents/introductiontoentityproperties)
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
Leaving the prototype mode removes its actors and restores the corresponding
particle artwork.

## Verification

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
