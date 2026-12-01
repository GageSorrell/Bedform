/**
 * Layout and Canvas painting for the spatial Bar's vanilla HUD appearances.
 *
 * @module bedform/Spatial/BarArt
 *
 * @file      BarArt.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Box, Node, Sprite } from "../Canvas/Surface.js";
import type { TintInput } from "../Canvas/Color.js";

// Minecraft for Windows 1.26.6501.0. Texture dimensions and borders match the captured Canvas
// WidgetImages. Native status rows use ten 9px icons on an 8px pitch. hud.exp_progress_bar_and_hotbar
// fits the hotbar; common.progress_bar (used by hud.boss_health_panel) specifies 182 by 5.
const Icon = 9;
const Pitch = 8;
const Segments = 10;
const RowWidth = Icon + Pitch * (Segments - 1);

const Styles = Object.freeze({
    air: { Height: Icon,
        Icon: "air",
        Partial: undefined,
        Reverse: true,
        Width: RowWidth },
    armor: { Height: Icon,
        Icon: "armor",
        Partial: "half",
        Reverse: false,
        Width: RowWidth },
    boss: { EmptyCap: 4,
        EmptyEdge: 0,
        FullCap: 4,
        Height: 5,
        Track: "boss",
        Width: 182 },
    experience: { EmptyCap: 6,
        EmptyEdge: 1,
        FullCap: 1,
        Height: 5,
        Track: "experience",
        Width: 182 },
    health: { Height: Icon,
        Icon: "health",
        Partial: "half",
        Reverse: false,
        Width: RowWidth },
    hunger: { Height: Icon,
        Icon: "hunger",
        Partial: "half",
        Reverse: true,
        Width: RowWidth }
} as const);

/**
 * The vanilla HUD appearances supported by Bar.
 *
 * @category Model
 * @since 1.0.0
 */
export type BarKind = keyof typeof Styles;

/**
 * The default Bar appearance.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultBarKind = "health" as const;

/**
 * Resolves the native layout dimensions of a Bar appearance.
 *
 * @throws { Error } If the appearance is unknown.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Metrics(kind: unknown = DefaultBarKind): Readonly<Pick<Box, "Width" | "Height">>
{
    if (typeof kind !== "string" || !Object.hasOwn(Styles, kind))
    {
        throw new Error("Invalid Bar Kind.");
    }

    const { Width, Height } = Styles[kind as BarKind];
    return { Height,
        Width };
}

/**
 * Draws one clipped or whole slice of a captured HUD texture.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Picture(art: string, bounds: Box, uv: Box, layer: number, tint: TintInput): Sprite
{
    return { Bounds: bounds,
        Kind: "sprite",
        Layer: layer,
        Particle: `bedform_canvas:widget_${art}`,
        Tint: tint,
        UV: uv };
}

/**
 * Slices a 13-by-5 track, preserving native end caps and any fixed horizontal edges. Coordinates are
 * local to the track so its filled slices can be clipped as one viewport.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Track(art: string, width: number, height: number, cap: number, edge: number,
    layer: number, tint: TintInput): Array<Sprite>
{
    const x = Math.min(cap, width / 2);
    const y = Math.min(edge, height / 2);
    const columns = [ 0, x, width - x, width ];
    const rows = [ 0, y, height - y, height ];
    const u = [ 0, cap, 13 - cap, 13 ];
    const v = [ 0, edge, 5 - edge, 5 ];
    const slices: Array<Sprite> = [];
    for (let row = 0; row < 3; row++)
    {
        for (let column = 0; column < 3; column++)
        {
            const Width = columns[column + 1]! - columns[column]!;
            const Height = rows[row + 1]! - rows[row]!;
            if (Width > 0 && Height > 0)
            {
                slices.push(Picture(art, { Height,
                    Width,
                    X: columns[column]!,
                    Y: rows[row]! }, {
                    Height: v[row + 1]! - v[row]!,
                    Width: u[column + 1]! - u[column]!,
                    X: u[column]!,
                    Y: v[row]!
                }, layer, tint));
            }
        }
    }

    return slices;
}

/**
 * Paint inputs from a committed Bar. Layer is the back plane. The overlapping edges of segmented
 * icons use four planes in total. Leave at least four layers before painting Text children.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface PaintOptions
{
    readonly Kind: BarKind;
    readonly Value: number;
    readonly Maximum: number;
    readonly Layer: number;
    readonly Tint: TintInput;
}

/**
 * Converts a committed Bar into Canvas sprites. Half-icon rows round up to the next half,
 * air fills only complete bubbles, and continuous bars clip the full track to the exact fraction.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Paint(bounds: Box, options: PaintOptions): Array<Node>
{
    const { Kind, Value, Maximum, Layer, Tint } = options;
    const style = Styles[Kind];
    const ratio = Maximum === 0 ? 0 : Math.max(0, Math.min(Value, Maximum)) / Maximum;
    const { Width, Height } = bounds;
    if (Width <= 0 || Height <= 0)
    {
        return [];
    }

    if ("Track" in style)
    {
        const empty = Track(style.Track + "_empty", Width, Height, style.EmptyCap, style.EmptyEdge,
            Layer, Tint);
        const result: Array<Node> = [ { Children: empty,
            Clip: bounds,
            Kind: "viewport" } ];
        if (ratio > 0)
        {
            const full = Track(style.Track + "_full", Width, Height, style.FullCap, 0, Layer + 1, Tint);
            result.push({ Children: full,
                Clip: { ...bounds,
                    Width: Width * ratio },
                Kind: "viewport" });
        }

        return result;
    }

    const fill = style.Partial ? Math.ceil(ratio * Segments * 2) / 2 : Math.floor(ratio * Segments);
    const sprites: Array<Sprite> = [];
    const uv = { Height: Icon,
        Width: Icon,
        X: 0,
        Y: 0 };
    for (let index = 0; index < Segments; index++)
    {
        const column = style.Reverse ? Segments - index - 1 : index;
        const box = { Height,
            Width: Width * (Icon / RowWidth),
            X: bounds.X + Width * (column * Pitch / RowWidth),
            Y: bounds.Y };
        // Adjacent backgrounds overlap by one texel. Alternate their planes so the Canvas depth
        // resolver does not step the entire row forward, then keep fill overlays above both.
        const plane = index % 2;
        sprites.push(Picture(style.Icon + "_empty", box, uv, Layer + plane, Tint));
        const variant = fill - index >= 1 ? "full" : fill > index ? style.Partial : undefined;
        if (variant)
        {
            sprites.push(Picture(style.Icon + "_" + variant, box, uv, Layer + 2 + plane, Tint));
        }
    }

    return sprites;
}
