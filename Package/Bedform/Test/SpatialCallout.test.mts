/**
 * Qualifies GFM Callout styling, readability and reactivity, and Divider geometry, color and inertness.
 *
 * @module bedform/Test/SpatialCallout.test
 *
 * @file      SpatialCallout.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as C from "../Source/Spatial/Components.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import { WidgetImages, WidgetStyle } from "../../../Addon/BedformCanvas/Public/Widget.generated.js";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import type { TintInput } from "../Source/Canvas/Color.js";
import assert from "node:assert/strict";
import { test } from "node:test";

const Kinds = [ "Note", "Tip", "Important", "Warning", "Caution" ] as const;
const Modes = [ "light", "dark" ] as const;

/**
 * Runs a widget against the shared renderer and strict spatial schema.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Fixture(element: React.ReactNode): Promise<{
    Scene: Scene;
    Root: Renderer.Root;
    Runtime: Renderer.Runtime;
}>
{
    const scene = new Scene();
    const viewer = { id: "callout",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    root.Render(element);
    await scene.System.Until(() => !!root.Layout || root.Disposed || scene.Errors.length > 0);
    return { Scene: scene,
        Root: root,
        Runtime: runtime };
}

/**
 * Rerenders and waits for the next committed layout.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Rerender(
    fixture: Awaited<ReturnType<typeof Fixture>>,
    element: React.ReactNode
): Promise<Layout.Result>
{
    const previous = fixture.Root.Layout!;
    fixture.Root.Render(element);
    await fixture.Scene.System.Until(() => fixture.Root.Layout!.Revision > previous.Revision);
    return fixture.Root.Layout!;
}

/**
 * Renders an element that must fail and returns the reported error message.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Failure(element: React.ReactNode): Promise<string>
{
    const fixture = await Fixture(element);
    try
    {
        await fixture.Scene.System.Until(() => fixture.Scene.Errors.length > 0);
        const cause = fixture.Scene.Errors[0]!.Cause;
        return cause instanceof Error ? cause.message : String(cause);
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }
}

/**
 * Wraps content in a themed View.
 *
 * @category Testing
 * @since 1.0.0
 */
function Themed(mode: "light" | "dark", ...children: Array<React.ReactNode>): React.ReactNode
{
    return React.createElement(C.ThemeProvider, { theme: mode },
        React.createElement(C.View, { Dimension: "test:world",
            Width: 200 }, ...children));
}

/**
 * Builds a callout with one body Text.
 *
 * @category Testing
 * @since 1.0.0
 */
function Alert(kind: C.CalloutKind, props: Partial<C.CalloutProps> = {}): React.ReactNode
{
    return React.createElement(C.Callout, { Kind: kind,
        Width: 120,
        ...props }, React.createElement(C.Text, null, "body"));
}

/**
 * The parts of one committed callout.
 *
 * @category Testing
 * @since 1.0.0
 */
interface Parts
{
    readonly Frame: Layout.Item;
    readonly Body: Layout.Item;
    readonly Icon: Layout.Item;
    readonly Heading: Layout.Item;
    readonly Text: Layout.Item;
}

/**
 * Locates the frame, body, icon, heading Text and body Text of the first callout.
 *
 * @category Testing
 * @since 1.0.0
 */
function PartsOf(layout: Layout.Result): Parts
{
    const frame = layout.Items.find((item) => item.Type === Kind.Callout)!;
    const body = layout.Items.find((item) => item.Type === Kind.Content && item.ParentId === frame.Id)!;
    const icon = layout.Items.find((item) => item.Type === Kind.Image)!;
    const slot = layout.Items.find((item) => item.Type === Kind.Heading)!;
    const heading = layout.Items.find((item) => item.Type === Kind.Text && item.ParentId === slot.Id)!;
    const text = layout.Items.find((item) => item.Text?.Value === "body")!;
    return { Body: body,
        Frame: frame,
        Heading: heading,
        Icon: icon,
        Text: text };
}

/**
 * Relative luminance of a #RRGGBB color, per WCAG 2.
 *
 * @category Testing
 * @since 1.0.0
 */
