/**
 * Pure committed spatial layout, rectangular viewport transforms and arbitrary-orientation hit coordinates.
 *
 * @module bedform/Spatial/Layout
 *
 * @file      Layout.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as PageMotion from "./Internal/PageMotion.js";
import type * as Types from "./ComponentTypes.js";
import { CheckProps, CheckText, ChildContext, PoseOf, TextStyleOf } from "./Internal/ComponentRules.js";
import { DefaultPixelsPerBlock, TextFont } from "./ComponentTypes.js";
import { Depths, Defaults as SurfaceDefaults } from "../Canvas/Surface.js";
import { InternalProp, Kind } from "./Internal/ComponentKind.js";
import { LineOffset, Prepare, Substitute, UnsupportedGlyph } from "./Internal/TextLines.js";
import type { PreparedLine, Substitution } from "./Internal/TextLines.js";
import type { Context } from "./Internal/ComponentRules.js";
import { FrameMinimum } from "../Canvas/Frame.js";
import type { FrameVariant } from "../Canvas/Frame.js";
import { Inventory } from "./Internal/InventoryAssets.js";
import { Opacity as ModalOpacity } from "./Internal/ModalDim.js";
import type { Node } from "./Internal/Surface.js";
import type { Raster } from "./Internal/RasterSource.js";

/**
 * Local layout coordinates, in pixels, with X right and Y down.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Point {
    readonly X: number;
    readonly Y: number;
}

/**
 * A nonnegative rectangular extent; clipping uses half-open edges.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Box extends Point {
    readonly Width: number;
    readonly Height: number;
}

/**
 * Inherited policy chain. Access objects remain live controller contracts; their arrays are frozen.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Policy {
    readonly RequiredItems: ReadonlyArray<string>;
    readonly Access: ReadonlyArray<Types.AccessPolicy>;
    readonly Pointer: Readonly<Types.PointerSettings>;
}

/**
 * A visual line's intended visible placement and source range before native centering compensation.
 * Start and Length address UTF-16 code units; wrapping never splits a Unicode code point.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Line extends Point {
    readonly Value: string;
    readonly Width: number;
    readonly Start: number;
    readonly Length: number;
}

/**
 * A nested inline color run, retaining source identity without adding another layout box.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Run {
    readonly Id: number;
    readonly Start: number;
    readonly Length: number;
    readonly Color: NonNullable<Types.TextProps["Color"]>;
}

/**
 * Flattened inline content and its resolved font contract.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TextLayout {
    readonly Value: string;
    readonly Runs: ReadonlyArray<Run>;
    readonly Lines: ReadonlyArray<PreparedLine>;
    readonly Font: NonNullable<Types.TextProps["Font"]>;
    readonly Fallback: Types.Fallback;
    readonly FallbackScope: "Line" | "Text";
}

/**
 * Cross-axis thickness, in layout pixels, of the rectangle where a ScrollView's scrollbar is drawn.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ScrollbarThickness = 6 as const;

/**
 * Committed scrollbar artwork in View pixels. Start and End are the optional square arrow buttons.
 * The thumb and arrows share one cross-axis thickness; the rail is two pixels narrower (at least
 * one pixel) and centered beneath them. Track on the owning item includes the arrows
 * and the full pointer strip. Depth is the rail's paint plane.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Scrollbar {
    readonly Rail: Box;
    readonly Thumb: Box;
    readonly Start?: Box;
    readonly End?: Box;
    readonly Depth: number;
}

/**
 * Resolved presentation of a moving page. Bounds and content already include OffsetX;
 * clip stays in the outlet's coordinate space. Progress is elapsed time normalized to 0–1.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Motion {
    readonly OffsetX: number;
    readonly Opacity: number;
    readonly Phase: "incoming" | "outgoing";
    readonly Progress: number;
}

/**
 * One committed visual box, shared by surface rendering and analytic targeting.
 * Clip is absent outside ScrollView; an empty clip is explicitly zero-sized. Track is present only on a
 * ScrollView whose content overflows its scroll axis and whose scrollbar is not "hidden": it is the
 * rectangle where the scrollbar would be drawn, along the content box's right edge (vertical) or bottom
 * edge (horizontal), painted above the ScrollView's descendants and clipped like the ScrollView itself.
 * A "hover" track is targetable whether or not its scrollbar is currently shown. ScrollRange, present
 * on every ScrollView, is the largest scroll offset on each axis (zero when the content fits).
 *
 * @category Model
 * @since 1.0.0
 */
export interface Item extends Policy {
    readonly Id: number;
    readonly ViewId: number;
    readonly ParentId?: number;
    readonly Type: string;
    readonly Bounds: Box;
    readonly Content: Box;
    readonly Clip?: Box;
    readonly Layer: number;
    readonly Depth: number;
    readonly Order: number;
    readonly Hidden: boolean;
    readonly ModalBlocked?: true;
    readonly ModalBackdrop?: true;
    readonly Motion?: Motion;
    readonly Props: Readonly<Record<string, unknown>>;
    readonly Text?: TextLayout;
    readonly Scroll?: Point;
    readonly ScrollRange?: Point;
    readonly Track?: Box;
    readonly Scrollbar?: Scrollbar;
}

/**
 * Depth budget for the centered inventory model before it touches the frame or count. The cube's
 * rotated corners span 10 × (cos(30°) × √2 + sin(30°)) pixels along the normal at default size.
 *
 * @category Getter
 * @since 1.0.0
 */
export function InventoryHalfDepth(item: Item, pixelsPerBlock: number): number
{
    const pixels = Math.min(item.Bounds.Width, item.Bounds.Height);
    return (item.Props.Presentation === "flat" ? 0.5 : 8.625) * pixels /
        (Inventory.IconPixels * pixelsPerBlock);
}

/**
 * A world-space view and local overflow extent, including above-panel tabs.
 *
 * @category Model
 * @since 1.0.0
 */
export interface View {
    readonly Id: number;
    readonly Dimension: string;
    readonly Transform: Types.Pose;
    readonly PixelsPerBlock: number;
    readonly LayerDepth: number;
    readonly Bounds: Box;
    readonly Extent: Box;
    readonly ModalOpen?: true;
}

