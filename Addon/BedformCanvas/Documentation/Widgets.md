# Widget artwork and actor assets

`Tool/WidgetArt.mts` is the single generator for the non-glyph spatial widget
artwork and presentation actors delivered by `ty2k.6`. It reads checked-in
`Assets/Widget/Input.json`, never the client or network during normal generation.
Refresh references explicitly with `npm run widget:art:capture`, regenerate with
`npm run widget:art`, and validate with `npm run check` in `bedform-canvas`.

`Public/Widget.generated.ts` exports the frozen `WidgetImages`, `WidgetEntity`
and `WidgetStyle` records. Each image includes a standard Canvas image descriptor,
the source texture identity and unmodified source nine-slice metadata where present.
These are asset contracts, not a second React implementation or a component backend.
Imports create no actors, subscriptions, displays, timers, Ink services or VM.

## Reference and state inventory

The captured target is Minecraft for Windows **1.26.6501.0**. Input records contain
decoded RGBA, dimensions, PNG SHA-256 identities, texture metadata, and the relevant
pause, disconnect, button-template, HUD, common-control, inventory, furnace and
progress-screen JSON definitions.
The attachment skeleton comes from `models/entity.brarchive/armor_stand.geo.json`;
the generator removes every cube while preserving attachment bone names and pivots.

| Family | Sprite contracts |
| --- | --- |
| Slots | Normal, hover, disabled, disabled-hover and selected overlay |
| Buttons | Light, dark and Realms purple normal, hover and pressed; light-blue hover and pressed; disabled; separate light/dark border sprites |
| Tabs | Recipe tab normal, hover, selected and selected-hover; light/dark recipe button states; crafting/furnace toggles |
| Subtle tab actions | Light/dark documentation and close icons, each normal/hover/pressed; derived white documentation and close ink masks |
| Scrolling and controls | Rail, gutter and thumb; square 5-texel arrow masks in all four orientations (see the note below); slider track/progress/thumb states and disabled thumb; toggle on/off and hover |
| Callouts | Five distinct original white masks and light/dark accent palettes for Note, Tip, Important, Warning and Caution |
| Dividers and panel interiors | Light/dark dividers and panel fills; crafting/furnace/loading fill tokens; dark inner fill at alpha 128 |
| Rounded frames | Crafting/furnace share the opaque dialog artwork. The loading frame uses the hollow dialog artwork and a translucent control fill. |
| HUD | Empty/full/half health, hunger and armor; air full/empty/pop; experience and boss-health empty/full tracks |

