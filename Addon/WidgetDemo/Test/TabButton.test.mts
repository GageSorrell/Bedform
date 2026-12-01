/**
 * Verifies the published crafting-screen tab example: committed tab geometry, recipe and subtle art in
 * every applicable state, icon ink and the particle-only paint path.
 *
 * @module @sorrell/widget-demo/Test/TabButton.test
 *
 * @file      TabButton.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures infer callback types from the public Bedform contracts. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as Access from "../../../Package/Bedform/Source/Spatial/Access.js";
import * as App from "../Script/App.ts";
import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Showcase from "../Script/Showcase.ts";
import { Depths, Tint } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { LabelColor, Paint, PoseOf, SkinParts, TabFace } from "../Script/Backend.ts";
import { WidgetImages, WidgetStyle } from "../../BedformCanvas/Public/Widget.generated.js";
import type { Hover } from "../Script/Backend.ts";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "../../../Package/Bedform/Test/SpatialRuntimeHarness.mts";
import { TabIcon } from "../../../Package/Bedform/Source/Spatial/Components.js";
import assert from "node:assert/strict";
import test from "node:test";

const Subtle = WidgetStyle.TabButton.Subtle.Documentation.Light;

/**
 * Renders the shared scene and returns the frame specimen's committed tabs.
 *
 * @category Testing
 * @since 1.0.22
 */
async function Tabs(): Promise<{ Layout: Layout.Result;
    Recipe: Layout.Item;
    Documentation: Layout.Item;
    Close: Layout.Item;
    Next: (previous: Layout.Result) => Promise<Layout.Result>;
    Stop: () => Promise<void>; }>
{
    const scene = new Scene();
    const viewer = { id: "p",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Audience: () => [ viewer ],
        Shared: true });
    root.Render(React.createElement(App.Scene, { OnLock: () => undefined,
        Seat: Access.CreateController({ MaxPlayers: 1 }) }));
    await scene.System.Until(() => !!root.Layout || root.Disposed);
    assert.deepEqual(scene.Errors, []);
    const layout = root.Layout!;
    const tabs = layout.Items.filter((item) => item.Type === Kind.TabButton);
    const named = (label: string) => tabs.find((item) => item.Props.Label === label)!;
    return { Layout: layout,
        Recipe: named("Recipe book"),
        Documentation: named("How to Play"),
        Close: named("Close"),
        Next: async (previous) =>
        {
            await scene.System.Until(() => root.Layout!.Revision > previous.Revision);
            return root.Layout!;
        },
        Stop: () => runtime.Dispose() };
}

/**
 * Paints one item, with the rest of its layout available for parent lookups.
 *
 * @category Testing
 * @since 1.0.22
 */
function Sprites(layout: Layout.Result, items: ReadonlyArray<Layout.Item>, hover: Hover)
{
    return Paint({ ...layout,
        Items: items }, hover, () => false).flatMap((group) => group.Sprites);
}

