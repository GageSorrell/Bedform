# Spatial components and committed layout

Import components from `bedform/Spatial/Components` and geometry operations from
`bedform/Spatial/Layout`. They are also exposed as `Spatial.Components` and
`Spatial.Layout`. They use the single `bedform/Spatial/React` client; imports
start no runtime, timers, native actors or display. Automatic JSX uses
`jsxImportSource: "bedform/Spatial/React"`.

```tsx
import { View, TitledPanel, Row, Button, Text } from "bedform/Spatial/Components";

const application = <View Dimension="minecraft:overworld" Width={160}
    Transform={{ position: { x: 0, y: 64, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }}>
    <TitledPanel Title={<Text>Controls</Text>} Width={160}>
        <Row Gap={4} Align="center">
            <Button><Text>Open</Text></Button>
            <Text>Ready <Text Color="#55FF55">now</Text></Text>
        </Row>
    </TitledPanel>
</View>;
root.Render(application);
```

The [runtime](spatial-runtime.md) requires an injected surface backend. The
components provide typed descriptors and layout for controls, images, inventory
slots, mobs, callouts, bars and framed panels. The surface consumes committed geometry
and descriptors to draw textures and actors. Layout retains `OnActivate`, the
other interaction callbacks and controlled values for the
[interaction router](spatial-interaction.md).

## Component catalog

All names below are available as named imports from `bedform/Spatial/Components`.

| Components | Committed contract |
| --- | --- |
| `View`, `Panel`, `Row`, `Column`, `InputScope` | World-space views, flow containers and inherited input policies. |
| `Text`, `Image` | Measured text lines and a leaf that accepts a generated Canvas image descriptor. Font selection and native presentation limits are described in [Spatial text](spatial-text.md). |
| `Slot`, `ItemStack` | An empty slot or one resolved stack. A stack is a leaf with an item ID and optional quantity. Quantities above one generate a bottom-right text count. |
| `ScrollView` | Controlled offsets, rectangular viewport clips and track geometry. See scrollbar behavior below. |
| `Button`, `Toggle`, `Slider` | Button accepts reactive `appearance="pause"` (default) or `appearance="raised"`. Pause is 28 layout pixels high with container or content width. Raised follows the disconnect screen's 128 × 26 template. Explicit dimensions take precedence. Toggle and slider values are controlled. Use `Text` for labels. |
| `Mob` | A leaf with a mob type ID and presentation bounds. The component exposes no imperative ref. An injected backend that spawns world entities must account for their world visibility. Renderer audience leases alone cannot make a native actor private. |
| `Callout`, `Divider` | `Kind` accepts `Note`, `Tip`, `Important`, `Warning` or `Caution`. A custom `Heading` is a Text element. A divider is a leaf with `Orientation="horizontal"` (default) or `Orientation="vertical"`. |
| `Bar` | Controlled `Value` and `Maximum`. Supported `Kind` values are `health`, `hunger`, `experience`, `armor`, `air` and `boss`. The injected surface draws the HUD-style presentation. |
| `ThemeProvider` | Reactive light/dark palette and layout defaults, with nested token overrides. |
| `FramedPanel`, `TitledPanel`, `Tabs`, `TabButton` | Top-level frame descriptors, a centered Text title and an optional above-frame strip of recipe and subtle tabs. |

The categorized legacy-computing and Mojangles `bedform/Spatial/Glyph` components
are pending in `ty2k.28`. The canonical Terminal component and Nerd Fonts families are
deferred integrations (`ty2k.27` and `ty2k.29`).

## Coordinates and flow

Each `View` defines a dimension and rigid quaternion transform. Local X points
right and Y points down. `PixelsPerBlock` defaults to 36 and `LayerDepth` to
0.03 world blocks. Finite nonzero quaternions are normalized; no yaw-only
restriction applies. `Project` and `Unproject` use the committed pose. Callers
must use an item's resolved `Depth` as its projection depth. The shared Canvas
depth policy orders boxes by `Layer` then tree paint order and separates overlapping
boxes by at least `LayerDepth` along local positive Z. Disjoint boxes retain their
layer plane; hidden and clipped-away boxes do not push visible boxes forward.
`LayerDepth` must be positive and finite. `Unproject` preserves the same local
hit coordinates after the normal offset, and `HitTest` keeps the same paint order.

