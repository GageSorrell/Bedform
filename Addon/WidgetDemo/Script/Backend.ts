/**
 * Demonstration-only particle backend for spatial React roots: paints committed layout items with
 * BedformCanvas widget art (nine-sliced panel frames, buttons, sliders and scrollbars) and tinted
 * fills for toggles, with per-viewer hover and press states read from the pointer tracker. Bedform's
 * own widget backend is later work; this one exists so the demonstration can show what is built so far.
 *
 * @module @sorrell/widget-demo/Script/Backend
 *
 * @file      Backend.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as BarArt from "../../../Package/Bedform/Source/Spatial/BarArt.js";
import type * as Interaction from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import * as Latency from "./Latency.js";
import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import type * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import type * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import { Emit, Fill, Flatten, Tint } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import type { Node, Placed, Pose, Rgba, Sprite, TintInput, Variables, Viewer } from
    "../../../Package/Bedform/Source/Canvas/Surface.js";
import { WidgetImages, WidgetStyle } from "../../BedformCanvas/Public/Widget.generated.js";
import { FrameAt } from "../../../Package/Bedform/Source/Canvas/Image.js";
import { FrameSprites } from "../../../Package/Bedform/Source/Canvas/Frame.js";
import type { FrameVariant } from "../../../Package/Bedform/Source/Canvas/Frame.js";
import type { ImageDescriptor } from "../../../Package/Bedform/Source/Canvas/Image.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { PanelColor } from "./Scene.js";
import { ToggleFill } from "./Keys.js";
import { WidgetSkin } from "../../BedformCanvas/Public/WidgetVisual.js";

/**
 * Layout pixels per widget-art texel. Vanilla JSON UI draws its art at one GUI pixel per texel, and
 * one layout pixel is one GUI pixel (one large-font pixel), so every skin uses one.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TexelPixels = 1 as const;

/**
 * Vanilla slider metrics in GUI pixels: `common.slider` uses a 10-pixel bar and a 10 × 16
 * `$slider_box_size` thumb.
 *
 * @category Constant
 * @since 1.0.17
 */
export const SliderMetrics = Object.freeze({
    ThumbHeight: 16,
    ThumbWidth: 10,
    TrackHeight: 10
} as const);

// White preserves the widget texture's baked RGB and alpha under Canvas particle tinting.
const WidgetTint = "#FFFFFF" as const;
const ActiveLabelTint = Tint(WidgetTint);

/**
 * Widget art names this backend paints with.
 *
 * @category Model
 * @since 1.0.0
 */
export type Art = keyof typeof WidgetImages;

/**
 * Nine-slice borders in texels: one value for every edge, or left, top, right and bottom.
 *
 * @category Model
 * @since 1.0.0
 */
export type Border = number | readonly [ number, number, number, number ];

/**
 * The hover and press state of one viewer's pointer, plus routed presses on this root.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Hover {
    readonly Active?: (control: number) => boolean;
    readonly Control?: number;
    readonly Pressed: boolean;
    readonly Track?: number;
}

/**
 * Selects the active control from this viewer's hit, restricted to the root being drawn.
 *
 * @category Getter
 * @since 1.0.5
 */
export function HoverOf(state: Pointer.State | undefined, source: Pointer.Source | undefined): Hover
{
    return state && source && state.Hit.Source === source
        ? { Control: state.Eligible ? state.Hit.Control?.Id : undefined,
            Pressed: state.Input.Use,
            Track: state.Eligible && state.Hit.Part === "track" ? state.Hit.Control?.Id : undefined }
        : { Pressed: false };
}

/**
 * Resolves the label tint for a button's rendered state.
 *
 * @category Getter
 * @since 1.0.5
 */
export function LabelColor(item: Layout.Item, layout: Layout.Result, hover: Hover): Rgba | undefined
{
    for (let parent = item.ParentId; parent !== undefined;)
    {
        const control = layout.Items.find((candidate: Layout.Item) => candidate.Id === parent);
        if (control?.Type === Kind.Toggle)
        {
            return undefined;
        }

        if (control?.Type === Kind.TabButton && control.Props.appearance === "subtle")
        {
            return Tint(TabFace(control, hover).Ink!);
        }

        if (control?.Type === Kind.Button && control.Props.Disabled !== true)
        {
            const hovered = control.Id === hover.Control;
            const bluePress = control.Props.hoverColor === "light-blue" && hover.Active?.(control.Id);
            return control.Props.variant === "purple" || hovered || bluePress ? ActiveLabelTint : undefined;
        }

        if (control?.Type === Kind.Button || control?.Type === Kind.TabButton)
        {
            return hover.Control !== undefined && control.Id === hover.Control &&
                control.Props.Disabled !== true ? ActiveLabelTint : undefined;
        }

        parent = control?.ParentId;
    }

    return undefined;
}

