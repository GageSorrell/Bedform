/**
 * Viewer-scoped TextPrimitive surfaces for spatial text and raster images.
 *
 * @module bedform/Spatial/Text
 *
 * @file      Text.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "./Layout.js";
import type * as Surface from "./Internal/Surface.js";
import { DefaultTint, Tint } from "../Canvas/Surface.js";
import { Estimate, type Grid, Rasterize } from "./Internal/RasterGrid.js";
import type { ImageProps, Vector } from "./ComponentTypes.js";
import { InternalProp, Kind } from "./Internal/ComponentKind.js";
import { Canvas } from "./Internal/TextMetrics.generated.js";
import type { Raster } from "./Internal/RasterSource.js";
import type { Rgba } from "../Canvas/Color.js";
import { SelectFrame } from "./Internal/RasterAnimation.js";
import { TextFont } from "./ComponentTypes.js";
import { Tiles } from "./Internal/RasterText.js";
import type { Viewer } from "./Renderer.js";
import { WithAssets } from "../Canvas/Dependency.js";

/**
 * Fonts selectable by Text.
 *
 * @category Constant
 * @since 1.0.0
 */
export { TextFont };

let LegacyStandIns: ReadonlyMap<string, string> | undefined;

/**
 * Opts into the Canvas stand-ins for supported Symbols for Legacy Computing characters. Other
 * characters keep their original identity. The stand-ins use dark gray baked ink.
 *
 * @category Converting
 * @since 1.0.0
 */
export function ToLegacyGlyphs(text: string): string
{
    if (!LegacyStandIns)
    {
        const standIns = new Map<string, string>();
        for (const [ index, source ] of [ ...Canvas.LegacySources ].entries())
        {
            if (source !== "\u0000")
            {
                standIns.set(source, String.fromCodePoint(Canvas.First + index));
            }
        }

        LegacyStandIns = standIns;
    }

    return [ ...text ].map((character: string) => LegacyStandIns!.get(character) ?? character).join("");
}

/**
 * Approximate blocks per large-font pixel at native scale one, measured from the Windows client.
 *
 * @category Constant
 * @since 1.0.0
 */
export const BlocksPerLargePixel = 0.0266 as const;

/**
 * Vertical distance from the layout line top to the native anchor, in layout pixels.
 *
 * @category Constant
 * @since 1.0.0
 */
const LineAnchorOffset = {
    [TextFont.Legacy]: 2.5,
    [TextFont.Mojangles]: 0.5,
    [TextFont.Ten]: 6
} as const;

/**
 * Native location always includes a dimension, preventing cross-dimension text leakage.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Location extends Vector {
    readonly dimension: unknown;
}

/**
 * TextPrimitive's presentation ABI, injected explicitly without importing a native module.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface Primitive {
    visibleTo: Array<Viewer>;
    useRotation: boolean;
    rotation: Vector;
    scale: number;
    color: Rgba;
    backgroundColorOverride: Rgba;
    depthTest: boolean;
    textBackfaceVisible: boolean;
    backfaceVisible: boolean;
    readonly setText: (value: string) => void;
    readonly setLocation: (location: Location) => void;
    readonly remove: () => void;
}

/**
 * Explicit native adapters. CreateText returns an unregistered primitive; AddText registers it only
 * after its private audience, depth and face flags are set. Dimension resolves native identities.
 * ResolveColor optionally overrides the outer color per viewer. It is read during updates and
 * returning undefined restores the committed color. Baked Ten glyphs retain their own color.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Configuration {
    readonly CreateText: (location: Location, text: string) => Primitive;
    readonly AddText: (text: Primitive, dimension: unknown) => void;
    readonly Dimension: (id: string) => unknown;
    readonly ResolveColor?: (
        item: Layout.Item, layout: Layout.Result, context: Surface.Context
    ) => Rgba | undefined;
}

/**
 * One retained line and its placement resend deadline, advanced by the surface's runtime ticks.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
interface Entry {
    readonly Primitive: Primitive;
    readonly Release: () => void;
    Value: string;
    Location: Location;
    Resend: number;
    Scale: number;
    Signature: string;
    Color: Rgba;
    ResolveColor?: () => Rgba;
}

/**
 * The renderer's measured line type.
 *
 * @category Model
 * @since 1.0.0
 */
type Line = Layout.TextLayout["Lines"][number];

/**
 * The latest sampled grid and rolling resolution update budget for an Image.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
interface ImageState {
    Changes: Array<number>;
    Preview: boolean;
    Resolution: number;
    Retry?: number;
    Delay: number;
    Source?: Raster;
    Started: number;
    Frame?: number;
    Key?: string;
    Grid?: Grid;
}

/**
 * Changes an estimate at most twice per ten ticks. Further requests coalesce and back off.
 *
 * @category Updating
 * @since 1.0.0
 */
