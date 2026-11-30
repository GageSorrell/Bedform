# WidgetDemo client input qualification

This is the capture procedure and design record for Bedform-yur.6. Use the
[latency procedure](Latency.md) for build, connection, capture and clock
details. Record the physical edge on the same timeline as the picture, and
retain the `WIDGET_DEMO_LATENCY` rows. Begin each trial while idle and end it
after any callback or visible change. Repeat separately with keyboard and
mouse, controller, and each tested touch control layout. Record bindings and
layouts directly. The `input-context` row describes the last input mode and
selected slot at arming, which may reflect entering the command.

| Trial | Input and control | Stock-client observations to record |
| --- | --- | --- |
| `use-steady`, `use-flick` | Use with an empty hand on Pause or Quit, settled or immediately after crossing a boundary | Physical press, native Use, captured target, route, callback and first pressed style or counter change |
| `use-world-block`, `use-world-entity`, `use-air` | Use a chest, then an ordinary interactable entity outside the widget lane, then open air | World outcome, before-event and completed interaction, and any unexpected widget route |
| `bow-release`, `bow-tap` | Hold a bow with arrows on an eligible button for at least half a second, then release. Repeat with the shortest practical tap. | Local draw and release frames, raw start/release/stop and durations, owned gesture, routed release, callback and counter change |
| `bow-slot`, `bow-dimension`, `bow-miss` | Change slots during a draw, change dimension during a separate draw, then draw outside the eligible widget area | End of local draw, raw notifications, cancellation reason, counter, and ordinary bow outcome |
| `attack-air`, `attack-block`, `attack-entity`, `attack-widget` | Attack open air, a disposable block, a disposable mob, then a widget | Swing, hit or break, server hit rows, and counter. Reset ordinary targets between attempts. |

Run the widget Use cases using the current follow mode and, where enabled, the
[anchored target trial](AnchoredTargets.md). Repeat world Use with targets in
and near the approach line where possible. A world target intercepted before
its own event can only be identified by comparing the client recording, the
widget trace, and the world outcome. For the bow miss, aim safely at the
disposable world before drawing. Keep tests of local visuals separate from
authoritative behavior when the viewing perspective changes aim.

## MoLang probe

For a separate scene where the player model is visible, switch the test
player to rear third person or use a stationary second client as observer.
Enter the following command as that player after arming a trial.

```text
/playanimation @s animation.widget_demo.item_use_probe
```

The 15-second resource-pack animation applies a sideways head offset while
`query.is_using_item` is true and a vertical offset while
`query.item_in_use_duration` is positive. Record each offset independently.
Compare the local player and remote observer separately. First draw and hold
a bow as the positive control. Then repeat release, slot switch, short tap,
and empty-hand Use, reissuing the command between trials. Capture an idle
baseline before each edge. An unmoving head is interpretable only after the
positive control succeeds for that client, perspective and query. The stock
first-person bow animation is a separate visible reference for the same item
use. Widget actors evaluate MoLang on themselves, so their item queries
cannot be treated as the viewer's query results.

These queries describe an entity's item-use state and duration. A rise at
animation evaluation is a sampled item-use transition. A fall can reflect
release or cancellation, and a brief change can fall between samples.
Neither query exposes the physical Use binding or an empty-hand press ray.
Keep the probe in the demo resource pack so the player asset and production
widget actors can retain their existing controllers.
[Microsoft MoLang query reference](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions)

## Reading the evidence

- `native-use` is a widget proxy or stationary target before-event. `route`
  and `callback` are server acknowledgement. Compare those with the first
  client frame showing the server-driven pressed style or counter. A local
  item animation is predicted feedback and can occur independently of any
  widget callback.
- `item-start`, `item-release` and `item-stop` preserve native order and
  remaining charge ticks. `gesture-sample` records changes in router
  ownership at tracker cadence. `gesture-route` records routed start,
  release and cancellation. A short gesture may finish between samples.
  Count activations using `route` and `callback`, even when release and stop
  arrive together. The native bow may still perform its ordinary action.
- `entity-hit` and `block-hit` are post-hit observations. They cannot
  arbitrate the initiating click, suppress damage or resolve an air attack.
  The pinned `InputButton` values cover Jump and Sneak. Keep Attack bound
  to ordinary world gameplay and use Use for stock widget activation.
  [Microsoft InputButton](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/inputbutton)

