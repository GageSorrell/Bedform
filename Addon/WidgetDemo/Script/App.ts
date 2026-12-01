/**
 * The demonstration's React widgets: a shared scene of controls, access and scrolling panels, and a
 * private per-player status panel that follows the pointer through useSyncExternalStore.
 *
 * @module @sorrell/widget-demo/Script/App
 *
 * @file      App.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Access from "../../../Package/Bedform/Source/Spatial/Access.js";
import * as C from "../../../Package/Bedform/Source/Spatial/Components.js";
import * as Latency from "./Latency.js";
import type * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import { BarsWidth, CardContentWidth, CardWidth, Center, Height, Metric, Panel, PixelsPerBlock, Practice,
    StatusPlate, Toolbar, ToolbarLayerDepth, Top }
    from "./Scene.js";
import { Catalogue } from "../../BedformCanvas/Public/Glyph.js";
import { Item } from "./Keys.js";
import { LineWidth } from "../../../Package/Bedform/Source/Spatial/Measurement.js";
import type { ReactElement } from "../../../Package/Bedform/Source/Spatial/React/index.js";
import { ScrollbarThickness } from "../../../Package/Bedform/Source/Spatial/Layout.js";
import { SliderMetrics } from "./Backend.js";

const h = React.createElement;
const Dimension = "minecraft:overworld";
const Width = 128;
const CardButtonWidth = (CardContentWidth - Metric.RowGap) / 2;

/**
 * Line colors for denied hits, keyed by denial.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DeniedColors = Object.freeze({
    access: "#FF5555",
    disabled: "#AAAAAA",
    distance: "#AAAAAA",
    item: "#FF55FF"
} as const);

/**
 * Colors denied hits by reason, keeping the default otherwise.
 *
 * @category Getter
 * @since 1.0.0
 */
function ColorByDenial(context: Pointer.ColorContext): string | undefined
{
    return context.Denial ? DeniedColors[context.Denial] : undefined;
}

/**
 * Text in the large font, which vanilla JSON UI's default font uses for these labels.
 *
 * @category Constructor
 * @since 1.0.17
 */
function Caption(text: string, props: C.TextProps = {}): ReactElement
{
    return h(C.Text, { Font: C.TextFont.Legacy,
        ...props }, text);
}

/**
 * A titled light panel filling one View.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Card(props: { readonly Height?: number;
    readonly Title: string;
    readonly Top: number;
    readonly X: number;
    readonly children?: C.Child; }): ReactElement
{
    return h(C.View, {
        Dimension,
        PixelsPerBlock,
        Transform: Panel(props.X, CardWidth, props.Top),
        Width: CardWidth
    }, h(C.Panel, {
        Gap: Metric.StackGap,
        Height: props.Height,
        Padding: Metric.Inset,
        Width: CardWidth
    }, Caption(props.Title, { Color: "#202020" }), props.children));
}

/**
 * A vanilla-styled button with a large-font label.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Labeled(label: string, props: C.ButtonProps = {}): ReactElement
{
    return h(C.Button, { Align: "center",
        Justify: "center",
        ...props }, Caption(label, { TextAlign: "center" }));
}

/**
 * A pair of reachable buttons with a shared counter for ordinary Use and bow-release activation.
 *
 * @category Constructor
 * @since 1.0.2
 */
function PracticeControls(): ReactElement
{
    const width = Practice.Width;
    const contentWidth = width - 2 * Metric.Inset;
    const buttonWidth = (contentWidth - Metric.RowGap) / 2;
    const [ count, setCount ] = React.useState(0);

    const activate = (label: string, event: C.Activation): void =>
    {
        Latency.Record(event.ViewerId, "callback", { item: event.TargetId,
            label });
        setCount((previous: number) => previous + 1);
    };

    return h(C.View, { Dimension,
        PixelsPerBlock,
        Transform: Panel(Practice.X, width, Practice.Top, Practice.Z),
        Width: width }, h(C.Panel, { Gap: Metric.StackGap,
        Padding: Metric.Inset,
        Width: width },
    Caption(`Use test: ${count}`, { TextAlign: "center",
        Width: contentWidth }),
    h(C.Row, { Align: "center",
        Gap: Metric.RowGap }, Labeled("Pause", {
        OnActivate: (event: C.Activation) => activate("Pause", event),
        Width: buttonWidth }), Labeled("Quit", {
        OnActivate: (event: C.Activation) => activate("Quit", event),
        Width: buttonWidth,
        appearance: "raised" }))));
}