/**
 * An atomic frozen layout for exactly one committed surface revision.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Result {
    readonly Revision: number;
    readonly Views: ReadonlyArray<View>;
    readonly Items: ReadonlyArray<Item>;
    readonly TextDiagnostics: ReadonlyArray<TextDiagnostic>;
}

/**
 * A nonfatal font diagnostic associated with a widget View and the Text that produced it.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TextDiagnostic {
    readonly NodeId: number;
    readonly ViewId: number;
    readonly Message: string;
}

/**
 * Associates failed content/measurement validation with its component's render-error guard.
 *
 * @category Error
 * @since 1.0.0
 */
export class LayoutError extends Error
{
    constructor(
        readonly NodeId: number,
        message: string,
        options?: ErrorOptions
    )
    {
        super(message, options);
        this.name = "LayoutError";
    }
}

/**
 * Internal measurement dimensions.
 *
 * @category Model
 * @since 1.0.0
 */
interface Size {
    readonly Width: number;
    readonly Height: number;
    readonly Lines?: ReadonlyArray<PreparedLine>;
}

/**
 * One painted box in a View's depth ordering: an item's own bounds, or the scrollbar track
 * painted after its ScrollView's last descendant.
 *
 * @category Model
 * @since 1.0.0
 */
interface PaintEntry {
    readonly Box: Box;
    readonly Item: Item;
    readonly Order: number;
    readonly Track: boolean;
}

/**
 * Normalized intermediate layout tree; InputScope is expanded before flow measurement.
 *
 * @category Model
 * @since 1.0.0
 */
interface Plan {
    readonly Node: Node;
    readonly Props: Types.BoxProps & Readonly<Record<string, unknown>>;
    readonly Policy: Policy;
    readonly Children: ReadonlyArray<Plan>;
    readonly Padding: Required<Types.Insets>;
    readonly Row: boolean;
    readonly Text?: TextContent;
}

/**
 * A modal declaration lifted from flow while retaining its frame anchor and inherited policy.
 *
 * @category Model
 * @since 1.0.0
 */
interface Overlay {
    readonly Plan: Plan;
    readonly Anchor?: Box;
}

/**
 * Frozen local box constructor.
 *
 * @throws { RangeError } When the rectangle is nonfinite or has negative dimensions.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Rect(X: number, Y: number, Width: number, Height: number): Box
{
    if (![ X, Y, Width, Height ].every(Number.isFinite) || Width < 0 || Height < 0)
    {
        throw new RangeError("Layout produced a nonfinite or negative rectangle.");
    }

    return Object.freeze({
        Height,
        Width,
        X,
        Y
    });
}

/**
 * Intersects rectangular clips without admitting negative extents.
 *
 * @category Combining
 * @since 1.0.0
 */
export function Intersect(a: Box, b: Box): Box
{
    const x = Math.max(a.X, b.X);
    const y = Math.max(a.Y, b.Y);
    return Rect(
        x,
        y,
        Math.max(0, Math.min(a.X + a.Width, b.X + b.Width) - x),
        Math.max(0, Math.min(a.Y + a.Height, b.Y + b.Height) - y)
    );
}

/**
 * Expands nonvisual scopes and ignores hidden React subtrees for cardinality checks.
 *
 * @category Mapping
 * @since 1.0.0
 */
function VisibleChildren(nodes: ReadonlyArray<Node>): ReadonlyArray<Node>
{
    return nodes.flatMap((node: Node): ReadonlyArray<Node> =>
    {
        if (node.Hidden || node.Type === Kind.ModalFrame || PageMotion.Of(node)?.Phase === "outgoing")
        {
            return [];
        }

        return node.Type === Kind.InputScope || IsNavigationContainer(node.Type)
            ? VisibleChildren(node.Children)
            : [ node ];
    });
}

/**
 * Navigation's internal layout groups have no paint or input region of their own.
 *
 * @category Predicate
 * @since 1.0.0
 */
function IsNavigationContainer(type: string): boolean
{
    return type === Kind.NavigationOutlet || type === Kind.NavigationPage;
}

/**
 * Checks resolved children and inherited fonts, including updates hidden inside composite components.
 *
 * @throws { LayoutError } If a resolved child contract is invalid.
 *
 * @category Validation
 * @since 1.0.0
 */
function Validate(
    node: Node,
    parentText?: ReturnType<typeof TextStyleOf>,
    context: Context = {
        Ancestors: [],
        Custom: false,
        InText: false,
        Spatial: false
    }
): void
{
    try
    {
        if (node.Type === "#text")
        {
            CheckText(context);
            return;
        }

        const childContext = ChildContext(context, node.Type);
        CheckProps(node.Type, node.Props);
        if (context.Ancestors.includes(Kind.ModalBody) &&
            ([ Kind.Button, Kind.Toggle, Kind.Slider, Kind.TabButton,
                Kind.Input, Kind.TextArea, Kind.ModalFrame ]
                .includes(node.Type as typeof Kind.Button) ||
                [ "OnActivate", "OnUseStart", "OnUseRelease", "OnCancel" ]
                    .some((key: string): boolean => typeof node.Props[key] === "function")))
        {
            throw new Error("Modal body content is read-only.");
        }

        const native = node.Type === Kind.ItemStack || node.Type === Kind.Mob;
        if (native && context.Ancestors.includes(Kind.ScrollView))
        {
            throw new Error("ScrollView cannot clip native ItemStack or Mob children.");
        }

        const children = VisibleChildren(node.Children);
        if (
            node.Type === Kind.Slot &&
            (children.length > 1 || children.some((child: Node) => child.Type !== Kind.ItemStack))
        )
        {
            throw new Error(
                "Slot accepts no child or exactly one ItemStack after component resolution."
            );
        }

        if (node.Type === Kind.Tabs && children.some((child: Node) => child.Type !== Kind.TabButton))
        {
            throw new Error("Tabs accepts only TabButton children.");
        }

        if (node.Type === Kind.Bar && children.some((child: Node) => child.Type !== Kind.Text))
        {
            throw new Error("Bar accepts only explicit Text children.");
        }

        if (node.Type === Kind.FramedPanel || node.Type === Kind.TitledPanel)
        {
            const attached = node.Type === Kind.TitledPanel
                ? children.flatMap((child: Node) =>
                    child.Type === Kind.Content ? VisibleChildren(child.Children) : [ child ])
                : children;
            if (attached.filter((child: Node) => child.Type === Kind.Tabs).length > 1)
            {
                throw new Error("A framed panel accepts at most one Tabs strip.");
            }
        }

        if (
            (node.Type === Kind.ItemStack &&
                (children.length > 1 || children.some((child: Node) => child.Type !== Kind.StackCount))) ||
            (children.length > 0 &&
                ([ Kind.Image, Kind.Mob, Kind.Divider, Kind.Path, Kind.Edge ] as ReadonlyArray<string>)
                    .includes(node.Type))
        )
        {
            throw new Error("This spatial leaf accepts no children.");
        }

        if (
            (node.Type === Kind.Title || node.Type === Kind.Heading) &&
            (children.length !== 1 || children[0]!.Type !== Kind.Text)
        )
        {
            throw new Error("Title and heading slots require one Text.");
        }

        const style =
            node.Type === Kind.Text || node.Type === Kind.StackCount
                ? TextStyleOf(node.Props as Types.TextProps, "#FFFFFF", parentText)
                : undefined;
        for (const child of node.Children)
        {
            if (child.Hidden)
            {
                continue;
            }

            if (style && child.Type !== "#text" && child.Type !== Kind.Text)
            {
                throw new Error("Text may only contain text and Text.");
            }

            Validate(child, style, childContext);
        }
    }
    catch (error)
    {
        if (error instanceof LayoutError)
        {
            throw error;
        }

        throw new LayoutError(node.Id, (error as Error).message, { cause: error });
    }
}