function Luminance(color: TintInput): number
{
    assert.equal(typeof color, "string");
    const [ red, green, blue ] = [ 1, 3, 5 ].map((index: number) =>
    {
        const channel = parseInt((color as string).slice(index, index + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/**
 * WCAG 2 contrast ratio between two opaque colors.
 *
 * @category Testing
 * @since 1.0.0
 */
function Contrast(a: TintInput, b: TintInput): number
{
    const [ light, dark ] = [ Luminance(a), Luminance(b) ].sort((x: number, y: number) => y - x);
    return (light! + 0.05) / (dark! + 0.05);
}

test("every callout kind has a distinct accent frame, tinted icon and heading in both themes", async () =>
{
    for (const mode of Modes)
    {
        const tokens = mode === "light" ? C.Theme.Light.Callout : C.Theme.Dark.Callout;
        const accents = new Set<TintInput>();
        const icons = new Set<string>();
        for (const kind of Kinds)
        {
            const fixture = await Fixture(Themed(mode, Alert(kind)));
            try
            {
                const parts = PartsOf(fixture.Root.Layout!);
                const accent = tokens[kind];
                accents.add(accent);
                icons.add((parts.Icon.Props.Source as { Particle: string }).Particle);
                assert.equal(parts.Frame.Props.BackgroundColor, accent);
                assert.equal(parts.Frame.Props.Kind, kind);
                assert.equal(parts.Body.Props.BackgroundColor, tokens.Surface);
                assert.deepEqual(parts.Frame.Props.Padding, { Top: 1,
                    Right: 1,
                    Bottom: 1,
                    Left: 3 });
                assert.equal(parts.Body.Bounds.X - parts.Frame.Bounds.X, tokens.AccentWidth);
                assert.equal(parts.Body.Bounds.Y - parts.Frame.Bounds.Y, tokens.FrameWidth);
                assert.equal(
                    parts.Frame.Bounds.X + parts.Frame.Bounds.Width -
                        (parts.Body.Bounds.X + parts.Body.Bounds.Width),
                    tokens.FrameWidth
                );
                assert.equal(parts.Icon.Props.Source, C.CalloutIcon[kind]);
                assert.equal(parts.Icon.Props.Color, accent);
                assert.equal(parts.Icon.Bounds.Width, 7);
                assert.equal(parts.Heading.Text!.Value, kind);
                assert.equal(parts.Heading.Text!.Runs[0]!.Color, accent);
                assert.equal(parts.Text.Text!.Runs[0]!.Color, tokens.Foreground);
                assert.ok(parts.Heading.Bounds.X > parts.Icon.Bounds.X + parts.Icon.Bounds.Width);
                assert.ok(parts.Text.Bounds.Y >= parts.Heading.Bounds.Y + parts.Heading.Bounds.Height);
                assert.deepEqual(fixture.Scene.Errors, []);
            }
            finally
            {
                await fixture.Runtime.Dispose();
            }
        }

        assert.equal(accents.size, Kinds.length);
        assert.equal(icons.size, Kinds.length);
    }
});

test("callout heading, body and icon colors are readable on their surface in both themes", () =>
{
    for (const tokens of [ C.Theme.Light.Callout, C.Theme.Dark.Callout ])
    {
        assert.ok(Contrast(tokens.Foreground, tokens.Surface) >= 7, `body ${String(tokens.Foreground)}`);
        for (const kind of Kinds)
        {
            // Mojangles headings are small text, so they need the WCAG AA text ratio, not the large-text one.
            assert.ok(Contrast(tokens[kind], tokens.Surface) >= 4.5, `${kind} on ${String(tokens.Surface)}`);
        }
    }

    for (const [ theme, background ] of [
        [ C.Theme.Light, C.Theme.Light.Background ],
        [ C.Theme.Dark, C.Theme.Dark.Background ]
    ] as const)
    {
        // The divider stays visible as a non-text mark on its theme's panel.
        assert.ok(Contrast(theme.Divider, background) > 1.5);
    }
});

test("callout palette and icons are the generated BedformCanvas widget resources", () =>
{
    for (const kind of Kinds)
    {
        assert.deepEqual(C.CalloutIcon[kind], WidgetImages[`Callout${kind}`].Image);
        assert.equal(C.Theme.Light.Callout[kind], WidgetStyle.Callout.Light[kind]);
        assert.equal(C.Theme.Dark.Callout[kind], WidgetStyle.Callout.Dark[kind]);
    }
});

test("kind and theme changes restyle a mounted callout without remounting it", async () =>
{
    const fixture = await Fixture(Themed("dark", Alert("Note")));
    try
    {
        const initial = PartsOf(fixture.Root.Layout!);
        const steps: Array<[ "light" | "dark", C.CalloutKind ]> = [
            [ "dark", "Warning" ],
            [ "light", "Warning" ],
            [ "light", "Caution" ],
            [ "dark", "Tip" ]
        ];
        for (const [ mode, kind ] of steps)
        {
            const tokens = mode === "light" ? C.Theme.Light.Callout : C.Theme.Dark.Callout;
            const parts = PartsOf(await Rerender(fixture, Themed(mode, Alert(kind))));
            for (const key of [ "Frame", "Body", "Icon", "Heading", "Text" ] as const)
            {
                assert.equal(parts[key].Id, initial[key].Id, `${key} keeps its identity`);
            }

            assert.equal(parts.Frame.Props.BackgroundColor, tokens[kind]);
            assert.equal(parts.Body.Props.BackgroundColor, tokens.Surface);
            assert.equal(parts.Icon.Props.Source, C.CalloutIcon[kind]);
            assert.equal(parts.Heading.Text!.Value, kind);
            assert.equal(parts.Heading.Text!.Runs[0]!.Color, tokens[kind]);
            assert.equal(parts.Text.Text!.Runs[0]!.Color, tokens.Foreground);
        }

        assert.deepEqual(fixture.Scene.Errors, []);
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }
});

test("custom headings, explicit colors, body layout and token overrides compose with Text", async () =>
{
    const custom = (color?: TintInput): React.ReactNode =>
        React.createElement(C.ThemeProvider, { theme: "light",
            Tokens: { Callout: { Surface: "#F8F8F8",
                Padding: 6 } } },
        React.createElement(C.View, { Dimension: "test:world",
            Width: 200 },
        React.createElement(C.Callout, { Kind: "Important",
            Color: color,
            Gap: 5,
            Heading: React.createElement(C.Text, null, "Read ",
                React.createElement(C.Text, { Color: "#112233" }, "this")) },
        React.createElement(C.Text, null, "body"),
        React.createElement(C.Text, { Color: "#445566" }, "explicit"))));
    const fixture = await Fixture(custom());
    try
    {
        const tokens = C.Theme.Light.Callout;
        const parts = PartsOf(fixture.Root.Layout!);
        assert.equal(parts.Heading.Text!.Value, "Read this");
        assert.deepEqual(parts.Heading.Text!.Runs.map((run) => run.Color), [ tokens.Important, "#112233" ]);
        assert.equal(parts.Body.Props.BackgroundColor, "#F8F8F8");
        assert.equal(parts.Body.Props.Padding, 6);
        assert.equal(parts.Body.Props.Gap, 5);
        assert.equal(parts.Frame.Props.BackgroundColor, tokens.Important);
        const explicit = fixture.Root.Layout!.Items.find((item) => item.Text?.Value === "explicit")!;
        assert.equal(explicit.Text!.Runs[0]!.Color, "#445566");
        const recolored = PartsOf(await Rerender(fixture, custom("#00AA00")));
        assert.equal(recolored.Frame.Props.BackgroundColor, "#00AA00");
        assert.equal(recolored.Icon.Props.Color, "#00AA00");
        assert.equal(recolored.Heading.Text!.Runs[0]!.Color, "#00AA00");
        assert.equal(recolored.Frame.Id, parts.Frame.Id);
        assert.deepEqual(fixture.Scene.Errors, []);
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }
});

test("callouts reject non-Text headings, bare body text, labels and unknown kinds", async () =>
{
    const view = (child: React.ReactNode): React.ReactNode =>
        React.createElement(C.View, { Dimension: "test:world" }, child);
    assert.match(await Failure(view(React.createElement(C.Callout, { Kind: "Note",
        Heading: "bad" as never }))), /Heading must be an explicit Text/u);
    assert.match(await Failure(view(React.createElement(C.Callout, { Kind: "Note" }, "bare" as never))),
        /wrapped in Text/u);
    assert.match(await Failure(view(React.createElement(C.Callout, { Kind: "Note",
        title: "label" } as never))), /explicit Text children/u);
    assert.match(await Failure(view(React.createElement(C.Callout, { Kind: "Danger" as never }))),
        /Invalid Callout Kind/u);
    assert.match(await Failure(view(React.createElement(C.Callout, { Kind: "Note",
        Heading: React.createElement(C.Panel) as never }))), /heading slots require/u);
    assert.match(await Failure(React.createElement(C.ThemeProvider, { Tokens: { Callout: { Padding: -1 } } },
        view(Alert("Note")))), /Callout\.Padding/u);
});

test("divider orientation, length, thickness and theme color are reactive and keep identity", async () =>
{
    const tree = (mode: "light" | "dark", props: C.DividerProps): React.ReactNode =>
        Themed(mode, React.createElement(C.Column, null,
            React.createElement(C.Panel, { Width: 10,
                Height: 10 }),
            React.createElement(C.Divider, props),
            React.createElement(C.Panel, { Width: 10,
                Height: 10 })));
    const divider = (layout: Layout.Result): Layout.Item =>
        layout.Items.find((item) => item.Type === Kind.Divider)!;
    const fixture = await Fixture(tree("dark", {}));
    try
    {
        const initial = divider(fixture.Root.Layout!);
        assert.deepEqual([ initial.Bounds.Width, initial.Bounds.Height ], [ 16, 1 ]);
        assert.equal(initial.Props.BackgroundColor, C.Theme.Dark.Divider);
        const after = fixture.Root.Layout!.Items.filter((item) => item.Type === Kind.Panel)[1]!;
        assert.equal(after.Bounds.Y, initial.Bounds.Y + 1, "the divider participates in flow layout");

        let current = divider(await Rerender(fixture, tree("light", { Orientation: "vertical",
            Length: 30,
            Thickness: 2 })));
        assert.equal(current.Id, initial.Id);
        assert.deepEqual([ current.Bounds.Width, current.Bounds.Height ], [ 2, 30 ]);
        assert.equal(current.Props.BackgroundColor, C.Theme.Light.Divider);

        current = divider(await Rerender(fixture, tree("light", { Orientation: "horizontal",
            Length: 40,
            Thickness: 3,
            Color: "#123456" })));
        assert.equal(current.Id, initial.Id);
        assert.deepEqual([ current.Bounds.Width, current.Bounds.Height ], [ 40, 3 ]);
        assert.equal(current.Props.BackgroundColor, "#123456");

        current = divider(await Rerender(fixture, tree("dark", { Length: 40,
            Width: 25 })));
        assert.deepEqual([ current.Bounds.Width, current.Bounds.Height ], [ 25, 1 ]);
        assert.equal(Pointer.Interactive(current), false);
        assert.deepEqual(fixture.Scene.Errors, []);
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }
});

test("dividers reject children, interaction callbacks and invalid geometry", async () =>
{
    const view = (child: React.ReactNode): React.ReactNode =>
        React.createElement(C.View, { Dimension: "test:world" }, child);
    const callback = { OnActivate: (): void => undefined } as never;
    assert.match(await Failure(view(React.createElement(C.Divider, callback))),
        /noninteractive/u);
    const child = React.createElement(C.Panel) as never;
    assert.match(await Failure(view(React.createElement(C.Divider, null, child))),
        /accepts no children/u);
    assert.match(await Failure(view(React.createElement(C.Divider, { Length: -1 }))), /Length/u);
    assert.match(await Failure(view(React.createElement(C.Divider, { Orientation: "diagonal" as never }))),
        /Invalid Orientation/u);
});
