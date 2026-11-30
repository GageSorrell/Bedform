/**
 * Demonstration-only particle backend for spatial React roots: paints committed layout items with
 * BedformCanvas widget art (nine-sliced buttons, sliders and scrollbars) and tinted fills for toggles,
 * with per-viewer hover and press states read from the pointer tracker. Bedform's own widget backend
 * is later work; this one exists so the demonstration can show what is built so far.
 *
 * @module @sorrell/widget-demo/Script/Backend
 *
 * @file      Backend.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import type * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import type * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import { Emit, Fill, Flatten, Tint } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import type { Placed, Pose, Rgba, Sprite, TintInput, Variables, Viewer } from
    "../../../Package/Bedform/Source/Canvas/Surface.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { PanelColor } from "./Scene.js";
import { WidgetImages } from "../../BedformCanvas/Public/Widget.generated.js";

/**
 * Default layout pixels per widget-art texel for the slider and scrollbar skins.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TexelPixels = 2 as const;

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
 * The hover and press state of one viewer's pointer on this root.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Hover {
    readonly Control?: number;
    readonly Pressed: boolean;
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
            Pressed: state.Input.Use }
        : { Pressed: false };
}

/**
 * Gives labels the white tint used on the green button skin.
 *
 * @category Getter
 * @since 1.0.5
 */