// The crafting screen draws its documentation and close squares with the light-theme textures.
const SubtleStyle = WidgetStyle.TabButton.Subtle.Documentation.Light;
const TabIcons: ReadonlySet<string> = new Set([ WidgetImages.RecipeBookIcon.Image.Id,
    WidgetImages.SubtleDocumentationIcon.Image.Id, WidgetImages.SubtleCloseIcon.Image.Id ]);

/**
 * One TabButton's resolved face for a viewer, including subtle fill and icon ink.
 *
 * @category Model
 * @since 1.0.26
 */
export interface TabFace {
    readonly Art?: Art;
    readonly Fill?: TintInput;
    readonly Ink?: TintInput;
}

/**
 * Resolves each button's face independently of the toolbar. Selected recipe buttons retain a
 * depressed face after release. Subtle actions use their own hover and press fills.
 *
 * @category Getter
 * @since 1.0.26
 */
export function TabFace(item: Layout.Item, hover: Hover): TabFace
{
    const disabled = item.Props.Disabled === true;
    const hovered = !disabled && hover.Control !== undefined && hover.Control === item.Id;
    const pressed = !disabled && (hover.Active?.(item.Id) ?? (hovered && hover.Pressed));
    if (item.Props.appearance === "subtle")
    {
        const state = pressed ? SubtleStyle.Pressed : hovered ? SubtleStyle.Hover : SubtleStyle.Normal;
        return { ...Tint(state.Background).alpha > 0 ? { Fill: state.Background } : {},
            Ink: state.Ink };
    }

    const selected = item.Props.Selected === true;
    const art = disabled ? "ButtonDisabled"
        : selected && hovered ? "ButtonDarkPressed"
            : selected || pressed ? "ButtonLightPressed"
                : hovered ? "ButtonLightHover" : "ButtonLightNormal";
    return { Art: art,
        Ink: disabled || selected || hovered || pressed ? "#FFFFFF" : "#242424" };
}

/**
 * The state-dependent icon ink of the TabButton containing an item, if any.
 *
 * @category Getter
 * @since 1.0.26
 */
function TabInk(item: Layout.Item, layout: Layout.Result, hover: Hover): TintInput | undefined
{
    for (let parent = item.ParentId; parent !== undefined;)
    {
        const control = layout.Items.find((candidate: Layout.Item) => candidate.Id === parent);
        if (control?.Type === Kind.TabButton)
        {
            return TabFace(control, hover).Ink;
        }

        parent = control?.ParentId;
    }

    return undefined;
}

/**
 * One View's sprites, ready to emit with that View's pose.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Group {
    readonly View: Layout.View;
    readonly Sprites: ReadonlyArray<Placed>;
}

/**
 * Backend services for pointer and routed press state, particle emission, animation timing and
 * error reporting.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Options {
    readonly Tracker: () => Pointer.Tracker | undefined;
    readonly Source: (rootId: number) => Pointer.Source | undefined;
    readonly Pressed?: Interaction.Router["Pressed"];
    readonly DepthWrite: () => boolean;
    readonly CreateVariables: () => Variables;
    readonly HasVisual?: (root: number, item: number) => boolean;
    readonly Tick: () => number;
    readonly OnError: (error: unknown) => void;
}

/**
 * Splits widget art into up to nine sprites so its border keeps its texel size at any box size.
 * An optional source height samples only the top rows of the texture.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function NineSlice(art: Art, bounds: Layout.Box, border: Border, layer: number,
    texelPixels: number = TexelPixels, sourceHeight: number = WidgetImages[art].Image.Height): Array<Sprite>
{
    const image = WidgetImages[art].Image;
    const [ left, top, right, bottom ] = typeof border === "number"
        ? [ border, border, border, border ]
        : border;
    const scale = Math.min(
        texelPixels,
        bounds.Width / Math.max(1, left + right),
        bounds.Height / Math.max(1, top + bottom)
    );
    const columns = [
        [ 0, left, bounds.X, left * scale ],
        [ left, image.Width - left - right, bounds.X + left * scale, bounds.Width - (left + right) * scale ],
        [ image.Width - right, right, bounds.X + bounds.Width - right * scale, right * scale ]
    ] as const;
    const rows = [
        [ 0, top, bounds.Y, top * scale ],
        [ top, sourceHeight - top - bottom, bounds.Y + top * scale, bounds.Height - (top + bottom) * scale ],
        [ sourceHeight - bottom, bottom, bounds.Y + bounds.Height - bottom * scale, bottom * scale ]
    ] as const;
    const sprites: Array<Sprite> = [];
    for (const [ u, width, x, w ] of columns)
    {
        for (const [ v, height, y, h ] of rows)
        {
            if (width > 0 && height > 0 && w > 0 && h > 0)
            {
                sprites.push({
                    Bounds: {
                        Height: h,
                        Width: w,
                        X: x,
                        Y: y
                    },
                    Kind: "sprite",
                    Layer: layer,
                    Particle: image.Particle,
                    Tint: WidgetTint,
                    UV: {
                        Height: height,
                        Width: width,
                        X: u,
                        Y: v
                    }
                });
            }
        }
    }

    return sprites;
}

/**
 * Draws a button face with a one-layout-pixel bevel, the vanilla one-texel border at GUI scale.
 *
 * @category Constructor
 * @since 1.0.5
 */
