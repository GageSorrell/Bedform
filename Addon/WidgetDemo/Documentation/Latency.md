# WidgetDemo focus and Use latency

This procedure covers Bedform-yur.1. It uses the existing focus tracker and
follow-crosshair interaction proxy, the relocated Pause and Quit buttons at Z −102.5, and
the Controls panel's tick-sampled Lamp toggle from Bedform-pfj. Use the same
conditions when comparing changes under Bedform-yur.4, .6, and .8. The server
fixture under Bedform-ty2k.17 and the client acceptance under Bedform-ty2k.18
can reference the corresponding server trace and video by trial number.

## Capture a session

1. For a fresh copy of the fixture, stop the demo and run
   `npm run demo:prepare --workspace @sorrell/widget-demo` from the repository
   root. Preparation backs up the previous demo directory. Start the
   [prepared demo](../ReadMe.md#start-it) with content logging enabled, then
   connect a Bedrock client to port 19133 and accept the packs.
   Keep the server console output. Record the demo build or revision, BDS
   version and build ID, exact client build, input device and Use binding,
   observed render rate and display refresh rate, recording frame rate, local
   or LAN connection, player count, relevant graphics settings, and whether
   player or camera movement was present. If a rate is unavailable, record it
   as unknown. Use first person, an empty hand, and the default particle depth
   mode. Keep your feet fixed within three blocks of the targets.
2. Record the client HUD and the panel at a fixed capture rate, preferably at
   least 60 fps. Independently record the Use edge in the same recording, for
   example with a synchronized input overlay or a high-speed camera framing
   the screen and the input device. A no-response frame alone cannot establish
   that Use was pressed. Retain original timestamps if using variable-rate
   capture.
3. Before each attempt, enter `/scriptevent widget_demo:latency <label>`
   as an operator. The action bar displays a trial number that also appears
   on each `WIDGET_DEMO_LATENCY` console row. Wait for the initial focus to
   settle after closing chat, perform one Use press, and record long enough
   to see the resulting counter or animation settle. Arm another label to
   end the previous trial, or enter `/scriptevent widget_demo:latency off`.
   For example, use `empty-pause-01` for the first empty-to-Pause attempt.

## Trial matrix

| Label prefix | Starting aim and input | What to annotate in the capture |
| --- | --- | --- |
| `steady-pause` | Look south from spawn at Pause, let the pointer settle, then press Use | Intended control, press, button highlight and shared counter |
| `steady-quit` | Repeat with Quit | Same as Pause |
| `empty-pause` | Start just above the practice panel, flick to the middle of Pause and press Use immediately | Last empty frame, first frame aimed at Pause, press and any visible response |
| `pause-quit` | Settle on Pause, flick across the gap to the middle of Quit and press Use immediately | Last frame on Pause, first frame on Quit, press and any visible response |
| `quit-pause` | Repeat in the opposite direction | Same observations in reverse |
| `lamp` | Move to the Controls panel, settle on Lamp, and press Use | Press, first highlight, first thumb/track movement, each distinct movement frame and rest |

Repeat the flicks in each direction, varying the input timing so the attempts
sample different server tick phases. Also repeat with a brief pause after the
flick and a clearly settled aim as controls. Record the frame gap between the
flick and Use for each attempt. A manual pause of roughly 50 ms is only a
starting point. Determine the observed server order from the trace. Keep both
hits and misses, and report the number of usable trials per condition.

## Read the trace and video together

| Stage | What it measures |
| --- | --- |
| `tracker` | Changed focus, eligibility or proxy identity after the tracker pass. An absent target is logged as `null`. |
| `native-use` | Arrival of the proxy before-event, the entity hit, the viewer's current proxy, and the last completed tracker sample and its tick. |
| `probe` | Target and geometric eligibility from the server ray captured in the native Use before-event. Held-item probes use sampled admission. |
| `route` | Router activation announcement, including the resolved item ID, before the application callback. |
| `callback` | Entry to the named Pause, Quit or Lamp callback, before the React state update. |
| `particle-submit` | Changed hover, press or normalized toggle pose sent in a per-viewer emission. `delivered` means BDS accepted the complete particle batch for that view. |

Use `trial` and `seq` to join rows and establish order within a tick. On
delivery, compare the native entity with the viewer's proxy, then compare the
last tracker sample, fresh probe, route and named callback with the intended
client target. A recorded press with no `native-use` is a miss before the
router's proxy path. The absence alone cannot disambiguate client targeting,
input handling or transport. A native event with no route is a rejection or
routing failure. Record the probe and distance before attributing it. A route
to the wrong label is a misroute. An expected callback with a late or missing
screen update belongs in the visual results.

Record the first visible button highlight, counter change, Lamp label change
and Lamp thumb/track change separately where visible. A successful particle
submission only timestamps the server side. Measure press-to-visible delay as
the difference between the two client frame timestamps and report the
recording interval, input overlay or camera uncertainty, and any repeated
frames. For example, 60 fps samples at intervals of about 16.7 ms. With clean
adjacent frame bounds for two edges, the latency interval can span two frame
intervals in total. Server `tick` is nominally 50 ms at 20 TPS. Server `ms`
is the host wall clock and supports within-trace comparisons subject to clock
jumps. The trial marker correlates events but does not synchronize the client
and server clocks. Do not derive one-way network or display latency by
subtracting timestamps across them.

For each trial retain the label, intended and resolved controls, press and
first-change frame times, relevant server tick/sequence numbers, and a
classification. Keep the video or frame references with the trace.

## Verification status

The WidgetDemo host tests cover trace sequencing and deduplication, including
the last completed tracker tick on native arrival, and the existing toggle
pose tests cover its tick-by-tick motion. The Bedform-ty2k.17 native spatial
fixture passed on BDS 1.26.63.1, build 53340801, with simulated players in an
isolated session. Its simulated player ray hit the proxy, and its attempts
produced no native proxy Use event. Its direct routing, bow gestures and
restart cleanup passed. The real-client capture is deferred, so client build,
physical input, render rate, native flick outcomes and first visible frames
for the latency baseline are pending.