`Width`/`Height` accept nonnegative pixels or `"auto"` (also the omitted default).
Content sizes include padding; minima constrain both explicit and natural sizes.
Padding is a number or `{ Top, Right, Bottom, Left }`, with omitted sides zero.
`Row` flows horizontally; `Column`, `View` and `Panel` flow vertically unless
`Panel.Direction` selects a row. `Gap` separates flow children. `Align` selects
start/center/end/stretch on the cross axis; stretch applies to automatic sizes.
`Justify` selects start/center/end/space-between on the main axis. `Grow` divides
positive remaining space proportionally, without implicit shrinking. Content can
overflow an explicitly small box.

Relative `X`/`Y` offsets preserve the child's original flow space. Absolute
children use the padded content origin and contribute no natural flow size.
`Layer` adds to inherited depth and controls hit order. `Visible={false}` and
React's hidden host state hide descendants. No arbitrary ancestor clipping is
introduced. `ScrollView` provides clamped nonnegative offsets, content viewport
rectangles and their intersected clips for both presentation and hit testing.
For overflowing content, `scrollbarVisibility="always"` (default) supplies a track,
`"hidden"` omits it, and `"hover"` lets the pointer tracker report visibility on
hover or while a gesture holds the bar. An invisible hover track remains targetable.
`Item.Track` describes the pointer strip. `Item.Scrollbar` supplies the rail,
thumb, optional arrow boxes and scrollbar paint depth. Horizontal orientation
flows children in a row by default. `Direction` can override the flow.
`Item.ScrollRange` caps controlled `ScrollX` and `ScrollY` independently.

Set `Arrows` to reserve a square at each end of the strip. The squares match the
thumb's cross-axis thickness. Arrows are omitted when the viewport cannot fit
both squares and a positive rail. The thumb uses the viewport-to-content ratio
and a minimum of eight layout pixels, capped at the rail length. A rail with no
thumb travel still maps an aimed position directly to the scrollable range.
A viewport with no overflow on its selected axis has no track.

Pass `Item.Clip` to `Canvas.Surface.Flatten` to crop particle fills, images and
glyph sprites, including their UVs. Native text lines and their private-use
glyphs are omitted when a clip edge cuts through the line. `ScrollView` rejects
`ItemStack` and `Mob` descendants because those native actors cannot be cropped
to the viewport.

See [pointer targeting](spatial-pointer.md) and [interaction routing](spatial-interaction.md).

`InputScope` contributes no visual box or flow gap. Its item requirements and
access policies accumulate with those on ancestors; pointer settings inherit
with nearer overrides. [Access control](spatial-access.md) applies the policies.
`Pointer.Visible={false}` hides the pointer line without hiding targets.
`Pointer.MaxDistance` and the reactive `Pointer.Color` callback are described in
[pointer targeting](spatial-pointer.md).

## Text and child contracts

All external display text is a `Text` child, including control labels. Text
accepts scalar content and nested `Text`; nested runs can change `Color` and
repeat equal `Font`, `Fallback` and `FallbackScope` settings. Other nested layout
or text-setting changes are errors, including alignment, visibility and
access/pointer policy overrides: an inline run has no independent box or target.
Layout retains inline color ranges and
code-point-safe line boundaries (range indices use UTF-16), measured with the
shared Minecraft font tables. `Measure` can override line widths. The
[text surface](spatial-text.md) encodes color runs, enforces native byte limits
and places each line from this layout. Font fallback/substitution and physical
client calibration remain separate qualification work.