export function ButtonFace(art: Art, bounds: Layout.Box, layer: number): Array<Sprite>
{
    return NineSlice(art, bounds, 1, layer);
}

/**
 * One whole-texture sprite of widget art, with an optional tint over its baked colors.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Picture(art: Art, bounds: Layout.Box, layer: number, tint: TintInput = WidgetTint): Sprite
{
    const image = WidgetImages[art].Image;
    return {
        Bounds: bounds,
        Kind: "sprite",
        Layer: layer,
        Particle: image.Particle,
        Tint: tint,
        UV: {
            Height: image.Height,
            Width: image.Width,
            X: 0,
            Y: 0
        }
    };
}

// Leave room for the thumb to cover the back and its state marks at every position.
const PaintLayersPerItem = 6;
const SlideTicks = 3; // 150 ms at 20 ticks per second.
const Rebound = [ 0, 0.12, 0, 0.04, 0 ] as const;

/**
 * Tracks the last committed toggle state and the pose from which its current slide began.
 *
 * @category Model
 * @since 1.0.6
 */
interface ToggleMotion {
    readonly Target: number;
    readonly Start: number;
    readonly From: TogglePose;
}

/**
 * Normalized thumb position and amount of the on-state track color.
 *
 * @category Model
 * @since 1.0.6
 */
export interface TogglePose {
    readonly Thumb: number;
    readonly Track: number;
}

/**
 * Samples an accelerating slide followed by two inward rebounds at the destination edge.
 *
 * @category Getter
 * @since 1.0.6
 */
function ToggleAt(motion: ToggleMotion, tick: number): TogglePose
{
    const elapsed = tick - motion.Start;
    const progress = Math.min(1, elapsed / SlideTicks);
    const { From, Target } = motion;
    if (progress < 1)
    {
        return { Thumb: From.Thumb + (Target - From.Thumb) * progress ** 2,
            Track: From.Track + (Target - From.Track) * progress };
    }

    const rebound = Rebound[elapsed - SlideTicks] ?? 0;
    return { Thumb: Target + (Target === 1 ? -rebound : rebound) * Math.abs(Target - From.Thumb),
        Track: Target };
}

const TrackColors = [ Tint("#808184"), Tint("#39732D") ] as const;
const TrackRimColors = [ Tint("#A0A1A4"), Tint("#65964E") ] as const;
const TrackMarkColors = [ Tint("#393A3C"), Tint("#E6F2DE") ] as const;

/**
 * Interpolates opaque colors for both Canvas particle materials.
 *
 * @category Mapping
 * @since 1.0.6
 */
function Mix(from: Rgba, to: Rgba, amount: number): Rgba
{
    return { alpha: 1,
        blue: from.blue + (to.blue - from.blue) * amount,
        green: from.green + (to.green - from.green) * amount,
        red: from.red + (to.red - from.red) * amount };
}

/**
 * Paints the stationary back and its state marks beneath the raised, sliding thumb.
 *
 * @category Constructor
 * @since 1.0.6
 */