/**
 * Counter, toggle, click-to-set slider and pointer-setting examples.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Controls(): ReactElement
{
    const [ count, setCount ] = React.useState(0);
    const [ lamp, setLamp ] = React.useState(false);
    const [ level, setLevel ] = React.useState(0.5);
    return h(Card, { Title: "Controls",
        Top: Top.Controls,
        X: Center.Controls },
    h(C.Row, { Align: "center",
        Gap: Metric.RowGap },
    Labeled("-", { Height: Metric.CompactButton,
        OnActivate: () => setCount((value: number) => value - 1),
        Width: Metric.CompactButton }),
    Caption(`Count ${count}`, { TextAlign: "center",
        Width: CardContentWidth - 2 * (Metric.CompactButton + Metric.RowGap) }),
    Labeled("+", { Height: Metric.CompactButton,
        OnActivate: () => setCount((value: number) => value + 1),
        Width: Metric.CompactButton })),
    h(C.Toggle, { Checked: lamp,
        Height: Metric.CompactButton,
        OnChange: (checked: boolean, event: C.Activation) =>
        {
            Latency.Record(event.ViewerId, "callback", { checked,
                item: event.TargetId,
                label: "Lamp" });
            setLamp(checked);
        },
        Padding: { Bottom: 5,
            Left: 38,
            Right: 4,
            Top: 5 } }, Caption(lamp ? "Lamp on" : "Lamp off")),
    h(C.Slider, { Height: SliderMetrics.ThumbHeight,
        OnChange: (value: number) => setLevel(value),
        Padding: 0,
        Value: level,
        Width: CardContentWidth }),
    Caption(`Level ${Math.round(level * 100)}%`),
    h(C.Row, { Gap: Metric.RowGap },
        Labeled("No line", { Pointer: { Visible: false },
            Width: CardButtonWidth,
            hoverColor: "light-blue" }),
        Labeled("Near only", { Pointer: { MaxDistance: 5 },
            Width: CardButtonWidth,
            variant: "purple" })));
}

/**
 * Player limits, locks and required items, colored by denial.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Seats(props: { readonly Seat: Access.Controller;
    readonly OnLock: (viewerId: string) => void; }): ReactElement
{
    const [ turns, setTurns ] = React.useState(0);
    return h(Card, { Title: "Access: one player at a time",
        Top: Top.Access,
        X: Center.Access },
    h(C.InputScope, { Access: props.Seat },
        Labeled("Take a turn", { OnActivate: () => setTurns((value: number) => value + 1),
            Pointer: { Color: ColorByDenial },
            Width: CardContentWidth })),
    Caption(`Turns taken: ${turns}`),
    h(C.Row, { Gap: Metric.RowGap },
        Labeled("Lock to me", { OnActivate: (event: C.Activation) => props.OnLock(event.ViewerId),
            Width: CardButtonWidth }),
        Labeled("Unlock", { OnActivate: () => props.OnLock(""),
            Width: CardButtonWidth })),
    Labeled("Needs the key", { OnActivate: () => setTurns(0),
        Pointer: { Color: ColorByDenial },
        RequiredItem: Item.Key,
        Width: CardContentWidth }),
    Labeled("Disabled", { Disabled: true,
        Pointer: { Color: ColorByDenial },
        Width: CardContentWidth }));
}

/**
 * A hover-scrollbar list with paging buttons.
 *
 * @category Constructor
 * @since 1.0.0
 */