export function LabelColor(item: Layout.Item, layout: Layout.Result, hover: Hover): Rgba | undefined
{
    if (hover.Control === undefined)
    {
        return undefined;
    }

    for (let parent = item.ParentId; parent !== undefined;)
    {
        const control = layout.Items.find((candidate: Layout.Item) => candidate.Id === parent);
        if (control?.Type === Kind.Toggle)
        {
            return undefined;
        }

        if (control?.Type === Kind.Button || control?.Type === Kind.TabButton)
        {
            return control.Id === hover.Control && control.Props.Disabled !== true
                ? ActiveLabelTint : undefined;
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
 * Backend services: the pointer tracker (if started), the pointer source of each root, whether to
 * spawn depth-writing particle variants, Molang maps and error reporting.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Options {
    readonly Tracker: () => Pointer.Tracker | undefined;
    readonly Source: (rootId: number) => Pointer.Source | undefined;
    readonly DepthWrite: () => boolean;
    readonly CreateVariables: () => Variables;
    readonly OnError: (error: unknown) => void;
}

/**
 * Splits widget art into up to nine sprites so its border keeps its texel size at any box size.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function NineSlice(art: Art, bounds: Layout.Box, border: Border, layer: number,
    texelPixels: number = TexelPixels): Array<Sprite>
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
        [ top, image.Height - top - bottom, bounds.Y + top * scale, bounds.Height - (top + bottom) * scale ],
        [ image.Height - bottom, bottom, bounds.Y + bounds.Height - bottom * scale, bottom * scale ]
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
 * Draws a button face with a half-layout-pixel bevel, matching one fine-font pixel.
 *
 * @category Constructor
 * @since 1.0.5
 */
export function ButtonFace(art: Art, bounds: Layout.Box, layer: number): Array<Sprite>
{
    return NineSlice(art, bounds, 1, layer, 0.5);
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

// Fit the control's three paint planes between its committed depth and the next overlapping item.
const PaintLayersPerItem = 3;

/**
 * Paints a two-part switch with a raised thumb and one baseline for both halves.
 *
 * @category Constructor
 * @since 1.0.5
 */
function Toggle(item: Layout.Item, hovered: boolean, layer: number): Array<Sprite>
{
    const { X, Y, Width, Height } = item.Bounds;
    const scale = Math.min(1, Width / 30, Height / 16);
    if (scale <= 0)
    {
        return [];
    }

    const checked = item.Props.Checked === true;
    const active = hovered && item.Props.Disabled !== true;
    const thumb = checked ? 15 : 0;
    const track = 15 - thumb;
    const left = X + Math.min(3, (Width - 30 * scale) / 2);
    const top = Y + (Height - 16 * scale) / 2;
    const sprites: Array<Sprite> = [];
    const draw = (x: number, y: number, width: number, height: number, tint: TintInput,
        offset: number): void =>
    {
        sprites.push(Fill({
            Height: height * scale,
            Width: width * scale,
            X: left + x * scale,
            Y: top + y * scale
        }, tint, { Layer: layer + offset }));
    };

    const outline = active ? "#F2F2F2" : "#242424";
    draw(track, 2, 15, 14, outline, 0);
    draw(thumb, 0, 15, 16, outline, 0);
    draw(track + 1, 3, 13, 12, checked ? "#39732D" : "#808184", 1);
    draw(thumb + 1, 1, 13, 14, active ? "#E2E5E1" : "#C6C8CA", 1);
    draw(track + 1, 3, 13, 1, checked ? "#65964E" : "#A0A1A4", 2);
    draw(thumb + 1, 1, 13, 1, "#F0F1F2", 2);
    draw(thumb + 1, 13, 13, 2, "#696D71", 2);
    if (checked)
    {
        draw(track + 7, 6, 1, 6, "#E6F2DE", 2);
    }
    else
    {
        const mark = "#393A3C";
        draw(track + 6, 6, 3, 1, mark, 2);
        draw(track + 6, 11, 3, 1, mark, 2);
        draw(track + 5, 7, 1, 4, mark, 2);
        draw(track + 9, 7, 1, 4, mark, 2);
    }

    return sprites;
}

/**
 * Paints a slider's track, progress and thumb from its controlled value.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Slider(item: Layout.Item, hovered: boolean, layer: number): Array<Sprite>
{
    const minimum = (item.Props.Min as number | undefined) ?? 0;
    const maximum = (item.Props.Max as number | undefined) ?? 1;
    const value = item.Props.Value as number;
    const fraction = maximum > minimum
        ? Math.min(1, Math.max(0, (value - minimum) / (maximum - minimum)))
        : 0;
    const box = item.Content;
    const track = {
        Height: 6,
        Width: box.Width,
        X: box.X,
        Y: box.Y + box.Height / 2 - 3
    };
    const thumb = 12;
    return [
        ...NineSlice(hovered ? "SliderTrackHover" : "SliderTrack", track, 1, layer),
        ...NineSlice(hovered ? "SliderProgressHover" : "SliderProgress", { ...track,
            Width: Math.max(2, track.Width * fraction) }, 1, layer + 1),
        ...NineSlice(hovered ? "SliderThumbHover" : "SliderThumb", {
            Height: thumb,
            Width: thumb,
            X: box.X + (box.Width - thumb) * fraction,
            Y: box.Y + box.Height / 2 - thumb / 2
        }, 2, layer + 2)
    ];
}

/**
 * Paints a ScrollView's gutter and a thumb sized by its viewport-to-content ratio.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Scrollbar(layout: Layout.Result, byId: ReadonlyMap<number, Layout.Item>, item: Layout.Item,
    layer: number): Array<Sprite>
{
    const track = item.Track!;
    let bottom = item.Content.Y;
    for (const other of layout.Items)
    {
        for (let parent = other.ParentId; parent !== undefined; parent = byId.get(parent)?.ParentId)
        {
            if (parent === item.Id)
            {
                bottom = Math.max(bottom, other.Bounds.Y + other.Bounds.Height);
                break;
            }
        }
    }

    const scroll = item.Scroll?.Y ?? 0;
    const extent = Math.max(item.Content.Height, bottom - item.Content.Y + scroll);
    const height = Math.max(8, track.Height * item.Content.Height / extent);
    const travel = Math.max(0, extent - item.Content.Height);
    return [
        ...NineSlice("ScrollGutter", track, 1, layer),
        ...NineSlice("ScrollThumb", {
            Height: height,
            Width: track.Width,
            X: track.X,
            Y: track.Y + (travel ? (track.Height - height) * scroll / travel : 0)
        }, [ 1, 2, 1, 2 ], layer + 1)
    ];
}

/**
 * Converts a committed layout into clipped sprites per View for one viewer's hover state. Pure: the
 * scrollbar callback decides per item whether a scrollbar is shown.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Paint(layout: Layout.Result, hover: Hover, scrollbar: (item: Layout.Item) => boolean):
ReadonlyArray<Group>
{
    const byId = new Map(layout.Items.map((item: Layout.Item) => [ item.Id, item ] as const));
    const views = new Map(layout.Views.map((view: Layout.View) => [ view.Id, view ] as const));
    const groups = new Map<number, Array<Placed>>();
    for (const item of layout.Items)
    {
        if (item.Hidden)
        {
            continue;
        }

        const layer = item.Depth / (views.get(item.ViewId)!.LayerDepth / PaintLayersPerItem);
        const hovered = hover.Control === item.Id;
        const disabled = item.Props.Disabled === true;
        const sprites: Array<Sprite> = [];
        switch (item.Type)
        {
            case Kind.Button:
            case Kind.TabButton:
                if (disabled)
                {
                    sprites.push(Picture("ButtonDisabled", item.Bounds, layer));
                }
                else
                {
                    const art = hovered ? hover.Pressed ? "ButtonLightPressed" : "ButtonLightHover"
                        : "ButtonLightNormal";
                    sprites.push(...ButtonFace(art, item.Bounds, layer));
                }

                break;
            case Kind.Toggle:
                sprites.push(...Toggle(item, hovered, layer));
                break;

            case Kind.Slider:
                sprites.push(...Slider(item, hovered, layer));
                break;
            case Kind.ScrollView:
                if (item.Track && scrollbar(item))
                {
                    sprites.push(...Scrollbar(layout, byId, item, layer));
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
 * hover, press and hover-scrollbar state are private to that viewer.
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
            const viewer = context.Viewer as unknown as Viewer;
            return {
                Commit: (next: Renderer.SurfaceFrame): void =>
                {
                    frame = next;
                },
                Dispose: (): void =>
                {
                    active = false;
                    frame = undefined;
                },
                Update: (): void =>
                {
                    if (!active || !frame?.Layout)
                    {
                        return;
                    }

                    const tracker = options.Tracker();
                    const source = options.Source(context.RootId);
                    const hover = HoverOf(tracker?.Get(viewer.id), source);
                    const shown = (item: Layout.Item): boolean => tracker && source
                        ? tracker.ScrollbarVisible(viewer.id, source, item)
                        : item.Props.scrollbarVisibility !== "hidden";
                    for (const group of Paint(frame.Layout, hover, shown))
                    {
                        const report = Emit({
                            Content: group.Sprites,
                            CreateVariables: options.CreateVariables,
                            Dimension: group.View.Dimension,
                            Pose: PoseOf(group.View, options.DepthWrite()),
                            Viewers: [ viewer ]
                        });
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