function UpdateResolution(state: ImageState, requested: number, tick: number): void
{
    if (state.Resolution === requested)
    {
        state.Retry = undefined;
        return;
    }

    if (state.Retry !== undefined && tick < state.Retry)
    {
        return;
    }

    state.Changes = state.Changes.filter((changed: number): boolean => tick - changed < 10);
    if (state.Changes.length >= 2)
    {
        state.Delay = Math.min(40, state.Delay * 2);
        state.Retry = tick + state.Delay;
        return;
    }

    if (state.Changes.length === 0 && state.Retry === undefined)
    {
        state.Delay = 5;
    }

    state.Changes.push(tick);
    state.Resolution = requested;
    state.Retry = undefined;
}

/**
 * Native text shared by normal text lines and raster tiles.
 *
 * @category Model
 * @since 1.0.0
 */
interface Drawing {
    readonly Item: Layout.Item;
    readonly Point: Layout.Point;
    readonly Scale: number;
    readonly Text: string;
    readonly ResolveColor: () => Rgba;
}

/**
 * Native placement shared by all glyphs in a view for one commit.
 *
 * @category Model
 * @since 1.0.0
 */
interface ViewPlacement {
    readonly Dimension: unknown;
    readonly Rotation: Vector;
    readonly Signature: string;
}

/**
 * Converts the View's rigid plane to TextPrimitive Euler angles. The native readable face is local
 * -Z, so +F describes the direction looking into the View from its +Z side.
 *
 * @category Converting
 * @since 1.0.0
 */
function Rotation(view: Layout.View): Vector
{
    const origin = Layout.Project(view, { X: 0,
        Y: 0 });
    const point = Layout.Project(view, { X: 0,
        Y: 0 }, 1);
    const normal = { x: point.x - origin.x,
        y: point.y - origin.y,
        z: point.z - origin.z };
    const upPoint = Layout.Project(view, { X: 0,
        Y: -view.PixelsPerBlock });
    const up = { x: upPoint.x - origin.x,
        y: upPoint.y - origin.y,
        z: upPoint.z - origin.z };
    const horizontal = Math.hypot(normal.x, normal.z);
    const yaw = horizontal > 1e-12 ? Math.atan2(-normal.x, -normal.z) : 0;
    const right = { x: Math.cos(yaw),
        z: -Math.sin(yaw) };
    const pitch = Math.atan2(normal.y, horizontal);
    const planeUp = { x: Math.sin(yaw) * Math.sin(pitch),
        y: Math.cos(pitch),
        z: Math.cos(yaw) * Math.sin(pitch) };
    const degrees = yaw * 180 / Math.PI;
    return { x: pitch * 180 / Math.PI,
        y: degrees <= -180 ? 180 : degrees,
        z: Math.atan2(up.x * right.x + up.z * right.z,
            up.x * planeUp.x + up.y * planeUp.y + up.z * planeUp.z) * 180 / Math.PI };
}

/**
 * Creates an inert TextPrimitive surface for Text and runtime Image. Each outer Text
 * emits one private primitive per fully visible visual line. Partial viewport lines are omitted.
 * Lines with compatible ink fade. Baked or formatted ink and native stack labels switch at midpoint.
 *
 * @category Factory
 * @since 1.0.0
 */