/**
 * Fits the artwork into its pointer strip, keeping square arrows and a nonnegative thumb travel.
 * When there is no room for both arrows and a rail, the rail uses the full length.
 *
 * @category Constructor
 * @since 1.0.0
 */
function ScrollbarOf(track: Box, vertical: boolean, arrows: boolean, range: number, offset: number): Scrollbar
{
    const length = vertical ? track.Height : track.Width;
    const width = Math.min(4, vertical ? track.Width : track.Height);
    const square = arrows && length > 2 * width ? width : 0;
    const railLength = length - 2 * square;
    const thumbLength = Math.min(railLength, Math.max(8, railLength * length / (length + range)));
    const thumbStart = square + (railLength - thumbLength) * offset / range;
    // The rail is two pixels narrower than the thumb and arrows and centered beneath them.
    const railWidth = Math.min(width, Math.max(1, width - 2));
    const box = (start: number, size: number, thickness: number = width): Box => vertical
        ? Rect(track.X + track.Width - (width + thickness) / 2, track.Y + start, thickness, size)
        : Rect(track.X + start, track.Y + track.Height - (width + thickness) / 2, size, thickness);
    return Object.freeze({ Depth: 0,
        Rail: box(square, railLength, railWidth),
        Thumb: box(thumbStart, thumbLength),
        ...(square ? { End: box(length - square, square),
            Start: box(0, square) } : {}) });
}

/**
 * Accumulates policy requirements without giving a nonvisual scope a geometric box.
 *
 * @category Combining
 * @since 1.0.0
 */
function PolicyOf(props: Types.BoxProps, parent: Policy): Policy
{
    return Object.freeze({
        Access: Object.freeze(props.Access ? [ ...parent.Access, props.Access ] : [ ...parent.Access ]),
        Pointer: Object.freeze({ ...parent.Pointer,
            ...props.Pointer }),
        RequiredItems: Object.freeze(
            props.RequiredItem
                ? [ ...parent.RequiredItems, props.RequiredItem ]
                : [ ...parent.RequiredItems ]
        )
    });
}

/**
 * Normalizes layout properties and transparent scopes.
 *
 * @category Mapping
 * @since 1.0.0
 */
function Plans(nodes: ReadonlyArray<Node>, parent: Policy, title: boolean = false): ReadonlyArray<Plan>
{
    return nodes.flatMap((node: Node): Array<Plan> =>
    {
        if (node.Hidden || node.Type === "#text")
        {
            return [];
        }

        const props = (title && node.Type === Kind.Text
            ? { ...node.Props,
                MinWidth: undefined,
                Position: undefined,
                TextAlign: "center",
                Width: undefined,
                X: undefined,
                Y: undefined }
            : node.Props) as Plan["Props"];
        const policy = PolicyOf(props, parent);
        if (node.Type === Kind.InputScope)
        {
            return [ ...Plans(node.Children, policy, title) ];
        }

        const text = node.Type === Kind.Text || node.Type === Kind.StackCount;
        const input = props.Padding;
        const padding =
            typeof input === "number"
                ? {
                    Bottom: input,
                    Left: input,
                    Right: input,
                    Top: input
                }
                : {
                    Bottom: input?.Bottom ?? 0,
                    Left: input?.Left ?? 0,
                    Right: input?.Right ?? 0,
                    Top: input?.Top ?? 0
                };
        return [
            {
                Children: text ? [] : Plans(node.Children, policy, node.Type === Kind.Title),
                Node: node,
                Padding: padding,
                Policy: policy,
                Props: props,
                Row: node.Type === Kind.Row || node.Type === Kind.Tabs || props.Direction === "row" ||
                    (node.Type === Kind.ScrollView && props.Direction === undefined &&
                        props.Orientation === "horizontal"),
                Text: text ? Content(node) : undefined
            }
        ];
    });
}

/**
 * Flattened text and substitutions shared across this plan's measurement passes.
 *
 * @category Model
 * @since 1.0.0
 */
interface TextContent extends Pick<TextLayout, "Value" | "Runs"> {
    readonly Substituted: Substitution;
    readonly Diagnostics: ReadonlyArray<Omit<TextDiagnostic, "ViewId">>;
}

/**
 * Flattens nested inline Text and substitutes glyphs once, preserving source/color ranges.
 *
 * @throws { LayoutError } If the text cannot be encoded with its requested fallback.
 *
 * @category Folding
 * @since 1.0.0
 */
