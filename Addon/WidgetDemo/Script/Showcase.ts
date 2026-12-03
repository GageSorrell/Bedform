/**
 * Reusable framed component showcases and their positions along the original walking strip.
 *
 * @module @sorrell/widget-demo/Script/Showcase
 *
 * @file      Showcase.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as C from "../../../Package/Bedform/Source/Spatial/Components.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import { Floor, Panel, PixelsPerBlock, Strip, Toolbar, ToolbarLayerDepth } from "./Scene.js";
import { Item } from "./Keys.js";
import type { ReactElement } from "../../../Package/Bedform/Source/Spatial/React/index.js";
import { WidgetImages } from "../../BedformCanvas/Public/Widget.Generated.js";

const h = React.createElement;
const Dimension = "minecraft:overworld";
const Width = 176;
const Top = Floor + 3.1;
const Z = Strip.To.z + 1;

/**
 * Stations in walking order from the east end of the strip to its west end.
 *
 * @category Constant
 * @since 1.0.31
 */
export const Stations = Object.freeze([
    "View", "Panel", "Row", "Column", "Text", "Image", "Slot", "ItemStack", "ScrollView", "Button",
    "Toggle", "Slider", "Path and Edge", "Input", "TextArea", "Mob", "Callout", "Divider", "Bar",
    "InputScope", "Tabs", "TabButton", "FramedPanel", "TitledPanel", "Modal", "ThemeProvider"
] as const);

/**
 * One public spatial component showcased along the strip.
 *
 * @category Model
 * @since 1.0.31
 */
export type Station = typeof Stations[number];

/**
 * Returns the center of a station, reading east to west while facing the exhibits.
 *
 * @category Getter
 * @since 1.0.31
 */
export function CenterOf(name: Station): number
{
    const margin = 2;
    const east = Strip.To.x + 1 - margin;
    const west = Strip.From.x + margin;
    return east - Stations.indexOf(name) * (east - west) / (Stations.length - 1);
}

/**
 * A single readable line using the demo's native bitmap typeface.
 *
 * @category Constructor
 * @since 1.0.31
 */
function Text(value: string, props: C.TextProps = {}): ReactElement<C.TextProps>
{
    return h(C.Text, { Font: C.TextFont.Legacy,
        ...props }, value);
}

/**
 * A case within an exhibit with its own subtitle and sample widgets.
 *
 * @category Constructor
 * @since 1.0.31
 */
function Section(title: string, ...examples: ReadonlyArray<ReactElement>): ReactElement
{
    return h(C.Column, { Align: "stretch",
        Gap: 2 }, Text(title, { Color: "#454545" }), ...examples);
}

/**
 * The common frame, component-name title, and case layout. An optional tab strip attaches directly
 * to the frame so Tabs and TabButton can be demonstrated in their normal layout context.
 *
 * @category Constructor
 * @since 1.0.31
 */
export function Template(props: { readonly Name: Station;
    readonly Variant?: C.FrameVariant;
    readonly Tabs?: ReactElement;
    readonly children?: C.Child; }): ReactElement
{
    return h(C.View, { Dimension,
        // A shallow layer spacing keeps the toolbar backing flush behind the frame's top edge.
        ...props.Tabs ? { LayerDepth: ToolbarLayerDepth } : {},
        PixelsPerBlock,
        Transform: Panel(CenterOf(props.Name), Width, Top, Z),
        Width }, h(C.FramedPanel, { Align: "stretch",
        Gap: 6,
        Variant: props.Variant,
        Width }, props.Tabs, Text(props.Name, { Color: "#202020",
        TextAlign: "center" }), h(C.Divider, { Color: "#777777",
        Length: Width - 16 }), props.children));
}

/**
 * A sample button with an explicit centered label.
 *
 * @category Constructor
 * @since 1.0.31
 */
function Button(label: string, props: C.ButtonProps = {}): ReactElement
{
    return h(C.Button, { Align: "center",
        Height: 20,
        Justify: "center",
        ...props }, Text(label));
}

/**
 * Side-by-side inventory cells for flat icons and cubic stacks.
 *
 * @category Constructor
 * @since 1.0.31
 */
function Inventory(): ReactElement
{
    return h(C.Row, { Gap: 4 },
        h(C.Slot, null, h(C.ItemStack, { Item: "minecraft:stick",
            Presentation: "flat" })),
        h(C.Slot, null, h(C.ItemStack, { Item: "minecraft:grass_block",
            Presentation: "block",
            Quantity: 64 })));
}

