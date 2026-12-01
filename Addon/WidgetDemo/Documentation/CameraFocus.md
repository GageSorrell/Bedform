# Per-viewer camera focus trial

> **Superseded in WidgetDemo 1.0.15.** Camera focus is now part of every
> widget actor and is on by default, for every eligible control and any number
> of viewers. No camera preset is required. `visuals focus` is an alias for
> `visuals entities`. See [entity-backed widgets](WidgetActors.md). The steps
> below record the original two-button trial.

Rebuild and start [WidgetDemo](../ReadMe.md#rebuild-it). Connect two
keyboard-and-mouse Bedrock clients. Stand in the clear spawn lane facing
south toward Pause and Quit. Each operator runs
`/scriptevent widget_demo:visuals focus`. The command selects the built-in
first-person preset. Either operator can run
`/scriptevent widget_demo:visuals particles` to restore normal camera
control and the default particle renderer.
[Bedrock camera presets](https://learn.microsoft.com/en-us/minecraft/creator/documents/camerasystem/cameracommandintroduction)

## What to compare

1. Point one crosshair at Pause and the other at Quit. Both clients should
   see only their own aimed-at Button highlighted. Alternate aim across the
   two buttons and through their gap, keeping the other client's aim fixed.
2. Capture both windows and the existing
   [server trace](Latency.md) for a quick sweep. Compare highlight enter and
   leave with the last tracker target. Look for a change before the next
   server sample. Record client builds, input modes, frame rates and
   timestamp uncertainty. The client trace must establish the ordering.
   The server console logs `WIDGET_DEMO_CAMERA_FOCUS` with the tick and
   activation status when the local focus path starts or falls back.
3. Move beyond three blocks, move behind the panel, and try the visual mode
   with one participant unarmed. A block in the spawn lane should return both
   buttons to the authoritative particle path. Clear the obstruction to
   resume local focus. Confirm that Use still follows the server's proxy and
   aim, and that the server's action bar and pointer beam color acknowledge
   activation.

## Geometry and limits

The resource pack reconstructs the camera offset from the actor using
distance and bearing, then intersects the camera's center ray with the same
north-facing plane as the server Pointer. It uses the committed button
rectangle with half-open edges and the server's Use reach. The Button uses one
fixed texture atlas. A looping resource-pack animation scales the selected
skin bone to full size and collapses the other three. Each client derives its
own hover from its own camera queries. The trial makes no gameplay decision
from that value. The simulated checks assume normal Bedrock world pitch and
yaw signs. Verify those signs and whether the bone-driven skin changes before
the next server sample on the client.
[Camera rotation](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions/query_camera_rotation)
· [Bearing](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions/query_rotation_to_camera)
· [Distance](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions/query_distance_from_camera)

The server enables the trial only for one or two opted-in keyboard-and-mouse
viewers in the shared lane. It scans the lane for any non-air or unavailable
block and checks committed layouts for clipping, touching or overlapping
targets, other surfaces in the lane, and access or item requirements. Any
such condition restores server-styled particles on the next observation.
This trial has no between-tick world occlusion query. Touch, controller,
motion input, custom camera commands, and other perspectives are outside
the trial. Camera effects can separate the rendered ray from the server's
head ray. A view-angle mismatch after an external camera command requires
leaving and rearming the trial. The focus mode keeps accepted press feedback
on the player's server pointer and action bar. Text labels also retain
server styling.

The host tests compare the generated expressions with Pointer for two
independent camera inputs, both front-facing rectangles, the gap, rear
approach and reach. Demo tests check fallback for touching, overlapping,
clipped and obstructed cases. The isolated BDS fixture checks the synced
focus properties and the unchanged native ray. Sub-tick focus and two-client
appearance still need observation in the actual Bedrock client.