function Toggle(item: Layout.Item, active: boolean, layer: number, pose?: TogglePose): Array<Sprite>
{
    const { X, Y, Width, Height } = item.Bounds;
    const scale = Math.min(1, Width / 30, Height / 16);
    if (scale <= 0)
    {
        return [];
    }

    const checked = Number(item.Props.Checked === true);
    const thumb = 15 * (pose?.Thumb ?? checked);
    const track = pose?.Track ?? checked;
    const left = X + Math.min(3, (Width - 30 * scale) / 2);
    const top = Y + (Height - 16 * scale) / 2;
    const sprites: Array<Sprite> = [];
    const draw = (x: number, y: number, width: number, height: number, tint: TintInput,
        offset: number): void =>
    {
        sprites.push({ ...Fill({
            Height: height * scale,
            Width: width * scale,
            X: left + x * scale,
            Y: top + y * scale
        }, tint, { Layer: layer + offset }),
        Particle: ToggleFill });
    };

    const face = Mix(...TrackColors, track);
    const rim = Mix(...TrackRimColors, track);
    draw(0, 2, 30, 14, "#242424", 0);
    draw(1, 3, 28, 12, face, 1);
    draw(1, 3, 28, 1, rim, 2);
    draw(1, 14, 28, 1, rim, 2);
    draw(1, 4, 1, 10, rim, 2);
    draw(28, 4, 1, 10, rim, 2);
    if (track > 0)
    {
        draw(7, 6, 1, 6, Mix(face, TrackMarkColors[1], track), 2);
    }

    if (track < 1)
    {
        const mark = Mix(face, TrackMarkColors[0], 1 - track);
        draw(21, 6, 3, 1, mark, 2);
        draw(21, 11, 3, 1, mark, 2);
        draw(20, 7, 1, 4, mark, 2);
        draw(24, 7, 1, 4, mark, 2);
    }

    draw(thumb, 0, 15, 16, active ? "#1E1E1F" : "#242424", 3);
    draw(thumb + 1, 1, 13, 14, active ? "#E6E8EB" : "#F0F1F2", 4);
    draw(thumb + 2, 2, 11, 10, active ? "#B1B2B5" : "#C6C8CA", 5);
    draw(thumb + 1, 13, 13, 2, active ? "#58585A" : "#696D71", 5);
    return sprites;
}

/**
 * The committed boxes of a slider's three layers.
 *
 * @category Model
 * @since 1.0.15
 */
interface SliderLayout {
    readonly Track: Layout.Box;
    readonly Progress: Layout.Box;
    readonly Thumb: Layout.Box;
}

/**
 * Lays out a slider's track, progress and thumb from its controlled value.
 *
 * @category Converting
 * @since 1.0.15
 */
function SliderBoxes(item: Layout.Item): SliderLayout
{
    const minimum = (item.Props.Min as number | undefined) ?? 0;
    const maximum = (item.Props.Max as number | undefined) ?? 1;
    const value = item.Props.Value as number;
    const fraction = maximum > minimum
        ? Math.min(1, Math.max(0, (value - minimum) / (maximum - minimum)))
        : 0;
    const box = item.Content;
    const { ThumbHeight, ThumbWidth, TrackHeight } = SliderMetrics;
    const track = {
        Height: TrackHeight,
        Width: box.Width,
        X: box.X,
        Y: box.Y + (box.Height - TrackHeight) / 2
    };
    return { Progress: { ...track,
        Width: Math.max(2, track.Width * fraction) },
    Thumb: {
        Height: ThumbHeight,
        Width: ThumbWidth,
        X: box.X + (box.Width - ThumbWidth) * fraction,
        Y: box.Y + (box.Height - ThumbHeight) / 2
    },
    Track: track };
}

/**
 * Paints a slider's track, progress and thumb from its controlled value.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Slider(item: Layout.Item, hovered: boolean, layer: number): Array<Sprite>
{
    const { Progress, Thumb, Track } = SliderBoxes(item);
    return [
        ...NineSlice(hovered ? "SliderTrackHover" : "SliderTrack", Track, 1, layer),
        ...NineSlice(hovered ? "SliderProgressHover" : "SliderProgress", Progress, 1, layer + 1),
        ...NineSlice(hovered ? "SliderThumbHover" : "SliderThumb", Thumb, 2, layer + 2)
    ];
}

/**
 * Paints a ScrollView's gutter and a thumb sized by its viewport-to-content ratio.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Scrollbar(item: Layout.Item, layer: number, hovered: boolean): Array<Sprite>
{
    return (SkinParts(item) ?? []).flatMap((part: SkinPart, index: number) =>
    {
        const art = hovered ? part.Hover : part.Normal ?? part.Hover;
        const [ x, y ] = WidgetSkin[art].Border;
        return NineSlice(art, part.Box, [ x, y, x, y ], layer + index);
    });
}

/**
 * One nine-slice layer of an entity-backed widget: its committed box, the art shown in each state,
 * and its border in layout pixels along X and Y. A missing Normal art hides the layer at rest.
 *
 * @category Model
 * @since 1.0.15
 */
export interface SkinPart {
    readonly Box: Layout.Box;
    readonly Border: readonly [ number, number ];
    readonly Normal?: SkinArt;
    readonly Hover: SkinArt;
    readonly Pressed: SkinArt;
    readonly Disabled?: SkinArt;
}

const GrayButton = { Disabled: "ButtonDisabled",
    Hover: "ButtonLightHover",
    Normal: "ButtonLightNormal",
    Pressed: "ButtonLightPressed" } as const;
