/**
 * Verifies the widget demonstration's scene layout, particle painting, pointer integration, gallery
 * clipping and built packs without a server.
 *
 * @module @sorrell/widget-demo/Test/Scene.test
 *
 * @file      Scene.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures infer callback types from the public Bedform contracts. */
/* eslint-disable @typescript-eslint/typedef */

import * as Access from "../../../Package/Bedform/Source/Spatial/Access.js";
import * as App from "../Script/App.ts";
import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import { Build, Identity } from "../Tool/Build.mts";
import { Center, PixelsPerBlock, Practice, RowZ, Top } from "../Script/Scene.ts";
import { Content, GalleryPose } from "../Script/Gallery.ts";
import { DefaultTint, DepthSuffix, Flatten, OrientedSuffix, Project, Tint }
    from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { EntityProperty, PanelEntity } from "../Script/Keys.ts";
import { LabelColor, Paint, Picture, PoseOf } from "../Script/Backend.ts";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "../../../Package/Bedform/Test/SpatialRuntimeHarness.mts";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * Renders the shared scene through the real runtime and returns its committed layout.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Commit(): Promise<{ Layout: Layout.Result;
    Root: Renderer.Root;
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
    return { Layout: root.Layout!,
        Root: root,
        Stop: () => runtime.Dispose() };
}

test("the shared scene commits seven north-facing views, with practice buttons in proxy reach", async () =>
{
    const fixture = await Commit();
    try
    {
        const layout = fixture.Layout;
        assert.equal(layout.Views.length, 7);
        for (const view of layout.Views)
        {
            const origin = Layout.Project(view, { X: 0,
                Y: 0 });
            const front = Layout.Project(view, { X: 0,
                Y: 0 }, 1);
            assert.ok(Math.abs(front.z - origin.z + 1) < 1e-9, "every panel faces north");
            assert.deepEqual([ origin.z, origin.y ],
                origin.z === Practice.Z ? [ Practice.Z, Practice.Top ] : [ RowZ, Top ]);
            assert.equal(view.PixelsPerBlock, PixelsPerBlock);
            const right = Layout.Project(view, { X: view.Bounds.Width,
                Y: 0 });
            const expectedWidth = (origin.z === Practice.Z ? 80 : 128) / 28;
            assert.ok(Math.abs(origin.x - right.x - expectedWidth) < 1e-9);
        }

        const buttons = layout.Items.filter((item) => item.Type === Kind.Button);
        assert.ok(buttons.length >= 20);
        const samples = layout.Items.flatMap((item) => item.Text?.Lines ?? [])
            .filter((line) => line.Value.includes("MMMMMMMM"));
        assert.deepEqual(samples.map((line) => [ line.Font, line.PrefixWidth ]), [
            [ "Legacy", 0 ], [ "Mojangles", 9 ], [ "Mojangles", 0 ], [ "Mojangles", 0 ]
        ]);
        const practice = layout.Views.find((entry) => entry.Transform.position.z === Practice.Z)!;
        const practiceButtons = buttons.filter((button) => button.ViewId === practice.Id);
        assert.deepEqual(practiceButtons.map((button) => button.Props.appearance), [ "pause", "disconnect" ]);
        for (const button of practiceButtons)
        {
            const label = layout.Items.find(({ ParentId, Type }) =>
                ParentId === button.Id && Type === Kind.Text);
            assert.ok(label);
            const { Bounds } = label;
            const { Content } = button;
            assert.equal(Bounds.X + Bounds.Width / 2, Content.X + Content.Width / 2);
            assert.equal(Bounds.Y + Bounds.Height / 2, Content.Y + Content.Height / 2);
            const center = Layout.Project(practice, { X: button.Bounds.X + button.Bounds.Width / 2,
                Y: button.Bounds.Y + button.Bounds.Height / 2 });
            assert.ok(Math.hypot(center.x - Practice.X, center.y + 58.38, center.z - 0.5) < 3);
        }

        const take = layout.Items.find((item) => item.Type === Kind.Button && item.Access.length === 1)!;
        const view = layout.Views.find((entry) => entry.Id === take.ViewId)!;
        const target = Layout.Project(view, { X: take.Bounds.X + 4,
            Y: take.Bounds.Y + 4 });
        const eye = { x: target.x,
            y: -58.38,
            z: 0 };
        const hit = Pointer.Cast([ fixture.Root ], { Direction: { x: target.x - eye.x,
            y: target.y - eye.y,
            z: target.z - eye.z },
        Origin: eye }, { Dimension: "minecraft:overworld" })!;
        assert.equal(hit.Control?.Id, take.Id, "a player at spawn height can aim at the seat button");
        assert.ok(Math.abs(view.Transform.position.x - (Center.Access + 128 / PixelsPerBlock / 2)) < 1e-9);
    }
    finally
    {
        await fixture.Stop();
    }
});

