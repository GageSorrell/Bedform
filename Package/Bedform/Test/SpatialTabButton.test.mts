/**
 * Qualifies TabButton appearances, per-appearance defaults, reactivity, validation, icon content, hit
 * bounds and cleanup, and their parity with BedformCanvas's crafting-screen references.
 *
 * @module bedform/Test/SpatialTabButton.test
 *
 * @file      SpatialTabButton.test.mts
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
import assert from "node:assert/strict";
import { test } from "node:test";

const h = React.createElement;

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
    const viewer = { id: "tab",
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
    await fixture.Scene.System.Until(() => fixture.Root.Layout!.Revision > previous.Revision ||
        fixture.Scene.Errors.length > 0);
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
 * Wraps tab buttons in a framed panel's Tabs strip.
 *
 * @category Testing
 * @since 1.0.0
 */
function Strip(...tabs: Array<React.ReactNode>): React.ReactNode
{
    return h(C.View, { Dimension: "test:world",
        Width: 200 },
    h(C.FramedPanel, { Width: 160,
        Height: 60 },
    h(C.Tabs, { Overlap: 4 }, ...tabs)));
}

/**
 * The committed TabButtons, in tree order.
 *
 * @category Testing
 * @since 1.0.0
 */
function TabsOf(layout: Layout.Result): Array<Layout.Item>
{
    return layout.Items.filter((item) => item.Type === Kind.TabButton);
}

test("appearance defaults to recipe and both literals follow the crafting-screen geometry", async () =>
{
    const fixture = await Fixture(Strip(
        h(C.TabButton, { key: "recipe" }, h(C.Text, null, "R")),
        h(C.TabButton, { appearance: "subtle",
            key: "documentation" }, h(C.Image, { Source: C.TabIcon.Documentation })),
        h(C.TabButton, { appearance: "subtle",
            key: "close",
            Width: 20,
            Padding: 1 }, h(C.Image, { Source: C.TabIcon.Close }))
    ));
    try
    {
        assert.deepEqual(fixture.Scene.Errors, []);
        const [ recipe, documentation, close ] = TabsOf(fixture.Root.Layout!);
        assert.equal(recipe!.Props.appearance, "recipe");
        assert.deepEqual([ recipe!.Bounds.Width, recipe!.Bounds.Height ],
            [ C.TabButtonSize.recipe.Width, C.TabButtonSize.recipe.Height ]);
        assert.equal(recipe!.Props.BackgroundColor, C.Theme.Dark.Control);
        assert.equal(documentation!.Props.appearance, "subtle");
        assert.deepEqual([ documentation!.Bounds.Width, documentation!.Bounds.Height ], [ 15, 15 ]);
        assert.equal(documentation!.Props.Padding, 0);
        assert.equal(documentation!.Props.BackgroundColor, undefined, "a subtle square rests transparent");
        assert.deepEqual([ close!.Bounds.Width, close!.Props.Padding ], [ 20, 1 ], "explicit props win");

        // The native icon fills a default square exactly, and content centers in larger tabs.
        const icons = fixture.Root.Layout!.Items.filter((item) => item.Type === Kind.Image);
        assert.deepEqual(icons[0]!.Bounds, documentation!.Bounds);
        assert.equal(icons[1]!.Bounds.X - close!.Bounds.X, (20 - 15) / 2);
        const label = fixture.Root.Layout!.Items.find((item) => item.Type === Kind.Text)!;
        assert.equal(label.Text!.Font, C.TextFont.Legacy, "tab labels default to Legacy");
        const middle = label.Bounds.X + label.Bounds.Width / 2;
        assert.ok(Math.abs(middle - (recipe!.Bounds.X + recipe!.Bounds.Width / 2)) <= 0.5);

        // Each tab stands four pixels into its frame, and its hit region is exactly its bounds.
        const frame = fixture.Root.Layout!.Items.find((item) => item.Type === Kind.FramedPanel)!;
        for (const tab of [ recipe!, documentation!, close! ])
        {
            assert.equal(tab.Bounds.Y + tab.Bounds.Height, frame.Bounds.Y + 4);
            const view = fixture.Root.Layout!.Views[0]!.Id;
            const control = (X: number, Y: number) => Pointer.Regions(fixture.Root.Layout!, view, { X,
                Y })
                .map((region) => Pointer.ControlOf(fixture.Root.Layout!, region)?.Id)
                .find((id) => id !== undefined);
            const { X, Y, Width, Height } = tab.Bounds;
            for (const [ x, y ] of [ [ X + 0.25, Y + 0.25 ], [ X + Width - 0.25, Y + Height - 0.25 ],
                [ X + Width / 2, Y + Height / 2 ] ])
            {
                assert.equal(control(x!, y!), tab.Id, "the whole tab is its hit target");
            }

            for (const [ x, y ] of [ [ X - 0.25, Y + Height / 2 ], [ X + Width + 0.25, Y + Height / 2 ],
                [ X + Width / 2, Y - 0.25 ] ])
            {
                assert.notEqual(control(x!, y!), tab.Id, "nothing outside the tab targets it");
            }
        }
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }
});