test("the frame specimen centers its tab controls on a backing that overlaps the panel", async () =>
{
    const fixture = await Tabs();
    try
    {
        const { Layout: layout, Recipe, Documentation, Close } = fixture;
        assert.deepEqual([ Recipe.Bounds.Width, Recipe.Bounds.Height ], [ 25, 27 ]);
        assert.equal(Recipe.Props.appearance, "recipe");
        const book = layout.Items.find((item) => item.ParentId === Recipe.Id)!;
        assert.equal(book.Props.Source, TabIcon.RecipeBook);
        assert.deepEqual([ book.Bounds.Width, book.Bounds.Height ], [ 17, 17 ]);
        for (const square of [ Documentation, Close ])
        {
            assert.deepEqual([ square.Bounds.Width, square.Bounds.Height ], [ 15, 15 ]);
            assert.equal(square.Props.appearance, "subtle");
            const [ icon ] = layout.Items.filter((item) => item.ParentId === square.Id);
            assert.equal(icon!.Type, Kind.Image);
            assert.deepEqual(icon!.Bounds, square.Bounds, "the native icon fills its square");
        }

        const frame = layout.Items.find((item) => item.Type === Kind.TitledPanel)!;
        for (const tab of [ Recipe, Documentation, Close ])
        {
            assert.equal(tab.Bounds.Y + tab.Bounds.Height / 2, Recipe.Bounds.Y + Recipe.Bounds.Height / 2);
            assert.equal(tab.Hidden, false);
        }

        // Every tab face is a skin actor layer, so each client switches it on its own camera hover.
        const [ recipe ] = SkinParts(Recipe)!;
        const art = Paint({ ...layout,
            Items: [ Recipe ] }, { Pressed: false }, () => false).flatMap((group) => group.Sprites);
        assert.deepEqual([ recipe!.Normal, recipe!.Hover, recipe!.Pressed ],
            [ "ButtonLightNormal", "ButtonLightHover", "ButtonLightPressed" ]);
        assert.deepEqual(recipe!.Box, { Height: Recipe.Bounds.Height - 8,
            Width: Recipe.Bounds.Width - 4,
            X: Recipe.Bounds.X + 2,
            Y: Recipe.Bounds.Y + 3 });
        assert.ok(art.length > 0 && art.every((sprite) =>
            sprite.Particle === WidgetImages.ButtonLightNormal.Image.Particle));
        const selected = { ...Recipe,
            Props: { ...Recipe.Props,
                Selected: true } };
        assert.deepEqual(SkinParts(selected)!.map((part) => [ part.Normal, part.Hover, part.Pressed ]),
            [ [ "ButtonLightPressed", "ButtonDarkPressed", "ButtonDarkPressed" ] ]);
        assert.equal(TabFace(selected, { Control: Recipe.Id,
            Pressed: false }).Art, "ButtonDarkPressed");
        for (const square of [ Documentation, Close ])
        {
            const [ part ] = SkinParts(square)!;
            assert.deepEqual(part, { Border: [ 0, 0 ],
                Box: square.Bounds,
                Hover: "SubtleTabHover",
                Pressed: "SubtleTabPressed" }, "a subtle square is transparent at rest");
            assert.equal(TabFace(square, { Pressed: false }).Fill, undefined);
            assert.equal(TabFace(square, { Control: square.Id,
                Pressed: false }).Fill, Subtle.Hover.Background);
            assert.equal(TabFace(square, { Active: () => true,
                Pressed: false }).Fill, Subtle.Pressed.Background);
            assert.ok(WidgetImages.SubtleTabHover && WidgetImages.SubtleTabPressed);
        }

        assert.equal(Recipe.Bounds.Y + Recipe.Bounds.Height, frame.Bounds.Y + 4);
        CheckBacking(layout);
    }
    finally
    {
        await fixture.Stop();
    }
});

/**
 * Checks the toolbar padding and the backing that extends behind the frame seam.
 *
 * @category Testing
 * @since 1.0.29
 */
function CheckBacking(layout: Layout.Result): void
{
    const strip = layout.Items.find((item) => item.Type === Kind.Tabs)!;
    const frame = layout.Items.find((item) => (item.Type === Kind.TitledPanel ||
        item.Type === Kind.FramedPanel) && item.ViewId === strip.ViewId)!;
    const content = layout.Items.find((item) => item.Id === strip.ParentId)!;
    const [ recipe, documentation, close ] = layout.Items.filter((item) => item.ParentId === strip.Id);
    const tabs = [ recipe!, documentation!, close! ];
    const icons = layout.Items.filter((item) => tabs.some((tab) => item.ParentId === tab.Id));
    const wrapper = content.Id === frame.Id ? [] : [ { ...content,
        Hidden: true } ];
    const sprites = Sprites(layout, [ frame, ...wrapper, strip, ...tabs, ...icons ], { Control: close!.Id,
        Pressed: false });
    for (const tab of tabs)
    {
        assert.equal(tab.Hidden, false);
        assert.equal(tab.Bounds.Y + tab.Bounds.Height / 2, recipe!.Bounds.Y + recipe!.Bounds.Height / 2,
            "every tab is centered on the strip");
    }

    assert.deepEqual([ documentation!.Props.Label, close!.Props.Label ], [ "How to Play", "Close" ]);
    const art = "RecipeTabNormal";
    const backing = sprites.filter((sprite) => sprite.Particle === WidgetImages[art].Image.Particle);
    const body = backing.filter((sprite) => sprite.UV?.Y === 4).sort((a, b) => a.Bounds.X - b.Bounds.X);
    assert.equal(body.length, 3);
    assert.equal(recipe!.Bounds.X - strip.Bounds.X, 8, "left padding");
    assert.equal(recipe!.Bounds.Y - strip.Bounds.Y, 1, "top padding");
    assert.equal(recipe!.Bounds.Y + recipe!.Bounds.Height, frame.Bounds.Y + 4, "button position");
    const right = strip.Bounds.X + strip.Bounds.Width;
    assert.equal(right - (close!.Bounds.X + close!.Bounds.Width), 6, "right padding");
    assert.equal(right, frame.Bounds.X + frame.Bounds.Width, "the backing stays right-aligned");
    let x = strip.Bounds.X;
    for (const sprite of body)
    {
        assert.equal(sprite.Bounds.X, x);
        assert.equal(sprite.Bounds.Y + sprite.Bounds.Height, frame.Bounds.Y + 2);
        assert.equal(sprite.UV!.Y + sprite.UV!.Height, 7, "the visible body stops before the lower edge art");
        x += sprite.Bounds.Width;
    }

    assert.equal(x, right);
    const tabArt = sprites.filter((entry) => !backing.includes(entry) &&
        !entry.Particle.startsWith("bedform_canvas:widget_frame_"));
    for (const sprite of tabArt)
    {
        assert.ok(sprite.Bounds.Y + sprite.Bounds.Height <= frame.Bounds.Y,
            `tab face and icon art must stop at the frame edge: ${sprite.Particle}`);
    }

    const pose = PoseOf(layout.Views.find((view) => view.Id === frame.ViewId)!);
    const depths = Depths(sprites, pose.LayerDepth);
    const cap = sprites.findIndex((sprite) => sprite.Bounds.Y === frame.Bounds.Y &&
        sprite.Bounds.X < close!.Bounds.X && sprite.Bounds.X + sprite.Bounds.Width > recipe!.Bounds.X);
    assert.notEqual(cap, -1);
    for (const sprite of backing)
    {
        const distance = depths[cap]! - depths[sprites.indexOf(sprite)]!;
        assert.ok(distance > 0 && distance <= 0.00101, `backing is just behind the frame: ${distance}`);
    }
}