test("painting uses widget art, follows hover and press, and shows the hover scrollbar only on demand",
    async () =>
    {
        const fixture = await Commit();
        try
        {
            const layout = fixture.Layout;
            const white = Tint("#FFFFFF");
            const art = Paint(layout, { Pressed: false }, () => true).flatMap((group) => group.Sprites)
                .filter(({ Particle }) => Particle.startsWith("bedform_canvas:widget_"));
            assert.ok(art.length > 0);
            for (const sprite of art)
            {
                assert.deepEqual(sprite.Tint, white);
            }

            const particles = (hover: Parameters<typeof Paint>[1], scrollbar = false): Array<string> =>
                Paint(layout, hover, () => scrollbar).flatMap((group) =>
                    group.Sprites.map((sprite) => sprite.Particle));
            const idle = particles({ Pressed: false });
            assert.ok(idle.includes("bedform_canvas:widget_button_light_normal"));
            assert.ok(idle.includes("bedform_canvas:widget_slider_thumb"));
            assert.ok(!idle.includes("bedform_canvas:widget_scroll_thumb"));
            const disabled = layout.Items.find((item) => item.Type === Kind.Button && item.Props.Disabled)!;
            const disabledArt = Paint(layout, { Pressed: false }, () => false)
                .find(({ View }) => View.Id === disabled.ViewId)!.Sprites
                .filter(({ Particle }) => Particle === "bedform_canvas:widget_button_disabled");
            assert.deepEqual(disabledArt.map(({ Bounds }) => Bounds), [ disabled.Bounds ]);
            const button = layout.Items.find((item) => item.Type === Kind.Button && !item.Props.Disabled)!;
            assert.ok(particles({ Control: button.Id,
                Pressed: false }).includes("bedform_canvas:widget_button_light_hover"));
            assert.ok(particles({ Control: button.Id,
                Pressed: true }).includes("bedform_canvas:widget_button_light_pressed"));
            assert.ok(particles({ Pressed: false }, true).includes("bedform_canvas:widget_scroll_thumb"));
            const scroll = layout.Items.find((item) => item.Type === Kind.ScrollView)!;
            const clipped = Paint(layout, { Pressed: false }, () => false)
                .find((group) => group.View.Id === scroll.ViewId)!.Sprites;
            const viewport = scroll.Content;
            const inside = (sprite: (typeof clipped)[number]): boolean =>
                sprite.Bounds.Y >= viewport.Y - 1e-9 &&
                sprite.Bounds.Y + sprite.Bounds.Height <= viewport.Y + viewport.Height + 1e-9;
            const rows = layout.Items.filter((item) => item.ParentId === scroll.Id);
            const rowSprites = clipped.filter((sprite) =>
                rows.some((row) => sprite.Bounds.X >= row.Bounds.X - 1e-9 &&
                    sprite.Bounds.X < row.Bounds.X + row.Bounds.Width &&
                    sprite.Bounds.Y >= viewport.Y - 1e-9 && sprite.Bounds.Y < viewport.Y + viewport.Height));
            assert.ok(rowSprites.length > 0 && rowSprites.every(inside), "rows are clipped to the viewport");
        }
        finally
        {
            await fixture.Stop();
        }
    });