function Content(node: Node): TextContent
{
    let value = "";
    const runs: Array<Run> = [];
    const diagnostics: Array<Omit<TextDiagnostic, "ViewId">> = [];
    const props = node.Props as Types.TextProps;
    const visit = (current: Node, id: number, color: NonNullable<Types.TextProps["Color"]>): void =>
    {
        if (current.Hidden)
        {
            return;
        }

        if (current.Type === "#text")
        {
            const text = current.Text ?? "";
            runs.push(
                Object.freeze({
                    Color: color,
                    Id: id,
                    Length: text.length,
                    Start: value.length
                })
            );
            value += text;
        }
        else
        {
            if (props.Font === TextFont.Ten &&
                (current.Props[InternalProp.TextColor] ?? (current.Props.Color !== undefined)))
            {
                diagnostics.push({ Message: "Minecraft Ten uses baked ink and ignores Color.",
                    NodeId: current.Id });
            }

            for (const child of current.Children)
            {
                visit(
                    child,
                    current.Id,
                    (current.Props.Color as NonNullable<Types.TextProps["Color"]>) ?? color
                );
            }
        }
    };

    visit(node, node.Id, (node.Props.Color as NonNullable<Types.TextProps["Color"]>) ?? "#4D4D4D");
    try
    {
        const substituted = Substitute(value, runs, props, (Message: string, run?: Run): void =>
        {
            diagnostics.push({ Message,
                NodeId: run?.Id ?? node.Id });
        });
        return { Diagnostics: diagnostics,
            Runs: Object.freeze(runs),
            Substituted: substituted,
            Value: value };
    }
    catch (error)
    {
        const id = error instanceof UnsupportedGlyph ? error.NodeId ?? node.Id : node.Id;
        const message = error instanceof Error ? error.message : String(error);
        throw new LayoutError(id, message, { cause: error });
    }
}

/**
 * Measures and wraps the prepared glyphs for an available width.
 *
 * @category Mapping
 * @since 1.0.0
 */
function Lines(plan: Plan, width?: number): ReadonlyArray<PreparedLine>
{
    const content = plan.Text!;
    const props = plan.Props as Types.TextProps;
    const lines = Prepare(content.Value, content.Runs, props, width, content.Substituted);
    const limit = plan.Props[InternalProp.MaxLines] as number | undefined;
    if (limit === undefined || lines.length <= limit)
    {
        return lines;
    }

    if (plan.Props[InternalProp.Keep] !== "end")
    {
        return Object.freeze(lines.slice(0, limit));
    }

    if (limit === 1 && width !== undefined)
    {
        return Object.freeze([ Suffix(content, props, width) ]);
    }

    const kept = lines.slice(-limit);
    const top = kept[0]!.Y;
    return Object.freeze(kept.map((line: PreparedLine) => Object.freeze({ ...line,
        Y: line.Y - top })));
}

/**
 * Prepares the longest suffix of a text that fits one line of the available width, keeping its
 * source offsets in the full value. Suffixes start on Unicode code point boundaries.
 *
 * @category Mapping
 * @since 1.0.0
 */
function Suffix(content: TextContent, props: Types.TextProps, width: number): PreparedLine
{
    const value = content.Value;
    const starts: Array<number> = [];
    let offset = 0;
    for (const character of value)
    {
        starts.push(offset);
        offset += character.length;
    }

    const from = (start: number): ReadonlyArray<PreparedLine> => Prepare(
        value.slice(start),
        content.Runs.flatMap((run: Run): Array<Run> =>
        {
            const first = Math.max(run.Start, start);
            const end = run.Start + run.Length;
            return end > first ? [ Object.freeze({ ...run,
                Length: end - first,
                Start: first - start }) ] : [];
        }),
        props,
        width
    );
    // Shorter suffixes never need more lines, so the first fitting start is found by bisection.
    let low = 0;
    let high = starts.length - 1;
    while (low < high)
    {
        const middle = (low + high) >> 1;
        if (from(starts[middle]!).length <= 1)
        {
            high = middle;
        }
        else
        {
            low = middle + 1;
        }
    }

    const start = starts[low] ?? 0;
    const line = from(start)[0]!;
    return Object.freeze({ ...line,
        Start: line.Start + start });
}

/**
 * A node's minimum size: MinWidth and MinHeight, raised for a framed panel to the size at which its
 * frame's corners and borders draw unscaled.
 *
 * @category Getter
 * @since 1.0.0
 */
function MinimumOf(plan: Plan): Size
{
    const props = plan.Props;
    const frame = plan.Node.Type === Kind.FramedPanel || plan.Node.Type === Kind.TitledPanel ||
        plan.Node.Type === Kind.ModalFrame
        ? FrameMinimum(props.Variant as FrameVariant | undefined)
        : { Height: 0,
            Width: 0 };
    return { Height: Math.max(props.MinHeight ?? 0, frame.Height),
        Width: Math.max(props.MinWidth ?? 0, frame.Width) };
}

/**
 * Measures natural or assigned content dimensions without implicit shrinking or absolute-child flow.
 *
 * @throws { LayoutError } When measurement fails or produces an invalid size.
 *
 * @category Getter
 * @since 1.0.0
 */
