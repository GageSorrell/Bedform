/**
 * Private per-line TextPrimitive surfaces with measured anchors and owned native cleanup.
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
import { Canvas } from "./Internal/TextMetrics.generated.js";
import type { Rgba } from "../Canvas/Color.js";
import { Kind } from "./Internal/ComponentKind.js";
import { TextFont } from "./ComponentTypes.js";
import type { Vector } from "./ComponentTypes.js";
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
 * A line eligible for this frame and its resolved opacity.
 *
 * @category Model
 * @since 1.0.0
 */
interface LinePlacement {
    readonly Item: Layout.Item;
    readonly Line: Line;
    readonly Opacity: number;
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
 * Creates an inert text-only surface factory, composable with other visual backends. Each outer Text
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
                if (errors.length)
                {
                    throw new AggregateError(errors, "Text surface cleanup failed.");
                }
            };

            return {
                Commit: (frame: Surface.Frame): void =>
                {
                    if (!active)
                    {
                        return;
                    }

                    const layout = frame.Layout;
                    if (!layout)
                    {
                        for (const entry of entries.values())
                        {
                            entry.Release();
                        }

                        entries.clear();
                        return;
                    }

                    const views = new Map(layout.Views.map((view: Layout.View) => [ view.Id, view ] as const));
                    const items = new Map(layout.Items.map((item: Layout.Item) => [ item.Id, item ] as const));
                    const visible = new Map<string, LinePlacement>();
                    for (const item of layout.Items)
                    {
                        if (!item.Text || item.Hidden)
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
                                visible.set(`${item.Id}:${index}`, { Item: item, Line: line, Opacity: opacity });
                            }
                        });
                    }

                    for (const [ key, entry ] of entries)
                    {
                        if (!visible.has(key))
                        {
                            entry.Release();
                            entries.delete(key);
                        }
                    }

                    for (const [ key, { Item: item, Line: line, Opacity: opacity } ] of visible)
                    {
                        if (!active)
                        {
                            return;
                        }

                        const view = views.get(item.ViewId)!;
                        const dimension = configuration.Dimension(view.Dimension);
                        const rotation = Rotation(view);
                        const x = item.Content.X + line.X;
                        const y = item.Content.Y + line.Y;
                            // The client starts the line at the negative of the rounded-down half-width.
                            const anchor = Math.floor(line.PaddedWidth / 2) - line.PrefixWidth;
                            const location = { ...Layout.Project(view,
                                { X: x + anchor,
                                    Y: y + LineAnchorOffset[line.Font] }, item.Depth),
                            dimension };
                            const color = line.Font === TextFont.Ten
                                ? DefaultTint : Tint(item.Props.Color as Parameters<typeof Tint>[0]);
                            const resolveColor = (): Rgba =>
                            {
                                const tint = (line.Font !== TextFont.Ten
                                    ? configuration.ResolveColor?.(item, layout, context)
                                    : undefined) ?? color;
                                return opacity === 1 ? tint : { ...tint, alpha: tint.alpha * opacity };
                            };
                            const signature = JSON.stringify([
                                view.Dimension, rotation, view.PixelsPerBlock ]);
                            let entry = entries.get(key);
                            if (entry && entry.Signature !== signature)
                            {
                                entry.Release();
                                entries.delete(key);
                                entry = undefined;
                            }

                            if (!entry)
                            {
                                const primitive = configuration.CreateText(location, line.Encoded);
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
                                    Signature: signature,
                                    Value: line.Encoded };
                                entries.set(key, entry);
                                primitive.visibleTo = [ context.Viewer ];
                                primitive.useRotation = true;
                                primitive.rotation = rotation;
                                primitive.scale = 1 / (view.PixelsPerBlock * BlocksPerLargePixel);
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
                                if (previous.x !== location.x || previous.y !== location.y || previous.z !== location.z)
                                {
                                    entry.Primitive.setLocation(location);
                                    entry.Location = location;
                                    entry.Resend = (context.System.currentTick ?? tick) + 5;
                                }

                                if (entry.Value !== line.Encoded)
                                {
                                    entry.Primitive.setText(line.Encoded);
                                    entry.Value = line.Encoded;
                                    entry.Resend = Infinity;
                                }
                            }

                            entry.ResolveColor = resolveColor;
                    }
                },
                Dispose: dispose,
                Update: (): void =>
                {
                    if (!active)
                    {
                        return;
                    }

                    tick++;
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