const BlueHoverButton = { ...GrayButton,
    Hover: "ButtonBlueHover",
    Pressed: "ButtonBluePressed" } as const;
const PurpleButton = { ...GrayButton,
    Hover: "ButtonPurpleHover",
    Normal: "ButtonPurpleNormal",
    Pressed: "ButtonPurplePressed" } as const;

/**
 * Widget art that the Canvas skin actor preloads.
 *
 * @category Model
 * @since 1.0.15
 */
export type SkinArt = keyof typeof WidgetSkin & Art;

/**
 * Converts a texel border to layout pixels using NineSlice's scale, so actors match particle art.
 *
 * @category Converting
 * @since 1.0.15
 */
function BorderOf(box: Layout.Box, border: readonly [ number, number ], texelPixels: number = TexelPixels):
readonly [ number, number ]
{
    const scale = Math.min(texelPixels, box.Width / Math.max(1, 2 * border[0]),
        box.Height / Math.max(1, 2 * border[1]));
    return [ border[0] * scale, border[1] * scale ];
}

/**
 * The inset box where Paint draws a recipe TabButton's art, or undefined when the tab is too small.
 *
 * @category Converting
 * @since 1.0.34
 */
function TabArtBox(item: Layout.Item): Layout.Box | undefined
{
    const { X, Y, Width, Height } = item.Bounds;
    return Width > 4 && Height > 8 ? { Height: Height - 8,
        Width: Width - 4,
        X: X + 2,
        Y: Y + 3 } : undefined;
}

/**
 * Describes a TabButton's face as one skin layer, matching TabFace for every state. A subtle action
 * is transparent at rest and shows its flat hover or press background. A selected recipe tab rests
 * depressed and darkens under hover.
 *
 * @category Converting
 * @since 1.0.34
 */
function TabParts(item: Layout.Item): ReadonlyArray<SkinPart> | undefined
{
    if (item.Props.appearance === "subtle")
    {
        return [ { Border: [ 0, 0 ],
            Box: item.Bounds,
            Hover: "SubtleTabHover",
            Pressed: "SubtleTabPressed" } ];
    }

    const box = TabArtBox(item);
    if (!box)
    {
        return undefined;
    }

    if (item.Props.Disabled === true)
    {
        return [ { Border: [ 0, 0 ],
            Box: box,
            Disabled: "ButtonDisabled",
            Hover: "ButtonDisabled",
            Normal: "ButtonDisabled",
            Pressed: "ButtonDisabled" } ];
    }

    const selected = item.Props.Selected === true;
    return [ { Border: BorderOf(box, [ 1, 1 ]),
        Box: box,
        Hover: selected ? "ButtonDarkPressed" : "ButtonLightHover",
        Normal: selected ? "ButtonLightPressed" : "ButtonLightNormal",
        Pressed: selected ? "ButtonDarkPressed" : "ButtonLightPressed" } ];
}

/**
 * Describes the nine-slice layers that draw a Button, TabButton, Slider or ScrollView scrollbar, back
 * to front, exactly as Paint draws them with particles. Returns undefined for other kinds, for a
 * ScrollView without a shown track and for a recipe TabButton too small for its art. A hover-only
 * scrollbar and a subtle TabButton are hidden at rest.
 *
 * @category Converting
 * @since 1.0.15
 */
export function SkinParts(item: Layout.Item): ReadonlyArray<SkinPart> | undefined
{
    switch (item.Type)
    {
        case Kind.TabButton:
            return TabParts(item);
        case Kind.Button:
            return [ item.Props.Disabled === true
                ? { Border: [ 0, 0 ],
                    Box: item.Bounds,
                    Disabled: "ButtonDisabled",
                    Hover: "ButtonDisabled",
                    Normal: "ButtonDisabled",
                    Pressed: "ButtonDisabled" }
                : { Border: BorderOf(item.Bounds, [ 1, 1 ]),
                    Box: item.Bounds,
                    ...(item.Props.variant === "purple" ? PurpleButton
                        : item.Props.hoverColor === "light-blue" ? BlueHoverButton : GrayButton) } ];
        case Kind.Slider:
        {
            const { Progress, Thumb, Track } = SliderBoxes(item);
            const part = (box: Layout.Box, border: number, normal: SkinArt, hover: SkinArt): SkinPart => ({
                Border: BorderOf(box, [ border, border ]),
                Box: box,
                Disabled: normal,
                Hover: hover,
                Normal: normal,
                Pressed: hover });
            return [ part(Track, 1, "SliderTrack", "SliderTrackHover"),
                part(Progress, 1, "SliderProgress", "SliderProgressHover"),
                part(Thumb, 2, "SliderThumb", "SliderThumbHover") ];
        }

        case Kind.ScrollView:
        {
            const bar = item.Scrollbar;
            if (!bar || item.Hidden)
            {
                return undefined;
            }

            const rest = item.Props.scrollbarVisibility === "hover";
            const horizontal = item.Props.Orientation === "horizontal";
            const part = (box: Layout.Box, art: SkinArt, hover: SkinArt = art): SkinPart => ({
                Border: BorderOf(box, WidgetSkin[art].Border),
                Box: box,
                Disabled: rest ? undefined : art,
                Hover: hover,
                ...rest ? {} : { Normal: art },
                Pressed: hover });
            return [ part(bar.Rail, "ScrollGutter"),
                horizontal ? part(bar.Thumb, "ScrollThumbHorizontal", "ScrollThumbHorizontalHover")
                    : part(bar.Thumb, "ScrollThumb", "ScrollThumbHover"),
                ...(bar.Start && bar.End
                    ? [ part(bar.Start, horizontal ? "ScrollArrowLeft" : "ScrollArrowUp"),
                        part(bar.End, horizontal ? "ScrollArrowRight" : "ScrollArrowDown") ]
                    : []) ];
        }

        default:
            return undefined;
    }
}