function Measure(plan: Plan, assignedWidth?: number, assignedHeight?: number): Size
{
    try
    {
        const props = plan.Props;
        const padding = plan.Padding;
        const width = assignedWidth ?? (typeof props.Width === "number" ? props.Width : undefined);
        const height = assignedHeight ?? (typeof props.Height === "number" ? props.Height : undefined);
        const px = padding.Left + padding.Right;
        const py = padding.Top + padding.Bottom;
        const minimum = MinimumOf(plan);
        const innerWidth = width === undefined ? undefined : Math.max(0, Math.max(width, minimum.Width) - px);
        let naturalWidth = 0;
        let naturalHeight = 0;
        let lines: ReadonlyArray<PreparedLine> | undefined;
        const raster = (props[InternalProp.RasterIntrinsic] ?? props[InternalProp.Raster]) as
            Pick<Raster, "Width" | "Height"> | undefined;
        if (plan.Node.Type === Kind.Image && raster)
        {
            const ratio = raster.Width / raster.Height;
            naturalWidth = height === undefined ? raster.Width : Math.max(0, height - py) * ratio;
            naturalHeight = width === undefined ? raster.Height : Math.max(0, width - px) / ratio;
        }
        else if (plan.Node.Type === Kind.Path || plan.Node.Type === Kind.Edge)
        {
            const points = plan.Node.Props.Points as Types.BezierPoints;
            const inset = (props.Thickness as number | undefined ?? 2) / 2;
            naturalWidth = Math.max(...points.map((point: Point) => point.X)) + inset;
            naturalHeight = Math.max(...points.map((point: Point) => point.Y)) + inset;
        }
        else if (plan.Text)
        {
            lines = Lines(plan, innerWidth);
            naturalWidth = Math.max(0, ...lines.map((line: PreparedLine) => line.Width));
            const last = lines.at(-1)!;
            naturalHeight = last.Y + last.Height;
        }
        else
        {
            const flow = plan.Children.filter(
                (child: Plan) => child.Props.Position !== "absolute" && child.Node.Type !== Kind.Tabs
            );
            const sizes = flow.map((child: Plan) =>
                Measure(
                    child,
                    !plan.Row &&
                        props.Align === "stretch" &&
                        typeof child.Props.Width !== "number"
                        ? innerWidth
                        : undefined,
                    plan.Row &&
                        props.Align === "stretch" &&
                        height !== undefined &&
                        typeof child.Props.Height !== "number"
                        ? Math.max(0, height - py)
                        : undefined
                )
            );
            const main =
                sizes.reduce(
                    (total: number, size: Size) => total + (plan.Row ? size.Width : size.Height),
                    0
                ) +
                Math.max(0, flow.length - 1) * (props.Gap ?? 0);
            const cross = Math.max(
                0,
                ...sizes.map((size: Size) => (plan.Row ? size.Height : size.Width))
            );
            naturalWidth = plan.Row ? main : cross;
            naturalHeight = plan.Row ? cross : main;
        }

        return {
            Height: Math.max(minimum.Height, height ?? 0,
                height === undefined || plan.Node.Type === Kind.TitledPanel ? naturalHeight + py : 0),
            Lines: lines,
            Width: Math.max(minimum.Width, width ?? naturalWidth + px)
        };
    }
    catch (error)
    {
        if (error instanceof LayoutError)
        {
            throw error;
        }

        throw new LayoutError(plan.Node.Id, (error as Error).message, { cause: error });
    }
}