/**
 * Shows all three curve degrees and a cubic endpoint that can be repositioned with Use.
 *
 * @category Constructor
 * @since 1.0.46
 */
function CurveExhibit(): ReactElement
{
    const [ endpoint, setEndpoint ] = React.useState<C.LocalPoint>({ X: 129,
        Y: 25 });
    return h(Template, { Name: "Path and Edge" },
        Section("Linear and quadratic paths", h(C.Path, { Color: "#18599C",
            Height: 12,
            Points: [ { X: 10,
                Y: 8 }, { X: 69,
                Y: 4 } ],
            Width: 150 }), h(C.Path, { Color: "#18599C",
            Height: 36,
            Points: [ { X: 10,
                Y: 30 }, { X: 67,
                Y: 5 }, { X: 129,
                Y: 30 } ],
            Width: 150 })),
        Section("Use on the arrowhead", h(C.Edge, { Color: "#9D371D",
            Height: 58,
            OnEndpointChange: setEndpoint,
            Points: [ { X: 12,
                Y: 41 }, { X: 42,
                Y: 5 }, { X: 87,
                Y: 52 }, endpoint ],
            Thickness: 3,
            Width: 150 }), Text("Aim, then Use to place")));
}

/**
 * Demonstrates modal input isolation and the difference between closing and confirming.
 *
 * @category Constructor
 * @since 1.0.45
 */
function ModalExhibit(): ReactElement
{
    const modal = React.useRef<C.ModalHandle>(null);
    const [ count, setCount ] = React.useState(1);
    return h(Template, { Name: "Modal" },
        Section("Shared counter", Text(`Count: ${count}`),
            h(C.Row, { Gap: 4 },
                Button("Add one", { OnActivate: () => setCount((current: number) => current + 1) }),
                Button("Reset...", { OnActivate: () => modal.current?.Open() }))),
        h(C.Modal, {
            Action: {
                Label: "Reset",
                OnActivate: (): void =>
                {
                    setCount(0);
                    modal.current?.Close();
                }
            },
            Title: "Reset counter?",
            ref: modal
        }, Text("Set the count to zero?")));
}

/**
 * A mounted station with shared interactive state for visitors standing at the same exhibit.
 *
 * @category Constructor
 * @since 1.0.31
 */