There are **100 sprites**, each with a camera-facing, oriented and depth-writing oriented particle definition
using the existing Canvas particle serializer. Glyph pages, glyph particles and the
plain rectangle particle remain with their existing owners. No PUA cells are added.
The five callout masks and square arrows are original MIT drawings, not captured
Minecraft or GitHub icon assets. Each arrow skin has a two-texel nine-slice border,
because the six-texel skin cell samples only a 2×2 grid of a zero-border image. A
4-pixel arrow (the scrollbar's thumb width) therefore shows the mask's four 2×2
corner bands, rows and columns 0, 1, 3 and 4. The middle row and column repeat a
neighbor and appear only when an arrow is drawn larger. Colored sprites retain their original RGBA and
should normally use white tint; white masks accept arbitrary tint through the existing
surface API, whose omitted tint remains dark gray `#4D4D4D`. Baked font-page ink is
unaffected. Sprite alpha multiplies the supplied tint alpha.

The two requested button appearances share an actual native reference in this client:
`pause.pause_button_template` and `disconnect.menu_button_template` both inherit
`common_buttons.light_text_button`. The captured pause template uses
`["100%", 28]`, and the captured disconnect template uses `[128, 26]` and
anchors at the top center of its screen. Spatial Button exposes these size defaults
as `pause` and `raised`, with positioning supplied by the parent layout. Both share the light
normal, hover, pressed and disabled artwork and its source slicing. WidgetDemo
passes each committed rectangle to the same nine-slice visual actor for local
camera hover, with per-viewer particle rendering where the actor cannot be used.
Dark-theme variants use the corresponding native dark button assets.
Disabled and normal states can legitimately share individual icons; disabled alpha,
selected borders and control event semantics belong to the rendering component.

`WidgetStyle.TabButton` records the crafting-screen geometry and state colors used by
Bedform's `TabButton`. `Recipe` is the recipe-book top tab (`crafting.top_tab@common_tabs.tab_top`):
a 25-pixel slot whose `100% + 4px` content makes the tab 27 pixels high, overlapping its
panel by 4, with a centered 17-pixel icon and the four-pixel `TabTop*` nine-slice. `Subtle`
is the toolbar's 15-by-15 documentation (`common.help_button`) and close
(`common.light_close_button`) squares. Each captured state is exactly one flat background and
nine ink texels, so the generator splits it: the background and ink colors of every family,
theme and state go into `WidgetStyle.TabButton.Subtle`, and the shared ink placement becomes
the white `SubtleDocumentationIcon` and `SubtleCloseIcon` masks at their source position.
Recomposing background, mask and ink reproduces every captured texel, which the tests check.
The two families disagree by one gray step (`#AEAEAE` against `#949494`) on light hover and
dark pressed backgrounds; both are recorded. Neither reference defines a locked texture, and
the recipe tab's locked images are its normal ones.

Keep borders separate where the client's template does so. Preserve the captured
`nineslice_size` and `base_size`: for example recipe-tab borders are four pixels and
the scroll thumb uses `[1, 2, 1, 2]`. Sample with nearest filtering, retain corner
texels, and stretch only the indicated centers/edges. This asset delivery preserves
source pixels and metadata; it does not implement a second slicing algorithm.
Classic crafting and furnace both resolve `common.common_panel` to
`textures/ui/dialog_background_opaque`, a 16 × 16 black-outlined frame with
cut corners, a white upper-left bevel, a dark lower-right bevel and a solid
`#C6C6C6` center. The four-pixel borders stay fixed.
The world progress panel selects `textures/ui/dialog_background_hollow_3`.
Its 18 × 33 texture has left/top/right/bottom slices of 8/23/8/8 texels.
The transparent well shows the `textures/ui/control` fill (`#090909`) at 80%
opacity. The tests compare the shared `bedform/Canvas/Frame` compositor with
the captured reference texels at minimum and larger sizes.

Mojang source textures and the stripped attachment skeleton retain their upstream
ownership; `textures/bedform_canvas/widget/NOTICE-Mojang.txt` accompanies them in the
resource pack. Original masks and flat fills are MIT. `AssetProvenance.md` ships in
both packs, and the packed-content tests compare every generated resource byte.

## Actor contract and limits

`WidgetEntity` identifies `InteractionProxy`, `ItemHolder` and `MobAnchor`. Each has
a tiny query hitbox, disabled physical collision and gravity, disabled pushing,
damage immunity, no AI, pickup behavior, attack, rider, spawn rule or nonempty loot
table, and a client geometry containing **no cubes**. They remain stationary until
explicitly moved. The item holder enables attachment rendering on the stripped
armor-stand skeleton, with equipment drop chances disabled and a private one-slot
inventory. In BDS 1.26.63.1 this custom actor does not expose the Script API
`minecraft:equippable` component. The native fixture verifies mainhand replacement
using `replaceitem` followed by a `hasitem` selector. The spatial inventory
surface uses that command to equip one unit. `MobAnchor` is an inert
presentation support actor; it does not clone arbitrary gameplay mobs or start AI.

The transient holder has a default-hidden client scale and attachment-bone
scale. The spatial inventory surface overrides visibility for one viewer after
equipping the holder. A shared root creates a lease for each admitted viewer.
Effective hiding of the held render path is a two-client acceptance check
under `ty2k.18`. This override affects presentation. Native equipment remains
world state. `MobAnchor` audience qualification belongs to `ty2k.23`.

The holder animation composes inverse flat-palm and full-cube hand transforms
with the inventory projection. The Bedrock reference math is in
`Package/Cinnabar/crates/render-model/src/equipment/display.rs` and
`Package/Cinnabar/crates/assets/src/gui_item.rs`. The 16-pixel reference face uses
a 16-pixel square sprite or a 10-pixel cube edge at the reference 30° pitch and
45° yaw. World lighting and perspective still apply. Plain custom icons use
the flat path. Separate item render offsets, attachables and special block
inventory meshes require their own transforms.

`Test/Native/Widgets.mts` extends the existing fixed-path Canvas native fixture. It
checks native actor creation, stationary/damage behavior, nearby-item retention,
player movement through the proxies, equipment replacement and safe removal; it also
exercises native particle emission for every sprite with omitted tint, explicit dark
gray, non-palette RGB and RGBA. The runner keeps
`Addon/BedformCanvas/dist/bds-runtime/bedrock_server.exe`, an isolated world and the
existing three-process restart/unmodified-artifact checks. See `dist/native.results.json`
for the measured engine, resource hashes and `WidgetAssets` step. Real-client
appearance, inventory poses and actor privacy are not established by these server tests.
The [saved native result](WidgetsNative.results.json) records the successful three-process
run, including safe holder removal and forced death, for this asset revision.

`Test/Native/SpatialWidgets.mts` also exercises the inventory surface on BDS.
The two-process result in `dist/native-spatial-widgets.results.json` records
single-unit vanilla and custom equipment, native maximum validation, private
and shared server leases, quantity and View changes, failed equipment
rollback, disconnect and dimension cleanup, and restart cleanup for an
equipped holder.