test("the 3D toggle swaps sides on one baseline and highlights only when enabled", async () =>
{
    const fixture = await Commit();
    try
    {
        const toggle = fixture.Layout.Items.find(({ Type }) => Type === Kind.Toggle)!;
        const paint = (checked: boolean, hovered: boolean, disabled: boolean = false,
            size: number = 1) =>
        {
            const Bounds = { Height: 16 * size,
                Width: 30 * size,
                X: toggle.Bounds.X,
                Y: toggle.Bounds.Y };
            const layout = { ...fixture.Layout,
                Items: [ { ...toggle,
                    Bounds,
                    Props: { ...toggle.Props,
                        Checked: checked,
                        Disabled: disabled } } ] };
            return Paint(layout, { Control: hovered ? toggle.Id : undefined,
                Pressed: false }, () => false).flatMap(({ Sprites }) => Sprites);
        };

        for (const size of [ 1, 0.5 ])
        {
            for (const checked of [ false, true ])
            {
                const sprites = paint(checked, false, false, size);
                const [ track, thumb ] = sprites;
                assert.equal(track.Layer, thumb.Layer);
                assert.equal(track.Bounds.Height, 14 * size);
                assert.equal(thumb.Bounds.Height, 16 * size);
                assert.equal(track.Bounds.Y + track.Bounds.Height, thumb.Bounds.Y + thumb.Bounds.Height);
                assert.equal(thumb.Bounds.X - track.Bounds.X, (checked ? 15 : -15) * size);
                assert.equal(track.Bounds.Width, Math.abs(thumb.Bounds.X - track.Bounds.X));
                assert.ok(sprites.every(({ Bounds }) => Bounds.Height <= 16 * size &&
                    Bounds.Width <= 15 * size));
            }
        }

        assert.notDeepEqual(paint(false, true)[0].Tint, paint(false, false)[0].Tint);
        assert.deepEqual(paint(false, true, true), paint(false, false, true));
    }
    finally
    {
        await fixture.Stop();
    }
});

test("nested button artwork projects on the committed plane in front of its panel", async () =>
{
    const fixture = await Commit();
    try
    {
        const { Layout: layout } = fixture;
        const group = Paint(layout, { Pressed: false }, () => false)
            .find(({ View }) => View.Transform.position.z === Practice.Z)!;
        const items = layout.Items.filter(({ ViewId }) => ViewId === group.View.Id);
        const panel = items.find(({ Type }) => Type === Kind.Panel)!;
        const button = items.find(({ Type }) => Type === Kind.Button)!;
        const label = items.find(({ ParentId, Type }) => ParentId === button.Id && Type === Kind.Text)!;
        assert.equal(LabelColor(label, layout, { Pressed: false }), undefined);
        for (const Pressed of [ false, true ])
        {
            const hover = { Control: button.Id,
                Pressed };
            assert.deepEqual(LabelColor(label, layout, hover), Tint("#FFFFFF"));
        }

        assert.equal(LabelColor(label, layout, { Control: -1,
            Pressed: false }), undefined);
        const quads = Project(group.Sprites, PoseOf(group.View, true), {
            Normal: { x: 0,
                y: 0,
                z: -1 },
            Right: { x: -1,
                y: 0,
                z: 0 },
            Up: { x: 0,
                y: 1,
                z: 0 }
        });
        const buttonArt = quads.filter(({ Particle }) => Particle.includes("widget_button_light_normal"));
        const edges = group.Sprites.filter(({ Particle, UV }) =>
            Particle.endsWith("button_light_normal") && (UV.X === 0 || UV.X === 3));
        assert.ok(edges.length > 0 && edges.every(({ Bounds }) => Bounds.Width === 0.5));
        assert.equal(quads.some(({ Particle }) => Particle.startsWith("bedform_canvas:rectangle")), false);
        const plateDepth = Layout.Project(group.View, { X: 0,
            Y: 0 }, panel.Depth).z;
        assert.ok(buttonArt.length > 0);
        for (const quad of buttonArt)
        {
            assert.ok(Math.abs(quad.Location.z - (Practice.Z - button.Depth)) < 1e-9);
            assert.ok(Practice.Z - label.Depth < quad.Location.z && quad.Location.z < plateDepth);
        }
    }
    finally
    {
        await fixture.Stop();
    }
});

test("the depth toggle selects depth-writing particle variants for every painted sprite", async () =>
{
    const fixture = await Commit();
    try
    {
        for (const group of Paint(fixture.Layout, { Pressed: false }, () => true))
        {
            for (const depth of [ false, true ])
            {
                const pose = PoseOf(group.View, depth);
                assert.equal(pose.DepthWrite, depth);
                const basis = { Normal: { x: 0,
                    y: 0,
                    z: -1 },
                Right: pose.Orientation === "FaceViewer" ? { x: -1,
                    y: 0,
                    z: 0 } : pose.Orientation.Right,
                Up: { x: 0,
                    y: 1,
                    z: 0 } };
                const suffix = OrientedSuffix + (depth ? DepthSuffix : "");
                const quads = Project(group.Sprites, pose, basis);
                assert.ok(quads.every((quad) => quad.Particle.endsWith(suffix)));
            }
        }
    }
    finally
    {
        await fixture.Stop();
    }
});