/**
 * Computes layout from a candidate committed tree; failures identify the nearest component guard.
 *
 * @throws { LayoutError } If a resolved component tree cannot form a valid layout.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Compute(
    nodes: ReadonlyArray<Node>,
    revision: number = 0,
    progress: (timing: PageMotion.Settings) => number = (): number => 0,
    dim: (viewId: number, open: boolean) => number =
        (_id: number, open: boolean): number => open ? ModalOpacity : 0
): Result
{
    const views: Array<View> = [];
    const items: Array<Item> = [];
    const diagnostics: Array<TextDiagnostic> = [];
    const motions = new Map<number, Motion>();
    const groupParents = new Map<number, number | undefined>();
    const overlays: Array<Overlay> = [];
    const policy: Policy = Object.freeze({
        Access: Object.freeze([]),
        Pointer: Object.freeze({ Enabled: true,
            Visible: true }),
        RequiredItems: Object.freeze([])
    });
    const place = (
        plan: Plan,
        viewId: number,
        x: number,
        y: number,
        parentId?: number,
        assignedWidth?: number,
        assignedHeight?: number,
        clip?: Box,
        hidden: boolean = false,
        layer: number = 0,
        frame?: Box,
        measured?: Size,
        lifted: boolean = false
    ): void =>
    {
        const props = plan.Props;
        const padding = plan.Padding;
        let motion = parentId === undefined ? undefined : motions.get(parentId);
        if (plan.Node.Type === Kind.ModalFrame && !lifted)
        {
            if (!hidden && !plan.Node.Hidden && motion?.Phase !== "outgoing")
            {
                overlays.push({ Anchor: frame,
                    Plan: plan });
            }

            return;
        }

        const size = measured ?? Measure(plan, assignedWidth, assignedHeight);
        const page = PageMotion.Of(plan.Node);
        let offset = 0;
        if (page)
        {
            const fraction = progress(page.Timing);
            const eased = fraction * fraction * (3 - 2 * fraction);
            const opacity = page.Phase === "incoming" ? eased : 1 - eased;
            offset = page.Timing.Offset * (1 - opacity);
            motion = Object.freeze({ OffsetX: offset,
                Opacity: opacity,
                Phase: page.Phase,
                Progress: fraction });
        }

        if (motion)
        {
            motions.set(plan.Node.Id, motion);
        }

        const visualParent = parentId !== undefined && groupParents.has(parentId)
            ? groupParents.get(parentId)
            : parentId;
        const navigationGroup = IsNavigationContainer(plan.Node.Type);
        if (navigationGroup)
        {
            groupParents.set(plan.Node.Id, visualParent);
        }

        const bounds = Rect(x + (props.X ?? 0) + offset, y + (props.Y ?? 0), size.Width, size.Height);
        const content = Rect(
            bounds.X + padding.Left,
            bounds.Y + padding.Top,
            Math.max(0, bounds.Width - padding.Left - padding.Right),
            Math.max(0, bounds.Height - padding.Top - padding.Bottom)
        );
        const nodeLayer = layer + (props.Layer ?? 0);
        const nodeHidden = hidden || plan.Node.Hidden || props.Visible === false;
        const isFrame = plan.Node.Type === Kind.FramedPanel || plan.Node.Type === Kind.TitledPanel;
        const currentFrame = isFrame ? bounds : frame;
        const flow = plan.Children.filter(
            (child: Plan) => child.Props.Position !== "absolute" && child.Node.Type !== Kind.Tabs
        );
        const sizes = flow.map((child: Plan) =>
            Measure(
                child,
                !plan.Row && props.Align === "stretch" && typeof child.Props.Width !== "number"
                    ? content.Width
                    : undefined,
                plan.Row && props.Align === "stretch" && typeof child.Props.Height !== "number"
                    ? content.Height
                    : undefined
            )
        );
        const base =
            sizes.reduce(
                (total: number, value: Size) => total + (plan.Row ? value.Width : value.Height),
                0
            ) +
            Math.max(0, flow.length - 1) * (props.Gap ?? 0);
        const mainSpace = plan.Row ? content.Width : content.Height;
        const growth = flow.reduce((total: number, child: Plan) => total + (child.Props.Grow ?? 0), 0);
        const free = Math.max(0, mainSpace - base);
        let extentWidth = plan.Row
            ? Math.max(content.Width, base)
            : Math.max(content.Width, ...sizes.map((size: Size) => size.Width));
        let extentHeight = plan.Row
            ? Math.max(content.Height, ...sizes.map((size: Size) => size.Height))
            : Math.max(content.Height, base);
        const viewport = plan.Node.Type === Kind.ScrollView;
        if (viewport)
        {
            for (const child of plan.Children.filter((entry: Plan) =>
                entry.Props.Position === "absolute" && entry.Node.Type !== Kind.ModalFrame))
            {
                const size = Measure(child);
                extentWidth = Math.max(extentWidth, (child.Props.X ?? 0) + size.Width);
                extentHeight = Math.max(extentHeight, (child.Props.Y ?? 0) + size.Height);
            }
        }

        const scroll = viewport
            ? Object.freeze({
                X: Math.min((props.ScrollX as number) ?? 0, extentWidth - content.Width),
                Y: Math.min((props.ScrollY as number) ?? 0, extentHeight - content.Height)
            })
            : undefined;
        const scrollRange = viewport
            ? Object.freeze({
                X: Math.max(0, extentWidth - content.Width),
                Y: Math.max(0, extentHeight - content.Height)
            })
            : undefined;
        const vertical = props.Orientation !== "horizontal";
        const track =
            viewport &&
            props.scrollbarVisibility !== "hidden" &&
            content.Width > 0 && content.Height > 0 &&
            (vertical ? extentHeight > content.Height : extentWidth > content.Width)
                ? vertical
                    ? Rect(
                        content.X + Math.max(0, content.Width - ScrollbarThickness),
                        content.Y,
                        Math.min(ScrollbarThickness, content.Width),
                        content.Height
                    )
                    : Rect(
                        content.X,
                        content.Y + Math.max(0, content.Height - ScrollbarThickness),
                        content.Width,
                        Math.min(ScrollbarThickness, content.Height)
                    )
                : undefined;
        const item: Item = Object.freeze({
            Bounds: bounds,
            Clip: clip,
            Content: content,
            Depth: 0,
            Hidden: nodeHidden,
            Id: plan.Node.Id,
            Layer: nodeLayer,
            Order: items.length,
            ParentId: visualParent,
            Props: props,
            Type: lifted ? Kind.FramedPanel
                : plan.Node.Type === Kind.ModalBody ? Kind.Column : plan.Node.Type,
            ViewId: viewId,
            ...plan.Policy,
            ...(motion ? { Motion: motion } : {}),
            Scroll: scroll,
            ...(scrollRange ? { ScrollRange: scrollRange } : {}),
            ...(track ? { Scrollbar: ScrollbarOf(track, vertical, props.Arrows === true,
                vertical ? scrollRange!.Y : scrollRange!.X, vertical ? scroll!.Y : scroll!.X),
            Track: track } : {}),
            Text:
                plan.Text
                    ? Object.freeze({
                        Fallback: (props.Fallback as Types.Fallback) ?? TextFont.Mojangles,
                        FallbackScope: (props.FallbackScope as "Line" | "Text") ?? "Line",
                        Font: (props.Font ?? TextFont.Mojangles) as TextLayout["Font"],
                        Lines: Object.freeze(size.Lines!.map((line: PreparedLine) =>
                            Object.freeze({ ...line,
                                X: LineOffset(
                                    line.Width, content.Width, props.TextAlign as Types.TextProps["TextAlign"]
                                )
                            }))),
                        Runs: plan.Text.Runs,
                        Value: plan.Text.Value
                    })
                    : undefined
        });
        if (!navigationGroup)
        {
            items.push(item);
        }

        if (!nodeHidden && plan.Text)
        {
            for (const diagnostic of plan.Text.Diagnostics)
            {
                diagnostics.push(Object.freeze({ ...diagnostic,
                    ViewId: viewId }));
            }
        }

        const movingOutlet = plan.Node.Type === Kind.NavigationOutlet &&
            plan.Children.some((child: Plan): boolean => PageMotion.Of(child.Node) !== undefined);
        const childClip = viewport || plan.Node.Type === Kind.Title || movingOutlet
            ? (clip ? Intersect(clip, content) : content)
            : clip;
        const justifyFree = growth ? 0 : free;
        let cursor =
            props.Justify === "center" ? justifyFree / 2 : props.Justify === "end" ? justifyFree : 0;
        const gap =
            (props.Gap ?? 0) +
            (props.Justify === "space-between" && flow.length > 1 ? justifyFree / (flow.length - 1) : 0);
        flow.forEach((child: Plan, index: number) =>
        {
            const original = sizes[index]!;
            const addition = growth ? (free * (child.Props.Grow ?? 0)) / growth : 0;
            const w = original.Width + (plan.Row ? addition : 0);
            const h = original.Height + (plan.Row ? 0 : addition);
            const measured = child.Text && w === original.Width ? { ...original,
                Height: h } : undefined;
            const crossFree = Math.max(0, plan.Row ? content.Height - h : content.Width - w);
            const cross =
                props.Align === "center" ? crossFree / 2 : props.Align === "end" ? crossFree : 0;
            place(
                child,
                viewId,
                content.X + (plan.Row ? cursor : cross) - (scroll?.X ?? 0),
                content.Y + (plan.Row ? cross : cursor) - (scroll?.Y ?? 0),
                plan.Node.Id,
                w,
                h,
                childClip,
                nodeHidden,
                nodeLayer,
                currentFrame,
                measured
            );
            cursor += (plan.Row ? w : h) + gap;
        });
        for (const child of plan.Children.filter(
            (entry: Plan) => entry.Props.Position === "absolute" || entry.Node.Type === Kind.Tabs
        ))
        {
            if (child.Node.Type === Kind.Image && child.Props.Fill === true)
            {
                place(child, viewId, content.X, content.Y, plan.Node.Id, content.Width, content.Height,
                    childClip ? Intersect(childClip, content) : content, nodeHidden, nodeLayer, currentFrame);
            }
            else if (child.Node.Type === Kind.StackCount)
            {
                const count = Measure(child);
                place(
                    child,
                    viewId,
                    content.X + content.Width - count.Width,
                    content.Y + content.Height - count.Height,
                    plan.Node.Id,
                    count.Width,
                    count.Height,
                    childClip ? Intersect(childClip, content) : content,
                    nodeHidden,
                    nodeLayer,
                    currentFrame
                );
            }
            else if (child.Node.Type === Kind.Tabs)
            {
                if (!currentFrame)
                {
                    throw new LayoutError(child.Node.Id, "Tabs has no frame attachment.");
                }

                const tabSize = Measure(child);
                const inset = (child.Props.Inset as number) ?? 0;
                // Overlap at most the strip's height keeps the strip attached to the upper edge.
                const overlap = Math.min((child.Props.Overlap as number) ?? 0, tabSize.Height);
                place(
                    child,
                    viewId,
                    currentFrame.X + currentFrame.Width - inset - tabSize.Width,
                    currentFrame.Y - tabSize.Height + overlap,
                    plan.Node.Id,
                    tabSize.Width,
                    tabSize.Height,
                    childClip,
                    nodeHidden || tabSize.Width > Math.max(0, currentFrame.Width - inset),
                    nodeLayer + 1,
                    currentFrame
                );
            }
            else
            {
                place(
                    child,
                    viewId,
                    content.X - (scroll?.X ?? 0),
                    content.Y - (scroll?.Y ?? 0),
                    plan.Node.Id,
                    undefined,
                    undefined,
                    childClip,
                    nodeHidden,
                    nodeLayer,
                    currentFrame
                );
            }
        }
    };

    const extentOf = (bounds: Box, entries: ReadonlyArray<Item>): Box =>
    {
        const visible = entries.filter((item: Item) => !item.Hidden)
            .map((item: Item) => (item.Clip ? Intersect(item.Bounds, item.Clip) : item.Bounds))
            .filter((box: Box) => box.Width > 0 && box.Height > 0);
        const minX = Math.min(bounds.X, ...visible.map((box: Box) => box.X));
        const minY = Math.min(bounds.Y, ...visible.map((box: Box) => box.Y));
        const maxX = Math.max(bounds.X + bounds.Width, ...visible.map((box: Box) => box.X + box.Width));
        const maxY = Math.max(bounds.Y + bounds.Height, ...visible.map((box: Box) => box.Y + box.Height));
        return Rect(minX, minY, maxX - minX, maxY - minY);
    };

    const collect = (entries: ReadonlyArray<Node>, inherited: Policy): void =>
    {
        for (const node of entries)
        {
            if (node.Hidden)
            {
                continue;
            }

            if (node.Type === Kind.InputScope)
            {
                collect(node.Children, PolicyOf(node.Props, inherited));
            }
            else if (node.Type === Kind.View)
            {
                Validate(node);
                const plan = Plans([ node ], inherited)[0]!;
                const before = items.length;
                overlays.length = 0;
                place(plan, node.Id, 0, 0);
                const bounds = items[before]!.Bounds;
                const background = items.slice(before);
                const overlay = overlays.at(-1);
                const alpha = dim(node.Id, overlay !== undefined);
                const layer = Math.max(...background.map((item: Item) => item.Layer));
                if (overlay)
                {
                    for (const item of background)
                    {
                        items[item.Order] = Object.freeze({ ...item,
                            ModalBlocked: true });
                    }
                }

                if (overlay || alpha > 0)
                {
                    const extent = extentOf(bounds, background);
                    items.push(Object.freeze({ ...policy,
                        Bounds: extent,
                        Content: extent,
                        Depth: 0,
                        Hidden: false,
                        Id: -(node.Id + 1),
                        Layer: layer + 1,
                        ModalBackdrop: true,
                        ...overlay ? {} : { ModalBlocked: true },
                        Order: items.length,
                        Props: Object.freeze({ BackgroundColor: Object.freeze({ alpha,
                            blue: 0,
                            green: 0,
                            red: 0 }) }),
                        Type: Kind.Panel,
                        ViewId: node.Id }));
                }

                if (overlay)
                {
                    const anchor = overlay.Anchor ?? background.find((item: Item) =>
                        !item.Hidden && !item.Motion && item.ParentId === node.Id &&
                        (item.Type === Kind.FramedPanel || item.Type === Kind.TitledPanel))?.Bounds ?? bounds;
                    const size = Measure(overlay.Plan);
                    place(overlay.Plan, node.Id, anchor.X + (anchor.Width - size.Width) / 2,
                        anchor.Y + (anchor.Height - size.Height) / 2, node.Id, size.Width, size.Height,
                        undefined, false, layer + 2, undefined, size, true);
                }

                const dimension = node.Props.Dimension as string | Types.Dimension;
                const layerDepth = (node.Props.LayerDepth as number) ?? SurfaceDefaults.LayerDepth;
                const pixelsPerBlock = (node.Props.PixelsPerBlock as number) ?? DefaultPixelsPerBlock;
                const painted = items.slice(before).filter((item: Item) => !item.Hidden);
                const last = new Map<number, number>();
                for (const item of items.slice(before).reverse())
                {
                    if (item.ParentId !== undefined && !last.has(item.ParentId))
                    {
                        last.set(item.ParentId, last.get(item.Id) ?? item.Order);
                    }
                }

                const paintEntries = (item: Item): Array<PaintEntry> =>
                {
                    const own: PaintEntry = { Box: item.Bounds,
                        Item: item,
                        Order: item.Order,
                        Track: false };
                    return item.Track
                        ? [ own, { Box: item.Track,
                            Item: item,
                            Order: (last.get(item.Id) ?? item.Order) + 0.5,
                            Track: true } ]
                        : [ own ];
                };

                const byPaintOrder = (a: PaintEntry, b: PaintEntry): number =>
                    a.Order - b.Order || b.Item.Order - a.Item.Order;
                const entries: ReadonlyArray<PaintEntry> = painted.flatMap(paintEntries).sort(byPaintOrder);
                const clipped = ({ Box: box, Item: item }: PaintEntry): Pick<Item, "Bounds" | "Layer"> => ({
                    Bounds: item.Clip ? Intersect(box, item.Clip) : box,
                    Layer: item.Layer
                });
                const depths: ReadonlyArray<number> = Depths(entries.map(clipped), layerDepth);
                entries.forEach(({ Item: { Order }, Track }: PaintEntry, index: number): void =>
                {
                    const item: Item = items[Order]!;
                    const stack = item.Type === Kind.StackCount ? items.find(
                        (ancestor: Item) => ancestor.Id === item.ParentId
                    ) : undefined;
                    const depth = stack
                        ? Math.max(
                            depths[index]!,
                            stack.Depth + 2 * InventoryHalfDepth(stack, pixelsPerBlock) + layerDepth
                        )
                        : depths[index]!;
                    items[Order] = Object.freeze(Track
                        ? { ...item,
                            Scrollbar: Object.freeze({ ...item.Scrollbar!,
                                Depth: depths[index]! }) }
                        : { ...item,
                            Depth: depth });
                });
                if (overlay || alpha > 0)
                {
                    const start = before + background.length;
                    const backdrop = items[start]!;
                    const nativeDepth = Math.max(...items.slice(before, start)
                        .filter((item: Item): boolean => !item.Hidden && item.Type === Kind.ItemStack)
                        .map((item: Item): number =>
                            item.Depth + 2 * InventoryHalfDepth(item, pixelsPerBlock)));
                    const offset = Math.max(0, nativeDepth + layerDepth - backdrop.Depth);
                    for (let index = start; offset > 0 && index < items.length; index++)
                    {
                        const item = items[index]!;
                        items[index] = Object.freeze({ ...item,
                            Depth: item.Depth + offset,
                            ...(item.Scrollbar ? { Scrollbar: Object.freeze({ ...item.Scrollbar,
                                Depth: item.Scrollbar.Depth + offset }) } : {}) });
                    }
                }

                views.push(
                    Object.freeze({
                        Bounds: bounds,
                        Dimension: typeof dimension === "string" ? dimension : dimension.id,
                        Extent: extentOf(bounds, painted),
                        Id: node.Id,
                        LayerDepth: layerDepth,
                        ...overlay ? { ModalOpen: true as const } : {},
                        PixelsPerBlock: pixelsPerBlock,
                        Transform: PoseOf(node.Props.Transform as Types.Pose | undefined)
                    })
                );
            }
        }
    };

    collect(nodes, policy);
    return Object.freeze({
        Items: Object.freeze(items),
        Revision: revision,
        TextDiagnostics: Object.freeze(diagnostics),
        Views: Object.freeze(views)
    });
}

/**
 * Whether an item can participate in interaction. Moving pages and modal backgrounds still render.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function InputAvailable(item: Item): boolean
{
    return !item.Hidden && !item.Motion && !item.ModalBlocked;
}

/**
 * Returns all painted boxes at a point, front-to-back; policy denial is retained for later
 * occlusion/admission.
 * Pointer-line visibility is deliberately independent of targeting.
 *
 * @category Filtering
 * @since 1.0.0
 */
