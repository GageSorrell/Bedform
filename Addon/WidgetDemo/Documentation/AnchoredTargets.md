# Stationary native Use targets

WidgetDemo starts with the crosshair-following proxy. The alternate modes
place Canvas interaction targets at the committed Pause and Quit controls,
independently of tracker focus. The server samples the player's view ray
in the native Use before-event and resolves a widget within that target's
coverage. A deferred `system.run` rechecks the captured widget and point, so a
later aim change cannot redirect the callback. Admission uses current
audience, reach, occlusion, required items, and access policies.
[Bedrock script scheduling](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/system-run-guide?view=minecraft-bedrock-stable#queuing-work-for-later-in-the-frame)

| Mode | Shape | Coverage |
| --- | --- | --- |
| `follow` | Ordinary crosshair-following proxy | Depends on the most recent eligible tracker hit |
| `region` | 0.25-block-wide, 0.25-block-high cells | Fits the committed rectangles in frontal projection and preserves the gap in the boxes |
| `panel` | One 2.75-block-wide, 0.875-block-high box | Spans both controls and also covers their gap and some space outside the buttons |

Both stationary modes place the first face 0.01 blocks behind the committed
hit plane. Bedrock gives these boxes the same depth as their width. Rays
through gaps or outside edges can still encounter a side face at an oblique
angle. A wide panel can stand in front of unrelated entity targets farther
along the ray. The two shapes have fixed dimensions. [Bedrock collision box reference](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/entityreference/examples/entitycomponents/minecraftcomponent_collision_box)

The prototype arms only for one or two participating players with empty
hands in the shared spawn lane. It falls back to following proxies for
clipped, touching or overlapping widgets, rotated or back-facing panels,
private or policy-controlled input, another committed surface in the lane,
nearby world entities, or non-air or unavailable blocks in the trial volume.
Leaving the dimension or session disarms that participant. Guests, held
items, or a player outside the lane suspend the stationary targets. Those
world and audience conditions are sampled on server ticks. Keep following
proxies for general gameplay until real-client Use and interception are
qualified.

## Real-client comparison

1. Rebuild and [start WidgetDemo](../ReadMe.md#rebuild-it). Join with an empty
   hand. Run the incident sequence from the [latency protocol](Latency.md)
   in `follow` first.
2. Each participant runs `/scriptevent widget_demo:targets region`. Wait for
   `WIDGET_DEMO_TARGETS` to show `region` and its actor count. Aim outside either
   button first. Record the input edge while flicking and using Pause or
   Quit in the same motion. Repeat the empty-to-widget and adjacent-widget
   conditions at several timings, from the front and obliquely. Retain the
   last tracker sample and `native-use` row. A native arrival with the prior
   tracker still outside the intended control is the first-Use criterion.
3. Repeat with `panel`. Compare interior area, gap, top and side edges. The
   trace includes mode, anchor key, optional committed item, the captured
   `probe`, and any subsequent `route` and `callback`. Check where the ray
   lands when a native target is hit near the edge. Treat the rendered
   camera and server aim as separate observations.
4. Exercise ordinary block and entity Use after placing a block or adding an
   entity within the lane. Verify the `follow` fallback marker and compare
   the `world-block-use` and `world-entity-use` rows. Repeat while drawing
   and releasing a bow. For multiplayer, choose the same stationary mode
   on both clients, aim at different buttons, then leave the lane or change
   dimension with one player and check fallback. The geometry qualification
   tests cover clipping, overlapping layouts, and rotated views.
5. Run `/scriptevent widget_demo:targets follow` to return to the baseline.

## Isolated BDS observations

On BDS 1.26.63.1 build 53340801, rays at eleven points across a two-cell
fixture hit the cells at 8 of 11 points head-on and at 9 of 11 from an
oblique origin. The center gap missed head-on and hit obliquely. Some rays
outside the nominal edges hit a cell in both approaches. The panel hit
11 of 11 from the front at both 0° and 45° actor yaw and also hit a sample
above the cell height. Two simulated viewers hit different existing cells.
A solid block in front stopped the entity ray. A panel preceded an armor
stand on the same ray in open air. The simulated empty-hand action produced
zero native entity interaction events. The simulated block action reported
success but produced zero observed before-events.

These observations favor the small cells for further qualification and
support keeping the follow proxy for placements with ordinary Use targets
nearby. The real-client flick-and-Use and interception capture remain pending.