test("appearance, selection, disabled state and labels are reactive without remounting", async () =>
{
    const tree = (appearance: C.TabButtonAppearance, selected: boolean, disabled: boolean, label: string) =>
        Strip(h(C.TabButton, { appearance,
            Selected: selected,
            Disabled: disabled,
            Label: label,
            key: "tab" }, h(C.Image, { Source: C.TabIcon.Close,
            key: "icon" })));
    const fixture = await Fixture(tree("recipe", false, false, "Recipes"));
    try
    {
        const [ before ] = TabsOf(fixture.Root.Layout!);
        const icon = fixture.Root.Layout!.Items.find((item) => item.Type === Kind.Image)!;
        const layout = await Rerender(fixture, tree("subtle", true, true, "Close"));
        assert.deepEqual(fixture.Scene.Errors, []);
        const [ after ] = TabsOf(layout);
        assert.equal(after!.Id, before!.Id);
        assert.equal(layout.Items.find((item) => item.Type === Kind.Image)!.Id, icon.Id);
        assert.deepEqual([ after!.Props.appearance, after!.Props.Selected, after!.Props.Disabled,
            after!.Props.Label ], [ "subtle", true, true, "Close" ]);
        assert.deepEqual([ after!.Bounds.Width, after!.Bounds.Height ], [ 15, 15 ],
            "appearance defaults follow the new appearance");
        assert.equal(after!.Props.BackgroundColor, undefined);
        const back = TabsOf(await Rerender(fixture, tree("recipe", false, false, "Recipes")))[0]!;
        assert.deepEqual([ back.Id, back.Bounds.Width, back.Bounds.Height ], [ before!.Id, 25, 27 ]);
    }
    finally
    {
        await fixture.Runtime.Dispose();
    }

    assert.equal(fixture.Root.Disposed, true);
    assert.deepEqual(fixture.Scene.Errors, []);
});

test("invalid appearances, state types, labels, placement and bare text are rejected", async () =>
{
    const one = (props: Record<string, unknown>) => Strip(h(C.TabButton, props as C.TabButtonProps));
    assert.match(await Failure(one({ appearance: "pause" })), /Invalid TabButton appearance/u);
    assert.match(await Failure(one({ Selected: "yes" })), /Invalid Selected/u);
    assert.match(await Failure(one({ Disabled: 1 })), /Invalid Disabled/u);
    assert.match(await Failure(one({ Label: " " })), /Label must be a nonempty string/u);
    assert.match(await Failure(one({ Label: 3 })), /Label must be a nonempty string/u);
    assert.match(await Failure(h(C.View, { Dimension: "test:world" },
        h(C.Panel, null, h(C.TabButton, null)))), /TabButton requires Tabs/u);
    assert.match(await Failure(h(C.View, { Dimension: "test:world" },
        h(C.FramedPanel, null, h(C.TabButton, null)))), /TabButton requires Tabs/u);
    assert.match(await Failure(Strip(h(C.TabButton, null, "Close" as never))),
        /Display text must be wrapped in Text/u);
});

test("tab icons and default sizes match BedformCanvas's generated crafting-screen contracts", () =>
{
    assert.deepEqual(C.TabIcon.Documentation, WidgetImages.SubtleDocumentationIcon.Image);
    assert.deepEqual(C.TabIcon.Close, WidgetImages.SubtleCloseIcon.Image);
    assert.ok(Object.isFrozen(C.TabIcon) && Object.isFrozen(C.TabIcon.Close));
    const { Recipe, Subtle } = WidgetStyle.TabButton;
    assert.deepEqual(C.TabButtonSize.recipe, { Width: Recipe.Width,
        Height: Recipe.Height });
    assert.deepEqual(C.TabButtonSize.subtle, { Width: Subtle.Width,
        Height: Subtle.Height });
    assert.deepEqual([ C.TabIcon.Close.Width, C.TabIcon.Close.Height ], [ Subtle.Width, Subtle.Height ]);
});