Containers exclude strings and numbers from their child types, including arrays.
`Slot` admits no child or one `ItemStack`. `ItemStack`, `Image`, `Mob`, `Divider`
and future glyph props are leaves. `Title` and custom callout `Heading` are
explicit Text element slots, rather than string labels. Tabs admit TabButtons.
These restrictions are checked again after composite/fragment reconciliation,
including descendant-only state updates. Invalid frames are withheld and the
nearest component guard throws through an ordinary React error boundary.

JSX erases an element's precise component/prop identity. Types cannot reliably
reject a `Panel` passed where a `Text`/`ItemStack` element is expected, a composite
that resolves to the wrong host, or forbidden ancestry through providers. Runtime
checks are authoritative. React drops empty strings, booleans and null output;
the host cannot inspect scalar output it never receives. Direct container
children and fragments are additionally checked before that normalization.

## Frames, tabs and themes

`FramedPanel` and `TitledPanel` must be top-level visual children of `View`.
Fragments, providers, function components and nonvisual InputScopes may intervene;
they never erase a visual ancestor. Initial renders and reactive ancestry changes
are checked. Frames use theme padding/minima; titled panels add a centered Text
title and a padded dark translucent content region. Their height accommodates the
title/content minimum. Rounded screen geometry and native artwork remain separate.

`Tabs` attaches above its frame's upper-right edge. `Inset` moves it left and
`Overlap` moves it down. Attachments do not enlarge normal flow. A strip wider
than its available frame width is hidden, including every hit target. `TabButton`
retains caller-controlled `Selected`, `Disabled`, `OnActivate` and recipe/subtle
appearance; selecting one never mutates its siblings.

```tsx
import { useState } from "bedform/Spatial/React";
import { Tabs, TabButton, Text, ThemeProvider, TitledPanel, View } from "bedform/Spatial/Components";

function RecipePanel({ showHelp, close }: { showHelp: () => void; close: () => void }) {
    const [recipesOpen, setRecipesOpen] = useState(false);
    return <View Dimension="minecraft:overworld" Width={200}>
        <ThemeProvider theme="light">
            <TitledPanel Width={200} Title={<Text>Crafting</Text>}>
                <Tabs>
                    <TabButton Selected={recipesOpen}
                        OnActivate={() => setRecipesOpen(open => !open)}>
                        <Text>Recipes</Text>
                    </TabButton>
                    <TabButton appearance="subtle" OnActivate={showHelp}><Text>?</Text></TabButton>
                    <TabButton appearance="subtle" OnActivate={close}><Text>×</Text></TabButton>
                </Tabs>
                <Text>{recipesOpen ? "Recipes" : "Inventory"}</Text>
            </TitledPanel>
        </ThemeProvider>
    </View>;
}
```

`ThemeProvider` supplies reactive light/dark Minecraft-style palette and layout
tokens, with nested partial overrides. An omitted theme inherits its parent;
explicit component colors and dimensions override defaults. `Theme.Dark` and
`Theme.Light` are frozen defaults. These logical tokens do not certify a match
to native Minecraft screen assets.

## Surface and verification

The [text surface](spatial-text.md) consumes the same encoded per-line layout,
including nested colors, native byte wrapping and measured alignment. Partially
clipped Text lines are omitted from both text drawing and text hit-testing.

`Root.Layout` and `SurfaceFrame.Layout` reference the same frozen result for each
valid commit: View poses/extents, item bounds/content, layers, text lines/runs,
policies and scroll clips. `HitTest` returns visible rectangles front-to-back
using layer then paint order and half-open edges. It retains access-denied or
disabled-policy surfaces so the later pointer layer can preserve occlusion.
It does not perform world raycasting or permission decisions. Nested opaque
consumer prop objects follow the runtime's shallow snapshot contract.

```sh
npm run test:spatial-layout --workspace bedform
```

Tests cover flow properties, arbitrary orientation, clipping, reactive metadata,
themes, titles/tabs, resolved child/ancestry failures and error boundaries. The
independently installed archive compiles positive/negative consumers and executes
both automatic JSX modes in a restricted host without native/Node/browser imports.
These are source/host/package checks. Native BDS rendering, texture fidelity,
physical-client input, visibility and Switch acceptance remain unverified.