export function HitTest(layout: Result, viewId: number, point: Point): ReadonlyArray<Item>
{
    const contains = (box: Box): boolean =>
        box.Width > 0 &&
        box.Height > 0 &&
        point.X >= box.X &&
        point.Y >= box.Y &&
        point.X < box.X + box.Width &&
        point.Y < box.Y + box.Height;
    return Object.freeze(
        layout.Items.filter(
            (item: Item) =>
                item.ViewId === viewId &&
                InputAvailable(item) &&
                contains(item.Bounds) &&
                (!item.Clip || contains(item.Clip)) &&
                (!item.Text || item.Text.Lines.some((line: PreparedLine) =>
                    TextLineVisible(item, line) && contains({
                        Height: line.Height,
                        Width: line.Width,
                        X: item.Content.X + line.X,
                        Y: item.Content.Y + line.Y
                    })))
        ).sort((a: Item, b: Item) => b.Layer - a.Layer || b.Order - a.Order)
    );
}

/**
 * Tests whether a complete text line fits its inherited viewport.
 * Native text has no scissor; omitted lines are also excluded from analytic targeting.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function TextLineVisible(item: Item, line: PreparedLine): boolean
{
    const clip = item.Clip;
    const x = item.Content.X + line.X;
    const y = item.Content.Y + line.Y;
    const height = line.Height;
    return !item.Hidden && line.Width > 0 && (!clip ||
        (x >= clip.X && y >= clip.Y &&
            x + line.Width <= clip.X + clip.Width &&
            y + height <= clip.Y + clip.Height));
}

/**
 * Selects the outgoing native representation before the midpoint and the incoming one from
 * the midpoint onward. Settled items have no page-motion constraint.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function NativePhaseVisible(motion?: Motion): boolean
{
    return !motion || (motion.Progress < 0.5 ? motion.Phase === "outgoing" : motion.Phase === "incoming");
}

/**
 * Whether an unclippable native model is eligible and fits entirely inside its viewport.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function NativeModelVisible(item: Item): boolean
{
    const { Bounds: bounds, Clip: clip } = item;
    return !item.Hidden && NativePhaseVisible(item.Motion) && bounds.Width > 0 && bounds.Height > 0 &&
        (!clip || bounds.X >= clip.X && bounds.Y >= clip.Y &&
            bounds.X + bounds.Width <= clip.X + clip.Width &&
            bounds.Y + bounds.Height <= clip.Y + clip.Height);
}

/**
 * Rotates a vector by a normalized rigid quaternion.
 *
 * @category Transforming
 * @since 1.0.0
 */