export function CreateSurface(configuration: Configuration): Surface.Factory
{
    WithAssets(configuration);
    return {
        Create: (context: Surface.Context): Surface.Surface =>
        {
            const entries = new Map<string, Entry>();
            const images = new Map<number, ImageState>();
            let latest: Surface.Frame | undefined;
            let retryAt = Infinity;
            let active = true;
            let tick = 0;
            const dispose = (): void =>
            {
                active = false;
                const errors: Array<unknown> = [];
                for (const entry of entries.values())
                {
                    try
                    {
                        entry.Release();
                    }
                    catch (error)
                    {
                        errors.push(error);
                    }
                }

                entries.clear();
                images.clear();
                latest = undefined;
                if (errors.length)
                {
                    throw new AggregateError(errors, "Text surface cleanup failed.");
                }
            };

            const commit = (frame: Surface.Frame): void =>
            {
                if (!active)
                {
                    return;
                }

                latest = frame;
                retryAt = Infinity;
                const now = context.System.currentTick ?? tick;
                const layout = frame.Layout;
                if (!layout)
                {
                    for (const entry of entries.values())
                    {
                        entry.Release();
                    }

                    entries.clear();
                    images.clear();
                    return;
                }

                const views = new Map(layout.Views.map((view: Layout.View) => [ view.Id, view ] as const));
                const items = new Map(layout.Items.map((item: Layout.Item) => [ item.Id, item ] as const));
                const visible = new Map<string, Drawing>();
                const counts = new Map<number, number>();
                const present = new Set<number>();
                for (const item of layout.Items)
                {
                    if (item.Hidden || item.Type !== Kind.Image)
                    {
                        continue;
                    }

                    present.add(item.Id);
                    const bounds = item.Clip ? Layout.Intersect(item.Content, item.Clip) : item.Content;
                    if (bounds.Width > 0 && bounds.Height > 0)
                    {
                        counts.set(item.ViewId, (counts.get(item.ViewId) ?? 0) + 1);
                    }
                }

                for (const item of layout.Items)
                {
                    if (item.Hidden)
                    {
                        continue;
                    }

                    const raster = item.Type === Kind.Image
                        ? item.Props[InternalProp.Raster] as Raster | undefined : undefined;
                    if (raster)
                    {
                        const preview = item.Props[InternalProp.RasterPreview] as number | undefined;
                        const imageProps = item.Props as unknown as ImageProps;
                        const props: ImageProps = preview === undefined ? imageProps : { ...imageProps,
                            Dither: false,
                            PixelSize: undefined,
                            Resolution: preview };
                        const view = views.get(item.ViewId)!;
                        const requested = Estimate(raster, item.Content, props, view.PixelsPerBlock,
                            counts.get(item.ViewId) ?? 1);
                        let state = images.get(item.Id);
                        if (!state || state.Preview !== (preview !== undefined))
                        {
                            state = { Changes: [],
                                Delay: 5,
                                Preview: preview !== undefined,
                                Resolution: requested,
                                Started: now };
                            images.set(item.Id, state);
                        }

                        if (state.Source !== raster)
                        {
                            state.Started = now;
                        }

                        const animation = preview === undefined ? raster.Animation : undefined;
                        const frame = animation && SelectFrame(animation, state.Started, now);
                        UpdateResolution(state, requested, now);
                        retryAt = Math.min(retryAt, state.Retry ?? Infinity, frame?.NextTick ?? Infinity);
                        const edge = Math.max(item.Content.Width, item.Content.Height) || 1;
                        const normalized = { Height: item.Content.Height / edge,
                            Width: item.Content.Width / edge,
                            X: 0,
                            Y: 0 };
                        const key = JSON.stringify([ normalized.Width, normalized.Height,
                            props.ObjectFit, props.Colors, props.Dither, state.Resolution ]);
                        if (state.Source !== raster || state.Key !== key || state.Frame !== frame?.Index)
                        {
                            const current = animation && frame ? { ...raster,
                                Pixels: animation.Frames[frame.Index] } : raster;
                            state.Grid = Rasterize(current, normalized, props, state.Resolution);
                            state.Frame = frame?.Index;
                            state.Key = key;
                            state.Source = raster;
                        }

                        if (state.Grid && (item.Motion?.Opacity ?? 1) > 0)
                        {
                            for (const tile of Tiles(state.Grid, item, edge))
                            {
                                visible.set(`${item.Id}:${tile.Key}`, { Item: item,
                                    Point: { X: tile.X,
                                        Y: tile.Y },
                                    ResolveColor: (): Rgba => tile.Color,
                                    Scale: tile.Scale,
                                    Text: tile.Text });
                            }
                        }
                    }

                    if (!item.Text)
                    {
                        continue;
                    }

                    const stack = item.Type === Kind.StackCount ? items.get(item.ParentId!) : undefined;
                    if (stack && !Layout.NativeModelVisible(stack))
                    {
                        continue;
                    }

                    item.Text.Lines.forEach((line: Line, index: number): void =>
                    {
                        const compatible = !stack && line.Font !== TextFont.Ten &&
                            !/§[^r]|[\uE000-\uF8FF]/iu.test(line.Encoded);
                        const opacity = compatible ? item.Motion?.Opacity ?? 1
                            : Number(Layout.NativePhaseVisible(item.Motion));
                        if (opacity > 0 && Layout.TextLineVisible(item, line))
                        {
                            const anchor = Math.floor(line.PaddedWidth / 2) - line.PrefixWidth;
                            const color = line.Font === TextFont.Ten
                                ? DefaultTint : Tint(item.Props.Color as Parameters<typeof Tint>[0]);
                            const resolveColor = (): Rgba =>
                            {
                                const tint = (line.Font !== TextFont.Ten
                                    ? configuration.ResolveColor?.(item, layout, context)
                                    : undefined) ?? color;
                                return opacity === 1 ? tint : { ...tint,
                                    alpha: tint.alpha * opacity };
                            };

                            visible.set(`${item.Id}:${index}`, { Item: item,
                                Point: { X: item.Content.X + line.X + anchor,
                                    Y: item.Content.Y + line.Y + LineAnchorOffset[line.Font] },
                                ResolveColor: resolveColor,
                                Scale: 1,
                                Text: line.Encoded });
                        }
                    });
                }

                for (const id of images.keys())
                {
                    if (!present.has(id))
                    {
                        images.delete(id);
                    }
                }

                for (const [ key, entry ] of entries)
                {
                    if (!visible.has(key))
                    {
                        entry.Release();
                        entries.delete(key);
                    }
                }

                const placements = new Map<number, ViewPlacement>();
                for (const [ key, drawing ] of visible)
                {
                    if (!active)
                    {
                        return;
                    }

                    const { Item: item, Point: point, ResolveColor: resolveColor, Text: value } = drawing;
                    const view = views.get(item.ViewId)!;
                    let placement = placements.get(view.Id);
                    if (!placement)
                    {
                        const rotation = Rotation(view);
                        placement = { Dimension: configuration.Dimension(view.Dimension),
                            Rotation: rotation,
                            Signature: JSON.stringify([ view.Dimension, rotation, view.PixelsPerBlock ]) };
                        placements.set(view.Id, placement);
                    }

                    const { Dimension: dimension, Rotation: rotation, Signature: signature } = placement;
                    const location = { ...Layout.Project(view, point, item.Depth),
                        dimension };
                    const scale = drawing.Scale / (view.PixelsPerBlock * BlocksPerLargePixel);
                    let entry = entries.get(key);
                    if (entry && entry.Signature !== signature)
                    {
                        entry.Release();
                        entries.delete(key);
                        entry = undefined;
                    }

                    if (!entry)
                    {
                        const primitive = configuration.CreateText(location, value);
                        if (!active)
                        {
                            primitive.remove();
                            return;
                        }

                        let release: () => void;
                        try
                        {
                            release = context.Own((): void => primitive.remove());
                        }
                        catch (error)
                        {
                            primitive.remove();
                            throw error;
                        }

                        const initialColor = resolveColor();
                        entry = { Color: initialColor,
                            Location: location,
                            Primitive: primitive,
                            Release: release,
                            Resend: (context.System.currentTick ?? tick) + 5,
                            Scale: scale,
                            Signature: signature,
                            Value: value };
                        entries.set(key, entry);
                        primitive.visibleTo = [ context.Viewer ];
                        primitive.useRotation = true;
                        primitive.rotation = rotation;
                        primitive.scale = scale;
                        primitive.color = initialColor;
                        primitive.backgroundColorOverride = { alpha: 0,
                            blue: 0,
                            green: 0,
                            red: 0 };
                        primitive.depthTest = true;
                        primitive.backfaceVisible = false;
                        primitive.textBackfaceVisible = false;
                        if (active)
                        {
                            configuration.AddText(primitive, dimension);
                        }
                    }
                    else
                    {
                        const previous = entry.Location;
                        if (previous.x !== location.x || previous.y !== location.y ||
                            previous.z !== location.z)
                        {
                            entry.Primitive.setLocation(location);
                            entry.Location = location;
                            entry.Resend = now + 5;
                        }

                        if (entry.Scale !== scale)
                        {
                            entry.Primitive.scale = scale;
                            entry.Scale = scale;
                            entry.Resend = now + 5;
                        }

                        if (entry.Value !== value)
                        {
                            entry.Primitive.setText(value);
                            entry.Value = value;
                            entry.Resend = Infinity;
                        }
                    }

                    entry.ResolveColor = resolveColor;
                }
            };

            return {
                Commit: commit,
                Dispose: dispose,
                Update: (): void =>
                {
                    if (!active)
                    {
                        return;
                    }

                    tick++;
                    if (latest && (context.System.currentTick ?? tick) >= retryAt)
                    {
                        commit(latest);
                    }

                    for (const entry of entries.values())
                    {
                        const color = entry.ResolveColor?.();
                        if (color && (color.red !== entry.Color.red || color.green !== entry.Color.green ||
                            color.blue !== entry.Color.blue || color.alpha !== entry.Color.alpha))
                        {
                            entry.Primitive.color = color;
                            // Resend to refresh the native line after a visual-state change.
                            entry.Primitive.setText(entry.Value);
                            entry.Color = color;
                            entry.Resend = Infinity;
                        }

                        if ((context.System.currentTick ?? tick) >= entry.Resend)
                        {
                            entry.Primitive.setText(entry.Value);
                            entry.Resend = Infinity;
                        }
                    }
                }
            };
        }
    };
}