/**
 * Converts a committed layout into clipped sprites per View for one viewer's hover state. Pure: the
 * scrollbar callback decides per item whether a scrollbar is shown, and the optional toggle pose
 * supplies the current animation frame. Items with a live visual actor skip particle paint.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Paint(layout: Layout.Result, hover: Hover, scrollbar: (item: Layout.Item) => boolean,
    togglePose?: (item: Layout.Item) => TogglePose | undefined, hasVisual?: (item: number) => boolean,
    elapsedTicks: number = 0):
ReadonlyArray<Group>
{
    const views = new Map(layout.Views.map((view: Layout.View) => [ view.Id, view ] as const));
    const items = new Map(layout.Items.map((item: Layout.Item) => [ item.Id, item ] as const));
    const groups = new Map<number, Array<Placed>>();
    for (const item of layout.Items)
    {
        const actor = hasVisual?.(item.Id);
        if (item.Hidden || (actor && item.Type !== Kind.ScrollView))
        {
            continue;
        }

        const layer = item.Depth / (views.get(item.ViewId)!.LayerDepth / PaintLayersPerItem);
        const hovered = hover.Control === item.Id;
        const disabled = item.Props.Disabled === true;
        const sprites: Array<Node> = [];
        switch (item.Type)
        {
            case Kind.Bar:
                if (item.Props.BackgroundColor !== undefined)
                {
                    sprites.push(Fill(item.Bounds, item.Props.BackgroundColor as TintInput,
                        { Layer: layer }));
                }

                sprites.push(...BarArt.Paint(item.Bounds, {
                    Kind: item.Props.Kind as BarArt.BarKind,
                    Layer: layer + 1,
                    Maximum: item.Props.Maximum as number,
                    Tint: item.Props.Color as TintInput,
                    Value: item.Props.Value as number
                }));
                break;
            case Kind.TabButton:
            {
                const face = TabFace(item, hover);
                if (face.Art)
                {
                    const bounds = TabArtBox(item);
                    if (bounds && disabled)
                    {
                        sprites.push(Picture(face.Art, bounds, layer));
                    }
                    else if (bounds)
                    {
                        sprites.push(...ButtonFace(face.Art, bounds, layer));
                    }
                }
                else if (face.Fill)
                {
                    sprites.push(Fill(item.Bounds, face.Fill, { Layer: layer }));
                }

                break;
            }

            case Kind.Tabs:
            {
                const parent = items.get(item.ParentId!);
                const frame = parent?.Type === Kind.Content ? items.get(parent.ParentId!) : parent;
                if (frame)
                {
                    // Extend the backing behind the two cut corner rows of the frame.
                    const spacing = views.get(item.ViewId)!.LayerDepth / PaintLayersPerItem;
                    const border = WidgetStyle.TabButton.Recipe.Border;
                    const height = frame.Bounds.Y + 2 - item.Bounds.Y;
                    const visible = { ...item.Bounds,
                        Height: Math.min(item.Bounds.Height, Math.max(0, height)) };
                    sprites.push(...NineSlice("RecipeTabNormal", visible, [ border, border, border, 0 ],
                        frame.Depth / spacing - 1, TexelPixels, 7));
                }

                break;
            }

            case Kind.FramedPanel:
            case Kind.TitledPanel:
            {
                const variant = item.Props.Variant as FrameVariant | undefined;
                const interior = item.Type === Kind.TitledPanel && variant === "loading"
                    ? false : item.Props.BackgroundColor as TintInput | undefined;
                sprites.push(...FrameSprites(variant, item.Bounds, { Interior: interior,
                    Layer: layer }));
                break;
            }

            case Kind.Button:
                if (disabled)
                {
                    sprites.push(Picture("ButtonDisabled", item.Bounds, layer));
                }
                else
                {
                    const pressed = hover.Active?.(item.Id) ?? (hovered && hover.Pressed);
                    const [ face ] = SkinParts(item)!;
                    const art = pressed ? face.Pressed : hovered ? face.Hover : face.Normal!;
                    sprites.push(...ButtonFace(art, item.Bounds, layer));
                }

                break;
            case Kind.Toggle:
                sprites.push(...Toggle(item, !disabled && (hovered || hover.Active?.(item.Id) === true),
                    layer, togglePose?.(item)));
                break;

            case Kind.Slider:
                sprites.push(...Slider(item, hovered, layer));
                break;
            case Kind.Image:
            {
                const image = item.Props.Source as ImageDescriptor;
                const { U, V, Width, Height } = FrameAt(image, elapsedTicks);
                // Explicit color wins. Toolbar icon masks otherwise take their button's state ink.
                const tint = (item.Props.Color as TintInput | undefined) ??
                    (TabIcons.has(image.Id) ? TabInk(item, layout, hover) : undefined);
                sprites.push({ Bounds: item.Bounds,
                    Kind: "sprite",
                    Layer: layer,
                    Particle: image.Particle,
                    ...tint === undefined ? {} : { Tint: tint },
                    UV: { Height,
                        Width,
                        X: U,
                        Y: V } });
                break;
            }

            case Kind.ScrollView:
                if (item.Props.BackgroundColor !== undefined)
                {
                    const color = item.Props.BackgroundColor as TintInput;
                    sprites.push(Fill(item.Bounds, color, { Layer: layer }));
                }

                if (item.Scrollbar && scrollbar(item) &&
                    (!actor || (item.Props.scrollbarVisibility === "hover" && hover.Track !== item.Id)))
                {
                    const scale = views.get(item.ViewId)!.LayerDepth / PaintLayersPerItem;
                    sprites.push(...Scrollbar(item, item.Scrollbar.Depth / scale,
                        hover.Track === item.Id || hover.Active?.(item.Id) === true));
                }

                break;
            default:
                if (item.Props.BackgroundColor !== undefined && item.Type !== Kind.Text &&
                    (item.Type !== Kind.Panel || item.Props.BackgroundColor !== PanelColor))
                {
                    sprites.push(Fill(item.Bounds, item.Props.BackgroundColor as TintInput,
                        { Layer: layer }));
                }
        }

        const placed = groups.get(item.ViewId) ?? [];
        for (const sprite of sprites)
        {
            placed.push(...Flatten(sprite, item.Clip));
        }

        groups.set(item.ViewId, placed);
    }

    return layout.Views.map((view: Layout.View) => Object.freeze({
        Sprites: Object.freeze(groups.get(view.Id) ?? []),
        View: view
    }));
}

/**
 * The Canvas pose of a View: its origin, scale and right/up directions, with layers spaced by its
 * committed depths toward its +Z front. Each item interval has room for its own layered artwork.
 *
 * @category Converting
 * @since 1.0.0
 */