test("the gallery marquee scrolls inside its clip and the gallery faces north", () =>
{
    for (const offset of [ 0, 13, 400 ])
    {
        const placed = Flatten(Content(offset));
        const widgetArt = placed.filter(({ Particle }) => Particle.startsWith("bedform_canvas:widget_"));
        assert.ok(widgetArt.length > 0);
        for (const sprite of widgetArt)
        {
            assert.deepEqual(sprite.Tint, Tint("#FFFFFF"));
            if (sprite.Particle.includes("widget_button_light_"))
            {
                if (sprite.UV.X === 0 || sprite.UV.X === 3)
                {
                    assert.equal(sprite.Bounds.Width, 0.5);
                }

                if (sprite.UV.Y === 0 || sprite.UV.Y === 3)
                {
                    assert.equal(sprite.Bounds.Height, 0.5);
                }
            }
        }

        assert.deepEqual(placed.find((sprite) => sprite.Bounds.X === 62 && sprite.Bounds.Y === 55)?.Tint,
            DefaultTint);
        assert.ok(placed.some((sprite) => sprite.Particle.startsWith("bedform_canvas:glyph_")));
        for (const sprite of placed.filter((entry) => entry.Particle.startsWith("bedform_canvas:glyph_")))
        {
            assert.ok(sprite.Bounds.X >= 6 - 1e-9 && sprite.Bounds.X + sprite.Bounds.Width <= 122 + 1e-9);
        }
    }

    const orientation = GalleryPose.Orientation as { Right: { x: number };
        Up: { y: number } };
    assert.equal(orientation.Right.x, -1);
    assert.equal(orientation.Up.y, 1);
    const [ tinted ] = Flatten(Picture("SlotNormal", { Height: 16,
        Width: 16,
        X: 0,
        Y: 0 }, 0, "#187BA480"));
    assert.deepEqual(tinted.Tint, Tint("#187BA480"));
});

test("the built packs depend on BedformCanvas and the bundle imports only the server module", async () =>
{
    const packs = await Build();
    const behavior = JSON.parse(await readFile(path.join(packs.Behavior, "manifest.json"), "utf8"));
    const canvas = JSON.parse(await readFile(path.join(packs.CanvasBehavior, "manifest.json"), "utf8"));
    assert.equal(behavior.header.uuid, Identity.Behavior);
    assert.ok(behavior.dependencies.some((entry: { uuid?: string }) => entry.uuid === canvas.header.uuid));
    const script = await readFile(path.join(packs.Behavior, "scripts/main.js"), "utf8");
    const imports = [ ...script.matchAll(/^import\s+(?:[^;]+?\sfrom\s+)?"([^"]+)"/gmu) ]
        .map((match) => match[1]);
    assert.deepEqual([ ...new Set(imports) ], [ "@minecraft/server" ]);
    for (const item of [ "wand", "key" ])
    {
        const file = path.join(packs.Behavior, `items/${item}.json`);
        const definition = JSON.parse(await readFile(file, "utf8"));
        assert.equal(definition["minecraft:item"].description.identifier, `widget_demo:${item}`);
    }

    const panelFile = await readFile(path.join(packs.Behavior, "entities/panel_quad.json"), "utf8");
    const panel = JSON.parse(panelFile)["minecraft:entity"];
    assert.equal(panel.description.identifier, PanelEntity);
    assert.equal(panel.description.properties[EntityProperty.Width].client_sync, true);
    assert.equal(panel.description.properties[EntityProperty.Height].client_sync, true);
    assert.deepEqual(panel.components["minecraft:collision_box"], { height: 0,
        width: 0 });
    const model = JSON.parse(await readFile(path.join(packs.Resource, "models/entity/panel_quad.geo.json"),
        "utf8"));
    const [ face ] = model["minecraft:geometry"][0].bones[0].cubes;
    assert.deepEqual(face.size, [ 16, 16, 0 ]);
    assert.deepEqual(Object.keys(face.uv), [ "north" ]);
    const clientFile = await readFile(path.join(packs.Resource, "entity/panel_quad.entity.json"), "utf8");
    const client = JSON.parse(clientFile)["minecraft:client_entity"].description;
    assert.equal(client.materials.default, "entity_emissive_alpha");
    const texture = await readFile(path.join(packs.Resource, "textures/entity/panel_quad.tga"));
    assert.deepEqual(texture.subarray(18), Buffer.alloc(16 * 16 * 4, Buffer.from([ 0xC6, 0xC6, 0xC6, 3 ])));
});