function List(): ReactElement
{
    const rows = 12;
    const rowHeight = Metric.CompactButton;
    const viewport = 3 * rowHeight;
    const limit = rows * rowHeight - viewport;
    const [ offset, setOffset ] = React.useState(0);
    const [ picked, setPicked ] = React.useState("none");
    const [ mode, setMode ] = React.useState<NonNullable<C.ScrollViewProps["scrollbarVisibility"]>>("hover");
    const page = (delta: number): void =>
        setOffset((value: number) => Math.max(0, Math.min(limit, value + delta)));
    return h(Card, { Title: "Scrolling",
        Top: Top.Scroll,
        X: Center.Scroll },
    h(C.ScrollView, { Arrows: true,
        Height: viewport,
        OnScroll: (point: C.LocalPoint): void => setOffset(point.Y),
        Padding: { Right: Metric.ScrollbarInset },
        ScrollY: offset,
        Width: CardContentWidth,
        scrollbarVisibility: mode },
    ...Array.from({ length: rows }, (_: unknown, index: number) =>
        Labeled(`Item ${index + 1}`, { Height: rowHeight,
            OnActivate: () => setPicked(`Item ${index + 1}`),
            Width: CardContentWidth - ScrollbarThickness - Metric.ScrollbarInset,
            key: index } as C.ButtonProps))),
    h(C.Row, { Gap: Metric.RowGap },
        Labeled("Up", { OnActivate: () => page(-rowHeight),
            Width: CardButtonWidth }),
        Labeled("Down", { OnActivate: () => page(rowHeight),
            Width: CardButtonWidth })),
    Labeled(`Track: ${mode}`, {
        OnActivate: () => setMode(mode === "hover" ? "always" : mode === "always" ? "hidden" : "hover"),
        Width: CardContentWidth }),
    Caption(`Picked: ${picked}`));
}

/**
 * Compares the stock fonts and Canvas switch against rulers derived from their advances.
 *
 * @category Testing
 * @since 1.0.3
 */
function TextSpecimens(): ReactElement
{
    const bracket = "│";
    const sample = "MMMMMMMM";
    const specimen = bracket + sample + bracket;
    const switchCell = String.fromCodePoint(Catalogue.Switch);
    return h(Card, { Title: "Text calibration",
        Top: Top.Text,
        X: Center.Text },
    h(C.Column, null,
        h(C.Text, { Font: C.TextFont.Legacy }, specimen + " 1"),
        h(C.Text, { Font: C.TextFont.Mojangles }, specimen + " 2"),
        h(C.Text, { Font: C.TextFont.Mojangles }, specimen + " ∣ 3"),
        h(C.Text, { Font: C.TextFont.Mojangles }, bracket + switchCell + sample + bracket + " ∣ 4")),
    h(C.Row, { Gap: 6 }, h(C.Panel, { BackgroundColor: "#1263A3",
        Height: 2,
        Width: LineWidth(bracket + sample, { Font: "Mojangles" }) }),
    h(C.Panel, { BackgroundColor: "#98611A",
        Height: 2,
        Width: LineWidth(bracket + sample, { Font: "Legacy" }) })),
    h(C.Row, { Gap: 6 }, h(C.Text, { Font: C.TextFont.Ten }, "AXE\nAXE"),
        h(C.Text, { Font: C.TextFont.Ten }, "AXE Ω\nAXE Ω")),
    h(C.Column, null,
        h(C.Text, { TextAlign: "start",
            Width: CardContentWidth }, "Start"),
        h(C.Text, { TextAlign: "center",
            Width: CardContentWidth }, "Center"),
        h(C.Text, { TextAlign: "end",
            Width: CardContentWidth }, "End")));
}

/**
 * Shows a controlled recipe toggle beside the documentation and close actions. A shallow layer
 * spacing keeps this toolbar and the panel visually flush. Close switches the panel variant.
 *
 * @category Testing
 * @since 1.0.26
 */