export function Exhibit({ Name }: { readonly Name: Station }): ReactElement
{
    const [ selected, setSelected ] = React.useState(false);
    const [ value, setValue ] = React.useState(0.5);
    const [ steppedValue, setSteppedValue ] = React.useState(0.5);
    const [ offset, setOffset ] = React.useState(0);
    const [ action, setAction ] = React.useState("");
    const [ variant, setVariant ] = React.useState<C.FrameVariant>("crafting");
    const modal = React.useRef<C.ModalHandle>(null);
    const [ name, setName ] = React.useState("");
    const [ motto, setMotto ] = React.useState("Edit me");
    const [ notes, setNotes ] = React.useState("");
    const [ secret, setSecret ] = React.useState("Hidden while edited");
    const [ status, setStatus ] = React.useState("");
    const editing = (label: string): Pick<C.InputProps, "OnFocus" | "OnBlur"> => ({
        OnBlur: (outcome: C.EditOutcome): void => setStatus(`${label}: ${outcome}`),
        OnFocus: (): void => setStatus(`${label}: editing`)
    });
    const activate = (label: string): C.ButtonProps["OnActivate"] => () => setAction(label);
    const frame = (...sections: ReadonlyArray<ReactElement>): ReactElement =>
        h(Template, { Name }, ...sections);

    switch (Name)
    {
        case "Modal":
            return h(ModalExhibit);
        case "Path and Edge":
            return h(CurveExhibit);
        case "View":
            return frame(Section("World-space view", Text("64 layout pixels per block")),
                Section("Local coordinates", h(C.Panel, { Height: 22,
                    Width: 130 }, h(C.Text, { Position: "absolute",
                    X: 8,
                    Y: 4 }, "Offset (8, 4)"))));
        case "Panel":
            return frame(Section("Horizontal flow", h(C.Panel, { BackgroundColor: "#E6E8EB",
                Direction: "row",
                Gap: 6,
                Padding: 4 }, Text("First"), Text("Second"))),
            Section("Vertical flow", h(C.Panel, { BackgroundColor: "#E6E8EB",
                Gap: 2,
                Padding: 4 }, Text("First"), Text("Second"))));
        case "Row":
            return frame(Section("Gap and alignment", h(C.Row, { Align: "center",
                Gap: 8 }, Button("A", { Width: 35 }), Button("B", { Height: 28,
                Width: 42 }), Button("C", { Width: 35 }))));
        case "Column":
            return frame(Section("Stacked and stretched", h(C.Column, { Align: "stretch",
                Gap: 4 }, Button("First"), Button("Second"), Button("Third"))));
        case "Text":
            return frame(Section("Legacy and Mojangles", Text("Mojangles bitmap font"),
                Text("Mojangles / Ω", { Font: C.TextFont.Mojangles })),
            Section("Minecraft Ten", Text("MINECRAFT TEN", { Font: C.TextFont.Ten })));
        case "Image":
            return frame(Section("Native size and enlarged", h(C.Row, { Align: "center",
                Gap: 12 }, h(C.Image, { Source: WidgetImages.HealthFull.Image }),
            h(C.Image, { Height: 27,
                Source: WidgetImages.HealthFull.Image,
                Width: 27 }))));
        case "Slot":
            return frame(Section("Empty slot", h(C.Slot, null)), Section("Occupied slots", h(Inventory)));
        case "ItemStack":
            return frame(Section("Flat icon and block stack", h(Inventory)));
        case "ScrollView":
            return frame(Section("Scroll with Use or the arrows", h(C.ScrollView, { Arrows: true,
                Height: 56,
                OnScroll: (point: C.LocalPoint): void => setOffset(point.Y),
                ScrollY: offset,
                Width: 154,
                scrollbarVisibility: "always"
            }, ...[ "First", "Second", "Third", "Fourth", "Fifth", "Sixth" ].map((label: string) =>
                h(C.Text, { Height: 16,
                    key: label }, label)))));
        case "Button":
            return frame(Section("Gray and light-blue hover", Button("Play", { OnActivate: activate("Play"),
                hoverColor: "light-blue" })),
            Section("Purple", Button("Realms", { OnActivate: activate("Realms"),
                variant: "purple" })),
            Section("Raised and disabled", h(C.Row, { Gap: 4 },
                Button("Raised", { OnActivate: activate("Raised"),
                    Width: 75,
                    appearance: "raised" }),
                Button("Disabled", { Disabled: true,
                    Width: 75 }))), Text(action || "Choose a button"));
        case "Toggle":
            return frame(Section("Controlled on and off", h(C.Toggle, { Checked: selected,
                OnChange: setSelected,
                Padding: { Bottom: 5,
                    Left: 38,
                    Right: 4,
                    Top: 5 } }, Text(selected ? "On" : "Off"))),
            Section("Disabled", h(C.Toggle, { Checked: true,
                Disabled: true })));
        case "Slider":
            return frame(Section("Use or drag to adjust", h(C.Slider, { OnChange: setValue,
                Padding: 0,
                Value: value }), Text(`${Math.round(value * 100)}%`)),
            Section("Adjust in 10% steps", h(C.Slider, { OnChange: setSteppedValue,
                Padding: 0,
                Step: 0.1,
                Value: steppedValue }), Text(`${Math.round(steppedValue * 100)}%`)));
        case "Input":
            return frame(Section("Live while typing", h(C.Input, { EditorTitle: "Your name",
                MaxLength: 24,
                OnChange: setName,
                Placeholder: "Use to type a name",
                Value: name,
                Width: 160,
                ...editing("Name") })),
            Section("Unchanged while editing", h(C.Input, { EditingDisplay: "unchanged",
                EditorTitle: "Motto",
                OnChange: setMotto,
                Value: motto,
                Width: 160,
                ...editing("Motto") })),
            Section("Disabled", h(C.Input, { Disabled: true,
                Value: "Read only",
                Width: 160 })), Text(status || "Use a field to edit it"));
        case "TextArea":
            return frame(Section("Live, wrapping lines", h(C.TextArea, { EditorTitle: "Notes",
                OnChange: setNotes,
                Placeholder: "Use to write a note",
                Rows: 3,
                Value: notes,
                ...editing("Notes") })),
            Section("Concealed while editing", h(C.TextArea, { EditingDisplay: "concealed",
                EditorTitle: "Secret",
                OnChange: setSecret,
                Rows: 2,
                Value: secret,
                ...editing("Secret") })), Text(status || "Use a field to edit it"));
        case "Mob":
            return frame(Section("Mob type and footprint",
                h(C.Mob, { BackgroundColor: "#AAAAAA",
                    Height: 26,
                    Type: "minecraft:chicken",
                    Width: 26 }), Text("Chicken, 26 × 26 pixels"),
                Text("Private native preview")));
        case "Callout":
            return frame(Section("Note and warning",
                h(C.Callout, { Kind: "Note" }, Text("Informational message")),
                h(C.Callout, { Kind: "Warning" }, Text("Pay attention here"))));
        case "Divider":
            return frame(Section("Horizontal", h(C.Divider, { Length: 156,
                Thickness: 2 })),
            Section("Vertical", h(C.Row, { Align: "center",
                Gap: 4 }, Text("Left"), h(C.Divider, { Length: 24,
                Orientation: "vertical" }), Text("Right"))));
        case "Bar":
            return frame(Section("Health and armor", h(C.Bar, { Kind: "health",
                Maximum: 20,
                Value: value * 20 }), h(C.Bar, { Kind: "armor",
                Maximum: 20,
                Value: value * 20 })),
            Section("Experience", h(C.Bar, { Kind: "experience",
                Maximum: 20,
                Value: value * 20,
                Width: 156 }), Button("Change value", {
                OnActivate: () => setValue(value >= 1 ? 0 : value + 0.25)
            })));
        case "InputScope":
            return frame(Section("Hold the Widget Key", h(C.InputScope, { RequiredItem: Item.Key },
                Button("Key required", { OnActivate: activate("Key accepted") }))),
            Section("Outside the scope", Button("Open to all", { OnActivate: activate("Open button used") })),
            Text(action || "Try both buttons"));
        case "Tabs":
        case "TabButton":
            return h(Template, { Name,
                Tabs: h(C.Tabs, Toolbar, h(C.TabButton, { Label: "Recipe book",
                    OnActivate: () => setSelected(!selected),
                    Selected: selected,
                    key: "recipe" }, h(C.Image, { Source: C.TabIcon.RecipeBook })),
                h(C.TabButton, { Label: "How to Play",
                    OnActivate: activate("Documentation opened"),
                    appearance: "subtle",
                    key: "documentation" }, h(C.Image, { Source: C.TabIcon.Documentation })),
                h(C.TabButton, { Label: "Close",
                    OnActivate: activate("Close pressed"),
                    appearance: "subtle",
                    key: "close" }, h(C.Image, { Source: C.TabIcon.Close }))) },
            Section(Name === "Tabs" ? "Attached tab strip" : "Recipe selector",
                Text(selected ? "Recipe selected" : "Recipe unselected")),
            Section("Subtle actions", Text(action || "Try the ? and x icons")));
        case "FramedPanel":
            return h(Template, { Name,
                Variant: variant }, Section("Crafting and furnace frames",
                Button(variant === "crafting" ? "Show furnace" : "Show crafting", {
                    OnActivate: () => setVariant(variant === "crafting" ? "furnace" : "crafting")
                })),
            Section("Modal", Button("Open modal", { OnActivate: () => modal.current?.Open() }),
                Text(action || "Choose an action in the modal")),
            h(C.Modal, { Action: { Label: "Confirm",
                OnActivate: (): void =>
                {
                    setAction("Confirmed");
                    modal.current?.Close();
                } },
            Title: "Confirm change",
            ref: modal }, Text("Apply the change?")));
        case "TitledPanel":
            return h(React.Fragment, null, frame(Section("Title and body below")),
                h(C.View, { Dimension,
                    PixelsPerBlock,
                    Transform: Panel(CenterOf(Name), Width, Floor + 2.12, Z),
                    Width }, h(C.TitledPanel, {
                    Title: Text("Example title", { Color: "#202020" }),
                    Width }, Text("Example body", { Color: "#FFFFFF" }))));
        case "ThemeProvider":
            return frame(Section("Light and dark", h(C.ThemeProvider, { theme: "light" },
                h(C.Panel, { Padding: 4 }, Text("Light theme"))),
            h(C.ThemeProvider, { theme: "dark" },
                h(C.Panel, { Padding: 4 }, Text("Dark theme")))));
    }
}