export function PoseOf(view: Layout.View, depthWrite: boolean = false): Pose
{
    const origin = Layout.Project(view, {
        X: 0,
        Y: 0
    });
    const right = Layout.Project(view, {
        X: view.PixelsPerBlock,
        Y: 0
    });
    const up = Layout.Project(view, {
        X: 0,
        Y: -view.PixelsPerBlock
    });
    return {
        DepthWrite: depthWrite,
        LayerDepth: view.LayerDepth / PaintLayersPerItem,
        Orientation: {
            Right: {
                x: right.x - origin.x,
                y: right.y - origin.y,
                z: right.z - origin.z
            },
            Up: {
                x: up.x - origin.x,
                y: up.y - origin.y,
                z: up.z - origin.z
            }
        },
        Position: origin,
        Scale: 1 / view.PixelsPerBlock
    };
}

/**
 * Creates the per-viewer particle surface factory. Each viewer's surface repaints every tick, so
 * hover, press, hover-scrollbar state and toggle motion are private to that viewer.
 *
 * @category Factory
 * @since 1.0.0
 */
export function Create(options: Options): Renderer.SurfaceFactory
{
    return {
        Create: (context: Renderer.SurfaceContext): Renderer.Surface =>
        {
            let frame: Renderer.SurfaceFrame | undefined;
            let active = true;
            const reported = new Set<string>();
            let toggles = new Map<number, ToggleMotion>();
            const viewer = context.Viewer as unknown as Viewer;
            return {
                Commit: (next: Renderer.SurfaceFrame): void =>
                {
                    frame = next;
                    const tick = options.Tick();
                    const motions = new Map<number, ToggleMotion>();
                    for (const item of next.Layout?.Items ?? [])
                    {
                        if (item.Type !== Kind.Toggle || item.Hidden)
                        {
                            continue;
                        }

                        const target = Number(item.Props.Checked === true);
                        const previous = toggles.get(item.Id);
                        const settled = { Thumb: target,
                            Track: target };
                        motions.set(item.Id, previous?.Target === target ? previous : {
                            From: previous ? ToggleAt(previous, tick) : settled,
                            Start: tick,
                            Target: target
                        });
                    }

                    toggles = motions;
                },
                Dispose: (): void =>
                {
                    active = false;
                    frame = undefined;
                    toggles.clear();
                },
                Update: (): void =>
                {
                    if (!active || !frame?.Layout)
                    {
                        return;
                    }

                    const tracker = options.Tracker();
                    const source = options.Source(context.RootId);
                    const hover: Hover = {
                        ...HoverOf(tracker?.Get(viewer.id), source),
                        Active: (id: number): boolean => source !== undefined &&
                            options.Pressed?.(source, id).includes(viewer.id) === true
                    };
                    const shown = (item: Layout.Item): boolean => tracker && source
                        ? tracker.ScrollbarVisible(viewer.id, source, item)
                        : ![ "hidden", "hover" ].includes(item.Props.scrollbarVisibility as string);
                    const tick = options.Tick();
                    const pose = (item: Layout.Item): TogglePose => ToggleAt(toggles.get(item.Id)!, tick);
                    const hasVisual = (item: number): boolean =>
                        options.HasVisual?.(context.RootId, item) === true;
                    for (const group of Paint(frame.Layout, hover, shown, pose, hasVisual, tick))
                    {
                        const report = Emit({
                            Content: group.Sprites,
                            CreateVariables: options.CreateVariables,
                            Dimension: group.View.Dimension,
                            Pose: PoseOf(group.View, options.DepthWrite()),
                            Viewers: [ viewer ]
                        });
                        if (Latency.Active(viewer.id))
                        {
                            const view = group.View.Id;
                            const controls = frame.Layout.Items.filter((item: Layout.Item) =>
                                item.ViewId === view && !item.Hidden && !hasVisual(item.Id));
                            const active = controls.filter((item: Layout.Item) => hover.Active?.(item.Id))
                                .map((item: Layout.Item) => item.Id);
                            const hovered = controls.find((item: Layout.Item) => item.Id === hover.Control);
                            Latency.Paint(viewer.id, `${context.RootId}/${view}`, {
                                active,
                                delivered: report.Viewers.includes(viewer.id) && report.Dropped === 0,
                                hover: hovered?.Id ?? null,
                                pointerPressed: hovered !== undefined && hover.Pressed,
                                root: context.RootId,
                                toggles: controls.filter((item: Layout.Item) => toggles.has(item.Id))
                                    .map((item: Layout.Item) => ({ item: item.Id,
                                        ...pose(item) })),
                                view
                            });
                        }

                        for (const error of report.Errors)
                        {
                            if (!reported.has(error.message))
                            {
                                reported.add(error.message);
                                options.OnError(error);
                            }
                        }
                    }
                }
            };
        }
    };
}

/**
 * Combines surface factories so every viewer lease drives each backend.
 *
 * @category Factory
 * @since 1.0.0
 */
export function Combine(...factories: Array<Renderer.SurfaceFactory>): Renderer.SurfaceFactory
{
    return {
        Create: (context: Renderer.SurfaceContext): Renderer.Surface =>
        {
            const surfaces = factories.map((factory: Renderer.SurfaceFactory) => factory.Create(context));
            const each = (action: (surface: Renderer.Surface) => void): void =>
            {
                const errors: Array<unknown> = [];
                for (const surface of surfaces)
                {
                    try
                    {
                        action(surface);
                    }
                    catch (error)
                    {
                        errors.push(error);
                    }
                }

                if (errors.length)
                {
                    throw new AggregateError(errors, "A combined widget surface failed.");
                }
            };

            return {
                Commit: (frame: Renderer.SurfaceFrame): void => each((surface: Renderer.Surface) =>
                    surface.Commit(frame)),
                Dispose: (): void => each((surface: Renderer.Surface) => surface.Dispose()),
                Update: (): void => each((surface: Renderer.Surface) => surface.Update())
            };
        }
    };
}