function FrameSpecimen(): ReactElement
{
    const [ selected, setSelected ] = React.useState(false);
    const [ help, setHelp ] = React.useState(false);
    const [ closed, setClosed ] = React.useState(false);
    const width = closed ? 86 : 128;
    const title = h(C.Text, { Color: closed ? "#4D4D4D" : "#FFFFFF" },
        closed ? "Connecting" : "Frame layout");
    return h(C.View, { Dimension,
        LayerDepth: ToolbarLayerDepth,
        PixelsPerBlock,
        Transform: Panel(Center.Frame, Width, Top.Frame),
        Width },
    h(C.ThemeProvider, { theme: "dark" },
        h(C.TitledPanel, { Title: title,
            Variant: closed ? "loading" : "crafting",
            Width: width },
        h(C.Tabs, Toolbar,
            h(C.TabButton, { Label: "Recipe book",
                OnActivate: () => setSelected(!selected),
                Selected: selected,
                key: "recipe" }, h(C.Image, { Source: C.TabIcon.RecipeBook })),
            h(C.TabButton, { Label: "How to Play",
                OnActivate: () => setHelp(!help),
                appearance: "subtle",
                key: "documentation" }, h(C.Image, { Source: C.TabIcon.Documentation })),
            h(C.TabButton, { Label: "Close",
                OnActivate: () => setClosed(!closed),
                appearance: "subtle",
                key: "close" }, h(C.Image, { Source: C.TabIcon.Close }))),
        h(C.Text, { Color: "#FFFFFF" }, selected ? "Recipe selected" : "Recipe unselected"),
        h(C.Text, { Color: "#FFFFFF" },
            closed ? "Closed: x reopens" : help ? "? shows this help" : "x closes"))));
}

const BarExamples = [
    [ "Health", "health" ],
    [ "Hunger", "hunger" ],
    [ "Armor", "armor" ],
    [ "Air", "air" ],
    [ "XP", "experience" ],
    [ "Boss", "boss" ]
] as const;

/**
 * Shows all six native meters under the same controlled values and cycles a mounted sample's kind.
 *
 * @category Testing
 * @since 1.0.24
 */
function BarSpecimens(): ReactElement
{
    const [ value, setValue ] = React.useState(13);
    const [ maximum, setMaximum ] = React.useState(20);
    const [ sample, setSample ] = React.useState(0);
    const [ name, kind ] = BarExamples[sample]!;
    return h(C.View, { Dimension,
        PixelsPerBlock,
        Transform: Panel(Center.Bars, BarsWidth, Top.Bars),
        Width: BarsWidth },
    h(C.Panel, { Gap: Metric.StackGap,
        Height: Height.Bars,
        Padding: Metric.Inset,
        Width: BarsWidth },
    Caption(`HUD bars   ${value} / ${maximum}`, { Color: "#202020" }),
    ...BarExamples.map(([ label, barKind ]: typeof BarExamples[number]) => h(C.Row, { Align: "center",
        Gap: Metric.RowGap,
        key: barKind }, Caption(label, { Width: 44 }),
    h(C.Bar, { Kind: barKind,
        Maximum: maximum,
        Value: value }))),
    h(C.Row, { Align: "center",
        Gap: Metric.RowGap }, Caption(name, { Width: 44 }),
    h(C.Bar, { Kind: kind,
        Maximum: maximum,
        Value: value })),
    h(C.Row, { Gap: Metric.RowGap },
        Labeled("-1", { Height: Metric.CompactButton,
            OnActivate: () => setValue((current: number) => current - 1),
            Width: 36 }),
        Labeled("+1", { Height: Metric.CompactButton,
            OnActivate: () => setValue((current: number) => current + 1),
            Width: 36 }),
        Labeled("Max", { Height: Metric.CompactButton,
            OnActivate: () => setMaximum((current: number) => current === 20 ? 10 : current === 10 ? 0 : 20),
            Width: 48 }),
        Labeled("Next style", { Height: Metric.CompactButton,
            OnActivate: () => setSample((current: number) => (current + 1) % BarExamples.length),
            Width: 84 }))));
}