function Rotate(q: Types.Quaternion, v: Types.Vector): Types.Vector
{
    const x = 2 * (q.y * v.z - q.z * v.y);
    const y = 2 * (q.z * v.x - q.x * v.z);
    const z = 2 * (q.x * v.y - q.y * v.x);
    return {
        x: v.x + q.w * x + q.y * z - q.z * y,
        y: v.y + q.w * y + q.z * x - q.x * z,
        z: v.z + q.w * z + q.x * y - q.y * x
    };
}

/**
 * Projects local pixels and optional world-depth offset through an arbitrary View orientation.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Project(view: View, point: Point, depth: number = 0): Types.Vector
{
    const offset = Rotate(view.Transform.rotation, {
        x: point.X / view.PixelsPerBlock,
        y: -point.Y / view.PixelsPerBlock,
        z: depth
    });
    return Object.freeze({
        x: view.Transform.position.x + offset.x,
        y: view.Transform.position.y + offset.y,
        z: view.Transform.position.z + offset.z
    });
}

/**
 * Converts a world-space point back to the same committed local coordinate system used by hit-testing.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Unproject(view: View, point: Types.Vector): Point
{
    const q = view.Transform.rotation;
    const p = view.Transform.position;
    const local = Rotate(
        {
            w: q.w,
            x: -q.x,
            y: -q.y,
            z: -q.z
        },
        { x: point.x - p.x,
            y: point.y - p.y,
            z: point.z - p.z }
    );
    return Object.freeze({ X: local.x * view.PixelsPerBlock,
        Y: -local.y * view.PixelsPerBlock });
}