test("the Tabs and TabButton stations use the frame specimen's toolbar placement", async () =>
{
    const scene = new Scene();
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    try
    {
        const roots = ([ "Tabs", "TabButton" ] as const).map((Name) =>
        {
            const root = Renderer.CreateRoot(runtime, { Audience: () => [],
                Shared: true });
            root.Render(React.createElement(Showcase.Exhibit, { Name }));
            return root;
        });
        await scene.System.Until(() => roots.every((root) => root.Layout) || scene.Errors.length > 0);
        assert.deepEqual(scene.Errors, []);
        for (const root of roots)
        {
            CheckBacking(root.Layout!);
        }
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("recipe buttons draw an individual beveled face and keep the selected face after release",
    async () =>
    {
        const fixture = await Tabs();
        try
        {
            const { Layout: layout, Recipe } = fixture;
            for (const selected of [ false, true ])
            {
                for (const disabled of [ false, true ])
                {
                    const item = { ...Recipe,
                        Props: { ...Recipe.Props,
                            Disabled: disabled,
                            Selected: selected } };
                    for (const [ hover, unselectedArt, selectedArt ] of [
                        [ { Pressed: false }, "ButtonLightNormal", "ButtonLightPressed" ],
                        [ { Control: item.Id,
                            Pressed: false }, "ButtonLightHover", "ButtonDarkPressed" ],
                        [ { Control: item.Id,
                            Pressed: true }, "ButtonLightPressed", "ButtonDarkPressed" ],
                        [ { Active: () => true,
                            Pressed: false }, "ButtonLightPressed", "ButtonLightPressed" ]
                    ] as const)
                    {
                        const art = disabled ? "ButtonDisabled" : selected ? selectedArt : unselectedArt;
                        assert.equal(TabFace(item, hover).Art, art);
                        const sprites = Sprites(layout, [ item ], hover);
                        assert.equal(sprites.length, disabled ? 1 : 9);
                        assert.ok(sprites.every((sprite) =>
                            sprite.Particle === WidgetImages[art].Image.Particle &&
                            sprite.Bounds.X > item.Bounds.X &&
                            sprite.Bounds.X + sprite.Bounds.Width < item.Bounds.X + item.Bounds.Width));
                    }
                }
            }
        }
        finally
        {
            await fixture.Stop();
        }
    });

test("subtle squares are transparent at rest and fill on hover and press with matching icon ink",
    async () =>
    {
        const fixture = await Tabs();
        try
        {
            const { Layout: layout, Documentation, Close } = fixture;
            for (const square of [ Documentation, Close ])
            {
                const icon = layout.Items.find((item) => item.ParentId === square.Id)!;
                for (const disabled of [ false, true ])
                {
                    const item = { ...square,
                        Props: { ...square.Props,
                            Disabled: disabled } };
                    for (const [ hover, state ] of [
                        [ { Pressed: false }, Subtle.Normal ],
                        [ { Control: item.Id,
                            Pressed: false }, Subtle.Hover ],
                        [ { Control: item.Id,
                            Pressed: true }, Subtle.Pressed ]
                    ] as const)
                    {
                        const expected = disabled ? Subtle.Normal : state;
                        const sprites = Sprites(layout, [ item, icon ], hover);
                        const fills = sprites.filter((sprite) =>
                            !sprite.Particle.startsWith("bedform_canvas:widget_"));
                        if (expected === Subtle.Normal)
                        {
                            assert.deepEqual(fills, [], "the resting square is transparent");
                        }
                        else
                        {
                            assert.deepEqual(fills.map((sprite) => [ sprite.Bounds, sprite.Tint ]),
                                [ [ square.Bounds, Tint(expected.Background) ] ]);
                        }

                        const ink = sprites.filter((sprite) =>
                            sprite.Particle.startsWith((icon.Props.Source as { Particle: string }).Particle));
                        assert.equal(ink.length, 1);
                        assert.deepEqual(ink[0]!.Tint, Tint(expected.Ink));
                    }
                }
            }

            // Text content follows the same ink; explicit icon colors win.
            const text = { ...fixture.Recipe,
                Id: -1,
                ParentId: Close.Id,
                Type: Kind.Text };
            assert.deepEqual(LabelColor(text, layout, { Control: Close.Id,
                Pressed: true }), Tint(Subtle.Pressed.Ink));
            const icon = layout.Items.find((item) => item.ParentId === Close.Id)!;
            const red = Sprites(layout, [ { ...icon,
                Props: { ...icon.Props,
                    Color: "#FF0000" } } ], { Pressed: false });
            assert.deepEqual(red[0]!.Tint, Tint("#FF0000"));
        }
        finally
        {
            await fixture.Stop();
        }
    });

test("the specimen's callbacks toggle the recipe, show help and collapse the frame", async () =>
{
    const fixture = await Tabs();
    try
    {
        const activate = (tab: Layout.Item): void =>
            (tab.Props.OnActivate as (event: unknown) => void)({ Kind: "activate",
                TargetId: tab.Id,
                ViewerId: "p" });
        const of = (layout: Layout.Result, label: string): Layout.Item =>
            layout.Items.find((item) => item.Type === Kind.TabButton && item.Props.Label === label)!;
        const texts = (layout: Layout.Result): Array<string> => layout.Items
            .filter((item) => item.ViewId === fixture.Recipe.ViewId && item.Type === Kind.Text)
            .flatMap((item) => (item.Text ? [ item.Text.Value ] : []));
        const frame = (layout: Layout.Result) => layout.Items.find((item) => item.Type === Kind.TitledPanel)!;
        let layout = fixture.Layout;
        assert.equal(fixture.Recipe.Props.Selected, false);
        assert.equal(frame(layout).Bounds.Width, 128);

        // The recipe tab is a controlled toggle: its callback flips caller state, which selects it.
        activate(fixture.Recipe);
        layout = await fixture.Next(layout);
        assert.equal(of(layout, "Recipe book").Props.Selected, true);
        assert.equal(of(layout, "Recipe book").Id, fixture.Recipe.Id, "selection keeps identity");

        // Actions run their callbacks without ever becoming selected.
        activate(of(layout, "How to Play"));
        layout = await fixture.Next(layout);
        assert.equal(of(layout, "How to Play").Props.Selected, undefined);
        assert.ok(texts(layout).includes("? shows this help"), texts(layout).join("|"));
        activate(of(layout, "Close"));
        layout = await fixture.Next(layout);
        assert.equal(frame(layout).Bounds.Width, 86);
        assert.equal(frame(layout).Props.Variant, "loading");
        CheckBacking(layout);
        const well = layout.Items.find((item) => item.Type === Kind.Content &&
            item.ParentId === frame(layout).Id)!;
        const sprites = Sprites(layout, [ frame(layout), well ], { Pressed: false });
        const borders = sprites.filter((sprite) => sprite.Particle === "bedform_canvas:widget_frame_loading");
        const fills = sprites.filter((sprite) => sprite.Particle !== "bedform_canvas:widget_frame_loading");
        assert.equal(borders.length, 8);
        assert.equal(fills.length, 1);
        assert.deepEqual(fills[0]!.Bounds, well.Bounds);
        assert.deepEqual(fills[0]!.Tint, Tint("#090909CC"));
        assert.ok(borders.every((sprite) => sprite.Layer < fills[0]!.Layer));
        assert.ok(texts(layout).includes("Connecting"));
        assert.equal(of(layout, "Close").Props.Selected, undefined);
        assert.equal(of(layout, "Close").Hidden, false, "the narrow frame still shows its strip");
        assert.equal(of(layout, "Recipe book").Props.Selected, true);
        activate(of(layout, "Recipe book"));
        layout = await fixture.Next(layout);
        assert.equal(of(layout, "Recipe book").Props.Selected, false);
    }
    finally
    {
        await fixture.Stop();
    }
});