/**
 * Shares an empty slot, flat item, cube and a slot whose item and quantity cycle together.
 *
 * @category Constructor
 * @since 1.0.25
 */
function InventorySpecimens(): ReactElement
{
    const [ step, setStep ] = React.useState(0);
    return h(Card, { Height: Height.Inventory,
        Title: "Inventory slots",
        Top: Top.Inventory,
        X: Center.Inventory },
    h(C.ThemeProvider, { Tokens: { Foreground: "#FFFFFF" } },
        h(C.Row, { Gap: 4 },
            h(C.Slot, null),
            h(C.Slot, null, h(C.ItemStack, { Item: "minecraft:stick",
                Presentation: "flat" })),
            h(C.Slot, null, h(C.ItemStack, { Item: "minecraft:grass_block",
                Presentation: "block",
                Quantity: 64 })),
            h(C.Slot, null, step === 0
                ? h(C.ItemStack, { Item: "minecraft:cobblestone",
                    Presentation: "block",
                    Quantity: 16 })
                : step === 1 && h(C.ItemStack, { Item: Item.Key,
                    Presentation: "flat" })))),
    Labeled("Cycle last slot", { OnActivate: (): void => setStep((value: number) => (value + 1) % 3) }));
}

/**
 * The shared scene rendered once for every player.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Scene(props: { readonly Seat: Access.Controller;
    readonly OnLock: (viewerId: string) => void; }): ReactElement
{
    return h(C.ThemeProvider, { theme: "light" },
        h(Controls),
        h(Seats, props),
        h(List),
        h(PracticeControls),
        h(TextSpecimens),
        h(FrameSpecimen),
        h(BarSpecimens),
        h(InventorySpecimens),
        h(C.View, {
            Dimension,
            PixelsPerBlock,
            Transform: Panel(Center.Gallery, Width, Top.Gallery),
            Width
        }, h(C.Panel, { Padding: Metric.Inset,
            Width }, Caption("Canvas art and glyphs below", { Color: "#202020" }))));
}

/**
 * Describes a pointer state in a few words.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Describe(state: Pointer.State | undefined): string
{
    if (!state)
    {
        return "nothing";
    }

    const type = state.Target.Type.replace(/^bedform:/u, "");
    const part = state.Target.Part === "track" ? " track" : "";
    const status = state.Eligible ? "ready" : state.Denial ?? "not interactive";
    return `${type}${part}, ${state.Target.Distance.toFixed(1)} blocks, ${status}`;
}

/**
 * A private panel, shown only to its own player, that tracks that player's pointer.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Status(props: { readonly AlternateInventory: boolean;
    readonly Name: string;
    readonly PlayerId: string;
    readonly Tracker: () => Pointer.Tracker | undefined; }): ReactElement
{
    const subscribe = React.useCallback((notify: () => void): (() => void) =>
        props.Tracker()?.Subscribe(() => notify()) ?? ((): void => undefined), [ props ]);
    const aim = React.useSyncExternalStore(subscribe,
        (): string => Describe(props.Tracker()?.Get(props.PlayerId)));
    return h(C.ThemeProvider, { theme: "light" },
        h(Card, { Height: StatusPlate.Height,
            Title: `Only ${props.Name} sees this`,
            Top: Top.Status,
            X: Center.Status },
        Caption("You are aiming at:"),
        Caption(aim, { Color: "#1F5FBF" }),
        Caption("Use up close, or draw and release your bow.", { Color: "#555555" }),
        h(C.Row, { Align: "center",
            Gap: 4 },
        h(C.Slot, null, h(C.ItemStack, {
            Item: props.AlternateInventory ? "minecraft:grass_block" : "minecraft:emerald",
            Presentation: props.AlternateInventory ? "block" : "flat"
        })),
        Caption("Private item"))));
}