Report the number of attempts and matches, press-to-first-change frame
intervals, server arrival-to-route/route-to-callback tick distances, and
item-start-to-release tick distances. Include event order at equal ticks,
failures, device and exact client build. Use elapsed client time only for
edges on the same client timeline. A client frame cannot be subtracted from
a BDS clock reading.

## Stock route

Ordinary Use goes through the native entity before-event and the router's
interaction-time server ray, committed target identity and admission.
Retain the following proxy and authoritative styling where anchored
coverage would interfere with ordinary Use or is unqualified. The registered
bow retains the native start/release/stop path and router-owned gesture.
Activation remains conditional on eligibility at release and cancellation
remains in force on slot/item loss, ownership loss, disconnect and dimension
change. Keep stock client feedback authoritative for empty-hand press.

## Optional Cinnabar route

The vendored client has semantic `Use` and `Attack` actions and ordered
desktop `ActionEvent` press/release records after binding and context
resolution. The published camera and ordered hand-action tests are the
starting point for pairing an edge with the ray used by its world interaction.
Use the admitted gameplay edge and its camera sample. UI ownership, focus
loss, incomplete batches, modal screens and menu transitions must suppress
or cancel prediction. Controller and touch require separate checks of edge
ordering and ray origin, including direct-touch targeting. Existing signed
server-experience input is focus-gated and reports named presses. It does
not supply a press-ray or a world-interaction transport.
[Ordered desktop input](../../../Package/Cinnabar/crates/input/src/ordered.rs)
[Camera frame boundary tests](../../../Package/Cinnabar/app/src/block_use/published_tests/ordered_mouse/frame_boundary.rs)
[Server-experience input](../../../Package/Cinnabar/docs/modding/src/reference/server-experience-input.md)

Start with opt-in, empty-hand Use on explicitly advertised widget targets.
Negotiate support on the authenticated game session using a versioned
extension. Qualify the selected client/backend pair against the checked
Windows x64 tuple first. Its BDS is 1.26.60.6, wire protocol 2225, loader
26.60.8 and SDK 26.60.6-server.16. The manifest records source alignment.
Native attachment and rendered input still require qualification.
[Cinnabar compatibility manifest](../../../Package/Cinnabar/Bedform/compatibility.json)

- The server advertises the session epoch, supported action and mode, and
  short-lived target handles bound to the viewer, dimension, committed
  layout revision and eligible coverage. The client sends a monotonically
  increasing sequence with the epoch, handle, Use edge, press-time camera
  origin and direction, plus a sample time for age checks and diagnostics.
  Resolve the player from the authenticated connection.
- The server bounds message size, rate, freshness and sequence window.
  Reject malformed or nonfinite vectors and rays outside allowed origin,
  aim, dimension and reach tolerances. Verify occlusion, exact hit coverage,
  current layout and target generation, audience, enabled state, required
  item and access/admission. Revalidate the captured control before the
  authoritative dispatch. Reject stale handles after layout, audience,
  dimension or session changes. Client predictions never commit widget state.
- Before routing, the negotiated owner handles exactly one path. When an
  eligible advertised target is selected, Cinnabar suppresses the normal
  widget entity transaction for that same physical edge and sends only
  the extension request. In that negotiated scope the server also rejects
  parallel widget proxy dispatch for the same client. During fallback the
  native path alone owns routing. Change owners only across a quiescent
  barrier, with in-flight requests expired and input released. Leave normal
  block and entity Use to the vanilla path outside advertised coverage.
- Allow retransmission only with the original epoch and sequence. Cache the
  acknowledgement and dispatch at most once. Return the sequence and an
  accepted/rejected outcome plus confirmed target on acceptance. Clear local
  pressed prediction on rejection, timeout, focus loss or disconnect. A
  rejected request cannot be replayed as a delayed native or world action.
  Keep registered bow routing and Attack out of the initial negotiation.

## Current evidence

The earlier real-client WidgetDemo session recorded repeated cancelled
proxy before-events. The recorded evidence lacks the input device and
frame clock, so it establishes native delivery and cancellation only.
See the first manual acceptance notes in Bedform-ty2k.18. The isolated
BDS fixture exercises simulated players and direct routing. Device-specific
latency values, the two MoLang channels on stock clients, and physical-input
Attack observations await the capture above.
