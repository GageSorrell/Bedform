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
import * as AnchoredTargets from "../Script/AnchoredTargets.ts";
import * as App from "../Script/App.ts";
import * as CameraFocus from "../Script/CameraFocus.ts";
import type * as Components from "../../../Package/Bedform/Source/Spatial/Components.js";
import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Showcase from "../Script/Showcase.ts";
import * as WidgetActors from "../Script/WidgetActors.ts";
import { BarsWidth, CardWidth, Center, EyeLevel, Floor, Height, Metric, Midpoint, NearOriginal,
    OriginalStrip, PixelsPerBlock, Practice, RowZ, Strip, Top }
    from "../Script/Scene.ts";
import { Build, Identity } from "../Tool/Build.mts";
import { Content, GalleryPlate, GalleryPose } from "../Script/Gallery.ts";
import { Create, LabelColor, Paint, Picture, PoseOf, SkinParts } from "../Script/Backend.ts";
import { DefaultTint, DepthSuffix, Flatten, OrientedSuffix, Project, Tint }
    from "../../../Package/Bedform/Source/Canvas/Surface.js";
import type { Dimension, Vector3 } from "@minecraft/server";
import { EntityProperty, PanelEntity, ToggleFill } from "../Script/Keys.ts";
import { FocusProperty, HiddenSkin, SkinProperty, SliderMode, SliderProperty,
    EntityProperty as VisualProperty, WidgetSkin, WidgetVisualEntity }
    from "../../BedformCanvas/Public/WidgetVisual.js";
import { MiddleAlpha, Palette, TipAlpha } from "../Script/Beam.ts";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "../../../Package/Bedform/Test/SpatialRuntimeHarness.mts";
import { SliderValue } from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import { WidgetImages } from "../../BedformCanvas/Public/Widget.generated.js";
import { WidgetTarget } from "../../BedformCanvas/Public/WidgetTarget.js";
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

test("each spatial component has a titled framed station with examples above the old strip", async () =>
{
    const scene = new Scene();
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    try
    {
        const roots = Showcase.Stations.map((Name) =>
        {
            const root = Renderer.CreateRoot(runtime, { Audience: () => [],
                Shared: true });
            root.Render(React.createElement(Showcase.Exhibit, { Name }));
            return root;
        });
        await scene.System.Until(() => roots.every((root) => root.Layout) || scene.Errors.length > 0);
        assert.deepEqual(scene.Errors, []);
        assert.equal(new Set(Showcase.Stations).size, 26);
        let eastLimit = Strip.To.x + 1;
        for (const [ index, name ] of Showcase.Stations.entries())
        {
            const { Views, Items } = roots[index].Layout!;
            const view = Views[0];
            const frame = Items.find((item) => item.Type === Kind.FramedPanel)!;
            const title = Items.find((item) => item.ParentId === frame.Id && item.Type === Kind.Text);
            assert.equal(title?.Text?.Lines[0]?.Value, name);
            assert.ok(Items.some((item) => item.Type === Kind.Text && item.ParentId !== frame.Id));
            assert.ok(view.Transform.position.y - view.Bounds.Height / PixelsPerBlock >= Floor);
            assert.equal(view.Transform.position.z, Strip.To.z + 1);
            assert.ok(view.Transform.position.x <= eastLimit);
            eastLimit = view.Transform.position.x - view.Bounds.Width / PixelsPerBlock;
            assert.ok(eastLimit >= Strip.From.x);
            if (name === "TitledPanel")
            {
                assert.equal(Views.length, 2);
                assert.ok(Items.some((item) => item.Type === Kind.TitledPanel));
                assert.ok(view.Transform.position.y - view.Bounds.Height / PixelsPerBlock >
                    Views[1].Transform.position.y);
            }
        }
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("the framed panel modal paints its backdrop with blending and foreground with depth writes", async (t) =>
{
    const scene = new Scene();
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    t.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Audience: () => [],
        Shared: true });
    root.Render(React.createElement(Showcase.Exhibit, { Name: "FramedPanel" }));
    await scene.System.Until(() => !!root.Layout);
    const label = root.Layout!.Items.find((item) => item.Text?.Value === "Open modal")!;
    const launch = root.Layout!.Items.find((item) => item.Id === label.ParentId)!;
    (launch.Props.OnActivate as (event: { TargetId: number;
        ViewerId: string;
        Kind: "activate" }) => void)({ Kind: "activate",
        TargetId: launch.Id,
        ViewerId: "p" });
    await scene.System.Until(() => root.Layout?.Views[0]?.ModalOpen === true);
    await scene.System.Step();
    const [ group ] = Paint(root.Layout!, { Pressed: false }, () => true);
    const backdrop = group.Sprites.filter((sprite) => sprite.DepthWrite === false);
    assert.equal(backdrop.length, 1);
    assert.ok(backdrop[0].Tint.alpha > 0 && backdrop[0].Tint.alpha < 0.6);
    const pose = PoseOf(group.View, true);
    const projected = Project(group.Sprites, pose, { Normal: { x: 0,
        y: 0,
        z: -1 },
    Right: { x: -1,
        y: 0,
        z: 0 },
    Up: { x: 0,
        y: 1,
        z: 0 } });
    assert.equal(projected.filter((quad) => quad.Particle.endsWith(OrientedSuffix)).length, 1);
    assert.ok(projected.at(-1)!.Particle.endsWith(DepthSuffix));
    assert.deepEqual(scene.Errors, []);
});

test("the Modal station blocks the counter while open and only resets on confirmation", async (context) =>
{
    const scene = new Scene();
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Audience: () => [],
        Shared: true });
    root.Render(React.createElement(Showcase.Exhibit, { Name: "Modal" }));

    const label = (value: string) => root.Layout?.Items.find((item) => item.Text?.Value === value);
    const target = (value: string) =>
    {
        const item = label(value)!;
        const point = { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 };
        const region = Pointer.Regions(root.Layout!, item.ViewId, point)[0];
        return region && Pointer.ControlOf(root.Layout!, region);
    };

    const activate = (value: string): void =>
    {
        const item = target(value);
        assert.ok(item, `Expected an actionable "${value}" button`);
        const onActivate = item.Props.OnActivate as (event: Components.Activation) => void;
        onActivate({ Kind: "activate",
            TargetId: item.Id,
            ViewerId: "viewer" });
    };

    const waitFor = (value: string) => scene.System.Until(() => !!label(value));

    await waitFor("Count: 1");
    assert.equal(label("Close"), undefined);
    activate("Add one");
    await waitFor("Count: 2");
    activate("Reset...");
    await waitFor("Close");
    const background = label("Add one")!;
    assert.equal(background.ModalBlocked, true);
    assert.ok(root.Layout!.Items.some((item) => item.ModalBackdrop));

    activate("Close");
    await scene.System.Until(() => !label("Close"));
    assert.ok(label("Count: 2"));
    assert.ok(target("Add one"));

    activate("Reset...");
    await waitFor("Reset");
    activate("Reset");
    await waitFor("Count: 0");
    assert.equal(label("Close"), undefined);
    assert.deepEqual(scene.Errors, []);
});

test("the shared scene retains its layout at the mirrored Z coordinates", async () =>
{
    const fixture = await Commit();
    try
    {
        const layout = fixture.Layout;
        assert.equal(RowZ, -108);
        assert.equal(Practice.Z, -102.5);
        assert.equal(Strip.From.z, 3);
        assert.equal(Strip.To.z, 7);
        assert.equal(OriginalStrip.From.z, -107);
        assert.equal(OriginalStrip.To.z, -103);
        assert.equal(NearOriginal("minecraft:overworld", Strip.To.z), false);
        assert.equal(NearOriginal("minecraft:overworld", Practice.Z), true);
        assert.equal(NearOriginal("minecraft:nether", RowZ), false);
        assert.equal(layout.Views.length, 9);
        assert.equal(layout.Items.filter((item) => item.Type === Kind.Slot).length, 4);
        assert.equal(layout.Items.filter((item) => item.Type === Kind.ItemStack).length, 3);
        for (const view of layout.Views)
        {
            const origin = Layout.Project(view, { X: 0,
                Y: 0 });
            const front = Layout.Project(view, { X: 0,
                Y: 0 }, 1);
            assert.ok(Math.abs(front.z - origin.z + 1) < 1e-9, "every panel faces north");
            assert.equal(view.PixelsPerBlock, PixelsPerBlock);
            const right = Layout.Project(view, { X: view.Bounds.Width,
                Y: 0 });
            const centerX = origin.x - view.Bounds.Width / (2 * PixelsPerBlock);
            const nameInRow = (Object.keys(Center) as Array<keyof typeof Center>)
                .find((key) => Math.abs(centerX - Center[key]) < 1e-9)!;
            const name: keyof typeof Center | "Practice" = origin.z === Practice.Z ? "Practice" : nameInRow;
            const expectedWidth = (name === "Practice" ? Practice.Width : name === "Bars" ? BarsWidth :
                name === "Gallery" || name === "Frame" ? 128 : CardWidth) / PixelsPerBlock;
            assert.ok(Math.abs(origin.x - right.x - expectedWidth) < 1e-9);
            assert.ok(name, `panel at x ${origin.x} has a known center`);
            assert.deepEqual([ origin.z, origin.y ],
                name === "Practice" ? [ Practice.Z, Practice.Top ] : [ RowZ, Top[name] ]);
            if (name !== "Gallery")
            {
                assert.equal(view.Bounds.Height, Height[name], `${name} keeps its declared height`);
            }
        }

        for (const [ name, height ] of Object.entries(Height))
        {
            const top = name === "Practice" ? Practice.Top : Top[name as keyof typeof Top];
            const blocks = height / PixelsPerBlock;
            assert.ok(top - blocks >= Floor - 1e-9, `${name} stays above the ground`);
            const middle = top - blocks / 2;
            if (name === "Practice")
            {
                assert.ok(Math.abs(middle - EyeLevel) < 1e-9, "Practice is centered at standing eye level");
                continue;
            }

            assert.ok(middle < EyeLevel, `${name} is centered below eye level`);
            assert.ok(Math.abs(middle - Midpoint) < 1e-9 || Math.abs(top - blocks - Floor) < 1e-9,
                `${name} is centered at the midpoint or stands on the ground`);
        }

        assert.equal(GalleryPose.Position.y - GalleryPlate.Height,
            Top.Gallery - Height.Gallery / PixelsPerBlock, "the Gallery height spans title and surface");

        const buttons = layout.Items.filter((item) => item.Type === Kind.Button);
        assert.ok(buttons.length >= 20);
        const samples = layout.Items.flatMap((item) => item.Text?.Lines ?? [])
            .filter((line) => line.Value.includes("MMMMMMMM"));
        assert.deepEqual(samples.map((line) => [ line.Font, line.PrefixWidth ]), [
            [ "Legacy", 0 ], [ "Mojangles", 9 ], [ "Mojangles", 0 ], [ "Mojangles", 0 ]
        ]);
        const practice = layout.Views.find((entry) => entry.Transform.position.z === Practice.Z)!;
        const practiceButtons = buttons.filter((button) => button.ViewId === practice.Id);
        assert.deepEqual(practiceButtons.map((button) => button.Props.appearance), [ "pause", "raised" ]);
        const [ pause, quit ] = practiceButtons.map(({ Bounds }) => Bounds);
        assert.equal(pause.X, Metric.Inset);
        assert.equal(pause.Width, quit.Width);
        assert.equal(quit.X - pause.X - pause.Width, Metric.RowGap);
        assert.equal(practice.Bounds.Width - quit.X - quit.Width, Metric.Inset);
        assert.equal(practice.Bounds.Height - pause.Y - pause.Height, Metric.Inset);
        assert.equal(pause.Height, 28);
        assert.equal(quit.Height, 26);
        assert.equal(pause.Y + pause.Height / 2, quit.Y + quit.Height / 2);
        const eye = { x: 0.5,
            y: EyeLevel,
            z: Practice.Z - 2 };
        for (const button of practiceButtons)
        {
            const label = layout.Items.find(({ ParentId, Type }) =>
                ParentId === button.Id && Type === Kind.Text);
            assert.ok(label);
            const { Bounds } = label;
            const { Content } = button;
            assert.equal(label.Text?.Lines[0].Font, "Legacy");
            assert.equal(Bounds.X + Bounds.Width / 2, Content.X + Content.Width / 2);
            assert.equal(Bounds.Y + Bounds.Height / 2, Content.Y + Content.Height / 2);
            const center = Layout.Project(practice, { X: button.Bounds.X + button.Bounds.Width / 2,
                Y: button.Bounds.Y + button.Bounds.Height / 2 });
            assert.ok(Math.hypot(center.x - eye.x, center.y - eye.y, center.z - eye.z) < 3);
            assert.equal(Pointer.Cast([ fixture.Root ], { Direction: { x: center.x - eye.x,
                y: center.y - eye.y,
                z: center.z - eye.z },
            Origin: eye }, { Dimension: practice.Dimension })?.Control?.Id, button.Id);
        }

        const take = layout.Items.find((item) => item.Type === Kind.Button && item.Access.length === 1)!;
        const view = layout.Views.find((entry) => entry.Id === take.ViewId)!;
        const target = Layout.Project(view, { X: take.Bounds.X + take.Bounds.Width / 2,
            Y: take.Bounds.Y + take.Bounds.Height / 2 });
        const accessEye = { x: 0.5,
            y: EyeLevel,
            z: RowZ - 3 };
        const hit = Pointer.Cast([ fixture.Root ], { Direction: { x: target.x - accessEye.x,
            y: target.y - accessEye.y,
            z: target.z - accessEye.z },
        Origin: accessEye }, { Dimension: "minecraft:overworld" })!;
        assert.equal(hit.Control?.Id, take.Id, "a player in front of Access can aim at the seat button");
        const accessX = Center.Access + CardWidth / (2 * PixelsPerBlock);
        assert.ok(Math.abs(view.Transform.position.x - accessX) < 1e-9);
    }
    finally
    {
        await fixture.Stop();
    }
});

test("widget actors reconcile by committed item and restore particle fallback on retirement", async () =>
{
    const fixture = await Commit();
    try
    {
        const makeActor = (typeId: string, location: Vector3) => ({
            isValid: true,
            location,
            moves: 0,
            properties: new Map<string, boolean | number>(),
            remove()
            {
                this.isValid = false;
            },
            setProperty(key: string, value: boolean | number)
            {
                this.properties.set(key, value);
                this.writes.push(key);
            },
            setRotation: () => undefined,
            teleport(position: Vector3)
            {
                this.location = position;
                this.moves++;
            },
            typeId,
            writes: new Array<string>()
        });
        const stale = makeActor(WidgetVisualEntity.Toggle, { x: 0,
            y: 0,
            z: 0 });
        const actors = [ stale ];
        const dimension = {
            getEntities: ({ type }: { type: string }) => actors.filter((actor) => actor.typeId === type),
            id: "minecraft:overworld",
            spawnEntity: (type: string, position: Vector3) =>
            {
                const actor = makeActor(type, position);
                actors.push(actor);
                return actor;
            } };
        const visual = WidgetActors.Create(dimension as unknown as Dimension);
        const Root = 7;
        const sync = (target?: Layout.Result, input?: WidgetActors.Input) =>
            visual.Sync(target && [ { Id: Root,
                Layout: target } ], (id) => (id === Root ? input : undefined));
        assert.equal(stale.isValid, false);
        const layout = fixture.Layout;
        const frame = layout.Items.find((item) => item.Type === Kind.TitledPanel)!;
        const frameRoot = { Id: 101,
            Layout: layout };
        visual.SyncFrames([ frameRoot ]);
        assert.equal(visual.Frame(frameRoot.Id, frame.Id), true);
        assert.equal(visual.Frame(frameRoot.Id + 1, frame.Id), false);
        assert.ok(actors.some((actor) =>
            actor.properties.get(SkinProperty.Normal) === WidgetSkin.FrameOpaque.Index));
        const frames = Paint(layout, { Pressed: false }, () => true,
            undefined, (item) => visual.Frame(frameRoot.Id, item));
        assert.ok(!frames.some((group) => group.Sprites.some((sprite) =>
            sprite.Particle === WidgetImages.FrameOpaque.Image.Particle)));
        visual.SyncFrames([]);
        assert.equal(visual.Frame(frameRoot.Id, frame.Id), false);
        const lamp = layout.Items.find((item) => item.Type === Kind.Toggle)!;
        const disabled = layout.Items.find((item) =>
            item.Type === Kind.Button && item.Props.Disabled === true)!;
        const pressed = { Pressed: () => false };
        sync(layout, pressed);
        const view = (item: Layout.Item) => layout.Views.find((candidate) => candidate.Id === item.ViewId)!;
        for (const item of layout.Items)
        {
            const policy = item.Access.length > 0 || item.RequiredItems.length > 0;
            if (policy)
            {
                assert.equal(visual.Has(Root, item.Id), false,
                    `policy-controlled ${item.Id} keeps server hover`);
            }
        }

        const slider = layout.Items.find((item) => item.Type === Kind.Slider)!;
        const scroll = layout.Items.find((item) => item.Type === Kind.ScrollView && item.Track)!;
        const pause = layout.Items.find((item) => item.Type === Kind.Button &&
            view(item).Transform.position.z === Practice.Z)!;
        for (const item of [ lamp, disabled, slider, pause, scroll ])
        {
            assert.ok(visual.Has(Root, item.Id) && visual.Local(Root, item.Id), `${item.Type} ${item.Id}`);
        }

        const blue = layout.Items.find((item) => item.Type === Kind.Button &&
            item.Props.hoverColor === "light-blue")!;
        assert.ok(visual.Has(Root, blue.Id), "a light-blue face switches on each client's camera too");
        const tabs = layout.Items.filter((item) => item.Type === Kind.TabButton);
        assert.ok(tabs.length >= 3 && tabs.every((tab) => visual.Has(Root, tab.Id)),
            "tab faces, including icon tabs, switch on each client's camera");

        const skins = actors.filter((actor) => actor.isValid && actor.typeId === WidgetVisualEntity.Skin);
        assert.ok(skins.every((actor) => actor.properties.get(FocusProperty.Local) === true &&
            Number(actor.properties.get(FocusProperty.Reach)) <= 64 &&
            actor.properties.get(VisualProperty.Hovered) === false &&
            actor.writes.at(-1) === VisualProperty.Ready));
        const reaches = new Set(skins.map((actor) => actor.properties.get(FocusProperty.Reach)));
        assert.ok(reaches.has(64) && reaches.has(5), "hover range, limited by Near only's MaxDistance");
        const ppb = view(slider).PixelsPerBlock;
        const near = (actual: unknown, expected: number) =>
            assert.ok(Math.abs(Number(actual) - expected) < 1e-9, `${actual} differs from ${expected}`);
        const bySkin = (index: number) => skins.filter((actor) =>
            actor.properties.get(SkinProperty.Normal) === index);
        const [ track ] = bySkin(WidgetSkin.SliderRail.Index);
        near(track.properties.get(VisualProperty.Width), slider.Content.Width / ppb);
        near(track.properties.get(SkinProperty.BorderX), 2 / ppb);
        near(track.properties.get(VisualProperty.Height), 6 / ppb);
        assert.equal(track.properties.get(SkinProperty.Hover), WidgetSkin.SliderRailHover.Index);
        near(track.properties.get(FocusProperty.Width), slider.Bounds.Width / ppb);
        const [ thumb ] = bySkin(WidgetSkin.SliderHandle.Index);
        near(thumb.properties.get(SkinProperty.BorderX), 3 / ppb);
        near(thumb.properties.get(VisualProperty.Width), 16 / ppb);
        near(thumb.properties.get(VisualProperty.Height), 16 / ppb);
        const depthOf = (actor: typeof thumb) => Number(actor.properties.get(FocusProperty.Depth));
        near(depthOf(thumb) - depthOf(track),
            0.006);
        const [ fill ] = bySkin(WidgetSkin.SliderFill.Index);
        const sliderActors = [ [ thumb, SliderMode.Thumb ], [ fill, SliderMode.Fill ] ] as const;
        const countBeforeSlide = actors.length;
        const slideTo = (value: number) =>
            sync({ ...layout,
                Items: layout.Items.map((item) => item.Id === slider.Id ? { ...item,
                    Props: { ...item.Props,
                        Value: value } } : item) }, pressed);
        for (const value of [ 0, 1, 0.4 ])
        {
            slideTo(value);
            assert.equal(actors.length, countBeforeSlide);
            for (const [ actor, mode ] of sliderActors)
            {
                assert.equal(actor.isValid, true);
                assert.equal(actor.moves, 0);
                assert.equal(actor.properties.get(SliderProperty.Mode), mode);
                assert.equal(actor.properties.get(SliderProperty.Target), value);
                near(actor.properties.get(SliderProperty.Travel), (slider.Content.Width - 16) / ppb);
            }
        }

        sync(layout, pressed);
        const [ dead ] = bySkin(WidgetSkin.ButtonDisabled.Index);
        assert.equal(dead.properties.get(SkinProperty.BorderX), 0);
        assert.equal(dead.properties.get(VisualProperty.Disabled), true);
        const face = bySkin(WidgetSkin.ButtonLightNormal.Index).find((actor) =>
            Math.abs(actor.location.x - Layout.Project(view(pause), {
                X: pause.Bounds.X + pause.Bounds.Width / 2,
                Y: 0 }).x) < 1e-9)!;
        near(face.properties.get(SkinProperty.BorderX), 1 / ppb);
        near(face.properties.get(FocusProperty.OffsetX), 0);
        assert.equal(face.properties.get(SkinProperty.Pressed), WidgetSkin.ButtonLightPressed.Index);
        const appearanceChange = { ...layout,
            Items: layout.Items.map((item) => item.Id === pause.Id ? { ...item,
                Bounds: { ...item.Bounds,
                    Height: 26 },
                Props: { ...item.Props,
                    appearance: "raised" } } : item) };
        const beforeAppearance = actors.length;
        sync(appearanceChange, { Pressed: (item) => item === pause.Id });
        assert.equal(actors.length, beforeAppearance);
        assert.ok(face.isValid);
        near(face.properties.get(VisualProperty.Height), 26 / ppb);
        near(face.properties.get(FocusProperty.Height), 26 / ppb);
        assert.equal(face.properties.get(VisualProperty.Pressed), true);
        sync(layout, pressed);
        const gutter = skins.find((actor) => actor.properties.get(SkinProperty.Hover) ===
            WidgetSkin.ScrollGutter.Index)!;
        assert.equal(gutter.properties.get(SkinProperty.Normal),
            scroll.Props.scrollbarVisibility === "hover" ? HiddenSkin : WidgetSkin.ScrollGutter.Index);
        near(gutter.properties.get(FocusProperty.Width), scroll.Track!.Width / ppb);
        near(gutter.properties.get(VisualProperty.Width), scroll.Scrollbar!.Rail.Width / ppb);
        const scrollSkins = [ WidgetSkin.ScrollGutter, WidgetSkin.ScrollThumbHover,
            WidgetSkin.ScrollArrowUp, WidgetSkin.ScrollArrowDown ];
        sync(layout, { Pressed: (id) => id === scroll.Id });
        for (const skin of scrollSkins)
        {
            const actor = skins.find((entry) => entry.properties.get(SkinProperty.Hover) === skin.Index)!;
            assert.equal(actor.properties.get(SkinProperty.Normal), HiddenSkin);
            assert.equal(actor.properties.get(VisualProperty.Pressed), false,
                "one viewer's press must not reveal the hover scrollbar to all viewers");
        }

        const toggle = actors.find((actor) => actor.isValid && actor.typeId === WidgetVisualEntity.Toggle)!;
        assert.equal(toggle.properties.get(VisualProperty.Checked), false);
        assert.equal(toggle.writes.at(-1), VisualProperty.Ready);
        const originalWrites = toggle.writes.length;
        const count = actors.length;
        sync(layout, pressed);
        assert.equal(toggle.writes.length, originalWrites);
        assert.equal(actors.length, count);
        const changed = { ...layout,
            Items: layout.Items.map((item) => item.Id === lamp.Id
                ? { ...item,
                    Props: { ...item.Props,
                        Checked: true } } : item) };
        sync(changed, { Pressed: (item) => item === lamp.Id });
        assert.deepEqual(toggle.writes.slice(originalWrites),
            [ VisualProperty.Pressed, VisualProperty.Checked ]);
        assert.equal(toggle.moves, 0);
        const lampView = view(lamp);
        const lampCenter = Layout.Project(lampView, { X: lamp.Bounds.X + lamp.Bounds.Width / 2,
            Y: lamp.Bounds.Y + lamp.Bounds.Height / 2 });
        near(toggle.properties.get(FocusProperty.Width), lamp.Bounds.Width / lampView.PixelsPerBlock);
        near(toggle.properties.get(FocusProperty.OffsetX), lampCenter.x - toggle.location.x);
        near(toggle.properties.get(FocusProperty.OffsetY), lampCenter.y - toggle.location.y);
        near(toggle.properties.get(FocusProperty.Depth), lampCenter.z - toggle.location.z);
        assert.ok(Math.abs(Number(toggle.properties.get(FocusProperty.OffsetX))) > 0.1);

        const paint = () => Paint(layout, { Pressed: false }, () => false, undefined,
            (item) => visual.Has(Root, item))
            .flatMap((group) => group.Sprites).some((sprite) => sprite.Particle === ToggleFill);
        assert.equal(paint(), false);
        sync(layout, { ...pressed,
            Eligible: (_view, item) => item.Id !== lamp.Id });
        assert.equal(visual.Has(Root, lamp.Id), false, "a host-blocked control returns to particles");
        assert.equal(toggle.isValid, false);
        assert.equal(paint(), true);
        const crowded = { ...layout,
            Items: [ ...layout.Items, { ...pause,
                Id: -1,
                Order: pause.Order + 1,
                ParentId: undefined,
                Type: Kind.Text } ] };
        sync(crowded, pressed);
        assert.equal(visual.Has(Root, pause.Id), false, "an overlapping painted item keeps server hover");
        assert.ok(visual.Has(Root, lamp.Id));
        sync(layout, pressed);
        const live = () => actors.filter((actor) => actor.isValid).length;
        const single = live();
        visual.Sync([ { Id: Root,
            Layout: layout }, { Id: Root + 1,
            Layout: layout } ], () => pressed);
        assert.equal(live(), 2 * single, "each shared root draws its own controls");
        assert.ok(visual.Has(Root + 1, lamp.Id) && visual.Local(Root + 1, lamp.Id));
        sync(layout, pressed);
        assert.equal(visual.Has(Root + 1, lamp.Id), false, "a root left out of Sync retires its actors");
        assert.equal(live(), single);
        sync();
        assert.equal(actors.some((actor) => actor.isValid), false);
        assert.equal(visual.Has(Root, lamp.Id), false);
        assert.equal(paint(), true);
    }
    finally
    {
        await fixture.Stop();
    }
});

test("both Button appearances select the same native art in all states on actors and particles", async () =>
{
    const { Layout: layout, Stop } = await Commit();
    try
    {
        const buttons = layout.Items.filter((item) => item.Type === Kind.Button &&
            layout.Views.find((view) => view.Id === item.ViewId)?.Transform.position.z === Practice.Z);
        assert.equal(buttons.length, 2);
        for (const button of buttons)
        {
            for (const [ state, art ] of [
                [ "Normal", "ButtonLightNormal" ],
                [ "Hover", "ButtonLightHover" ],
                [ "Pressed", "ButtonLightPressed" ],
                [ "Disabled", "ButtonDisabled" ]
            ] as const)
            {
                const disabled = state === "Disabled";
                const item = { ...button,
                    Props: { ...button.Props,
                        Disabled: disabled } };
                const [ part ] = SkinParts(item)!;
                assert.equal(part[state], art);
                assert.deepEqual(part.Box, button.Bounds);
                const sprites = Paint({ ...layout,
                    Items: [ item ] }, {
                    Active: () => state === "Pressed" || disabled,
                    Control: state === "Hover" || disabled ? item.Id : undefined,
                    Pressed: false
                }, () => false).flatMap((group) => group.Sprites);
                const particle = WidgetImages[art].Image.Particle;
                assert.equal(sprites.length, disabled ? 1 : 9);
                assert.ok(sprites.every((sprite) => sprite.Particle.startsWith(particle)));
            }
        }
    }
    finally
    {
        await Stop();
    }
});

test("blue and purple buttons select matching per-viewer faces and label colors", async () =>
{
    const { Layout: layout, Stop } = await Commit();
    try
    {
        for (const [ prop, value, normal, hovered, pressed ] of [
            [ "hoverColor", "light-blue", "ButtonLightNormal", "ButtonBlueHover", "ButtonBluePressed" ],
            [ "variant", "purple", "ButtonPurpleNormal", "ButtonPurpleHover", "ButtonPurplePressed" ]
        ] as const)
        {
            const button = layout.Items.find((item) =>
                item.Type === Kind.Button && item.Props[prop] === value)!;
            const label = layout.Items.find((item) =>
                item.ParentId === button.Id && item.Type === Kind.Text)!;
            for (const [ state, art ] of [ [ "Normal", normal ], [ "Hover", hovered ],
                [ "Pressed", pressed ], [ "Disabled", "ButtonDisabled" ] ] as const)
            {
                const disabled = state === "Disabled";
                const item = { ...button,
                    Props: { ...button.Props,
                        Disabled: disabled } };
                const frame = { ...layout,
                    Items: [ item, label ] };
                const hover = { Active: () => state === "Pressed",
                    Control: state === "Hover" || disabled ? item.Id : undefined,
                    Pressed: false };
                const sprites = Paint(frame, hover, () => false).flatMap((group) => group.Sprites);
                assert.equal(SkinParts(item)![0][state], art);
                assert.ok(sprites.length > 0 && sprites.every(
                    (sprite) => sprite.Particle === WidgetImages[art].Image.Particle));
                const white = !disabled && (value === "purple" || state !== "Normal");
                assert.deepEqual(LabelColor(label, frame, hover), white ? Tint("#FFFFFF") : undefined);
            }
        }
    }
    finally
    {
        await Stop();
    }
});

test("stepped sliders paint marks on the same stops used for input", async () =>
{
    const { Layout: layout, Stop } = await Commit();
    try
    {
        const original = layout.Items.find((item) => item.Type === Kind.Slider)!;
        const item = { ...original,
            Content: { Height: 16,
                Width: 100,
                X: original.Content.X,
                Y: original.Content.Y },
            Props: { ...original.Props,
                Max: 12,
                Min: 2,
                Step: 3,
                Value: 8 } };
        const parts = SkinParts(item)!;
        const marks = parts.filter((part) => part.Normal === "SliderMark");
        assert.equal(marks.length, 3);
        const center = (box: Layout.Box) => box.X + box.Width / 2;
        assert.deepEqual(marks.map(({ Box }) => SliderValue(item, { X: center(Box),
            Y: Box.Y })), [ 5, 8, 11 ]);
        const thumb = parts.find((part) => part.Normal === "SliderHandle")!;
        const progress = parts.find((part) => part.Normal === "SliderFill")!;
        assert.equal(center(thumb.Box), center(marks[1].Box));
        assert.equal(progress.Box.X + progress.Box.Width, center(thumb.Box));
        assert.ok(marks.every((mark) => progress.Layer! < mark.Layer! && mark.Layer! < thumb.Layer!));
        const { X, Y } = item.Content;
        assert.equal(SliderValue(item, { X,
            Y }), 2);
        assert.equal(SliderValue(item, { X: X + 88,
            Y }), 12, "the shorter final interval can reach Max");

        const sprites = Paint({ ...layout,
            Items: [ item ] }, { Pressed: false }, () => false).flatMap((group) => group.Sprites);
        const paintedMarks = sprites.filter((sprite) =>
            sprite.Particle === WidgetImages.SliderMark.Image.Particle);
        assert.deepEqual(paintedMarks.map((sprite) => sprite.Bounds), marks.map((mark) => mark.Box));
        assert.ok(SkinParts(original)!.every((part) => part.Normal !== "SliderMark"));

        const dense = { ...item,
            Props: { ...item.Props,
                Step: 1e-5 } };
        const denseMarks = SkinParts(dense)!.filter((part) => part.Normal === "SliderMark");
        assert.ok(denseMarks.length > 0 && denseMarks.length < 30);
        for (const mark of denseMarks)
        {
            const value = SliderValue(dense, { X: center(mark.Box),
                Y });
            const represented = 2 + ((center(mark.Box) - X - 8) / 84) * 10;
            assert.ok(Math.abs(value! - represented) < 1e-9);
        }
    }
    finally
    {
        await Stop();
    }
});

test("actor skin layers cover exactly the boxes and borders that particle painting draws", async () =>
{
    const { Layout: layout, Stop } = await Commit();
    try
    {
        let checked = 0;
        for (const item of layout.Items)
        {
            const parts = SkinParts(item);
            // A subtle tab paints a flat Canvas fill rather than widget art; TabButton.test checks it.
            if (!parts || item.Clip || (item.Type === Kind.TabButton && item.Props.appearance === "subtle"))
            {
                continue;
            }

            const sprites = Paint(layout, { Pressed: false }, () => true, undefined, (id) => id !== item.Id)
                .flatMap((group) => group.Sprites);
            for (const part of parts)
            {
                const art = part.Normal ?? part.Hover;
                const particle = WidgetImages[art].Image.Particle;
                const own = sprites.filter((sprite) => sprite.Particle.startsWith(particle));
                assert.ok(own.length > 0, `${item.Type} ${art}`);
                const left = Math.min(...own.map((sprite) => sprite.Bounds.X));
                const top = Math.min(...own.map((sprite) => sprite.Bounds.Y));
                const right = Math.max(...own.map((sprite) => sprite.Bounds.X + sprite.Bounds.Width));
                const bottom = Math.max(...own.map((sprite) => sprite.Bounds.Y + sprite.Bounds.Height));
                const near = (a: number, b: number) =>
                    assert.ok(Math.abs(a - b) < 1e-9, `${item.Type} ${art} ${a} ${b}`);
                near(left, part.Box.X);
                near(top, part.Box.Y);
                near(right, part.Box.X + part.Box.Width);
                near(bottom, part.Box.Y + part.Box.Height);
                const corner = own.find((sprite) => sprite.Bounds.X === left && sprite.Bounds.Y === top)!;
                if (part.Border[0] > 0)
                {
                    near(corner.Bounds.Width, part.Border[0]);
                    near(corner.Bounds.Height, part.Border[1]);
                }
                else
                {
                    assert.equal(own.length, 1);
                }

                checked++;
            }
        }

        assert.ok(checked >= 20);
    }
    finally
    {
        await Stop();
    }
});

test("camera focus falls back for touching, clipped, overlapping and obstructed practice regions", async () =>
{
    const fixture = await Commit();
    try
    {
        const { Layout: layout, Root: root } = fixture;
        const practice = layout.Views.find((view) => view.Transform.position.z === Practice.Z)!;
        const scope = (item: Layout.Item) => item.ViewId === practice.Id && item.Type === Kind.Button;
        const [ first, second ] = layout.Items.filter(scope);
        const check = (change: Layout.Item): ReadonlySet<number> | undefined =>
        {
            const shared = { Audience: root.Audience,
                Layout: { ...layout,
                    Items: layout.Items.map((item) => item.Id === change.Id ? change : item) } };
            return CameraFocus.Pair(shared, [ shared ], practice.Dimension);
        };

        assert.equal(CameraFocus.Pair(root, [ root ], practice.Dimension)?.size, 2);
        for (const x of [ first.Bounds.X + first.Bounds.Width, first.Bounds.X + first.Bounds.Width - 1 ])
        {
            assert.equal(check({ ...second,
                Bounds: { ...second.Bounds,
                    X: x } }), undefined);
        }

        assert.equal(check({ ...second,
            Clip: second.Bounds }), undefined);
        const overlay = { Audience: root.Audience,
            Layout: { ...layout,
                Views: [ { ...practice,
                    Transform: { ...practice.Transform,
                        position: { ...practice.Transform.position,
                            z: Practice.Z - 1.5 } } } ] } };
        assert.equal(CameraFocus.Pair(root, [ root, overlay ], practice.Dimension), undefined);
        const eye = { x: Practice.X,
            y: EyeLevel,
            z: Practice.Z - 2 };
        assert.ok(CameraFocus.InLane(eye));
        assert.equal(CameraFocus.InLane({ ...eye,
            z: Practice.Z + 1 }), false);
        assert.ok(CameraFocus.Clear(() => true));
        assert.equal(CameraFocus.Clear(({ x, z }) => x !== 0 || z !== Practice.Z - 1.5), false);
        const center = Layout.Project(practice, { X: first.Bounds.X + first.Bounds.Width / 2,
            Y: first.Bounds.Y + first.Bounds.Height / 2 });
        const ray = { Direction: { x: center.x - eye.x,
            y: center.y - eye.y,
            z: center.z - eye.z },
        Origin: eye };
        assert.equal(Pointer.Cast([ root ], ray, { Dimension: practice.Dimension })?.Control?.Id, first.Id);
        assert.equal(Pointer.Cast([ root ], ray, { Dimension: practice.Dimension,
            Obstruction: 1 }), undefined);
    }
    finally
    {
        await fixture.Stop();
    }
});

test("stationary targets cover committed buttons and reconcile independently of aim", async () =>
{
    const { Layout: layout, Root: root, Stop } = await Commit();
    try
    {
        const view = layout.Views.find((candidate) => candidate.Transform.position.z === Practice.Z)!;
        const ids = CameraFocus.Pair(root, [ root ], view.Dimension)!;
        const buttons = layout.Items.filter((item) => ids.has(item.Id));
        const region = AnchoredTargets.Build(layout, ids, "region")!;
        const panel = AnchoredTargets.Build(layout, ids, "panel")!;
        assert.ok(region.Targets.length > 2);
        assert.equal(panel.Targets.length, 1);
        const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-8;
        for (const button of buttons)
        {
            const { X, Y, Width, Height } = button.Bounds;
            const half = WidgetTarget.Cell.Width * view.PixelsPerBlock / 2;
            const height = WidgetTarget.Cell.Height * view.PixelsPerBlock;
            const cells = region.Targets.filter((target) => target.Item === button.Id);
            const points = cells.map((target) => Layout.Unproject(view, target.Position));
            assert.ok(near(Math.min(...points.map((point) => point.X - half)), X));
            assert.ok(near(Math.max(...points.map((point) => point.X + half)), X + Width));
            assert.ok(near(Math.min(...points.map((point) => point.Y - height)), Y));
            assert.ok(near(Math.max(...points.map((point) => point.Y)), Y + Height));
            assert.ok(cells.every(({ Position }) => near(Position.z - WidgetTarget.Cell.Width / 2,
                Practice.Z + AnchoredTargets.Inset)));
        }

        const midpoint = Layout.Project(view, { X: (buttons[0].Bounds.X + buttons[0].Bounds.Width +
            buttons[1].Bounds.X) / 2,
        Y: buttons[0].Bounds.Y + 1 });
        assert.ok(Math.abs(midpoint.x - panel.Targets[0].Position.x) < WidgetTarget.Panel.Width / 2);
        assert.ok(region.Targets.every((target) =>
            Math.abs(midpoint.x - target.Position.x) > WidgetTarget.Cell.Width / 2));
        assert.equal(AnchoredTargets.Build({ ...layout,
            Views: layout.Views.map((entry) => entry.Id === view.Id ? { ...view,
                Transform: { ...view.Transform,
                    rotation: { w: 0.5,
                        x: 0,
                        y: Math.sqrt(0.75),
                        z: 0 } } } : entry) }, ids, "region"),
        undefined);
        const removed: Array<string> = [];
        const spawned: Array<string> = [];
        const moved: Array<Vector3> = [];
        const spawn = (typeId: string) =>
        {
            const id = String(spawned.length);
            spawned.push(id);
            return { id,
                isValid: true,
                remove()
                {
                    removed.push(id);
                    this.isValid = false;
                },
                teleport: (position: Vector3) => moved.push(position),
                typeId };
        };

        const stale = spawn(WidgetTarget.Cell.Type);
        const service = AnchoredTargets.Create({ getEntities: ({ type }: { readonly type: string }) =>
            type === stale.typeId ? [ stale ] : [],
        spawnEntity: spawn } as unknown as Dimension);
        assert.deepEqual(removed, [ stale.id ]);
        service.Sync(region);
        assert.ok(service.Covers(layout, buttons[0].Id));
        assert.equal(service.Find(layout, "1")?.Item, buttons[0].Id);
        const changed = { ...layout };
        assert.equal(service.Covers(changed, buttons[0].Id), false);
        service.Sync(AnchoredTargets.Build(changed, ids, "region"));
        assert.equal(spawned.length, 1 + region.Targets.length);
        assert.deepEqual(moved, []);
        const shifted = { ...layout,
            Views: layout.Views.map((entry) => entry.Id === view.Id ? { ...view,
                Transform: { ...view.Transform,
                    position: { ...view.Transform.position,
                        x: view.Transform.position.x + 0.1 } } } : entry) };
        service.Sync(AnchoredTargets.Build(shifted, ids, "region"));
        assert.equal(spawned.length, 1 + region.Targets.length);
        assert.equal(moved.length, region.Targets.length);
        service.Sync(panel);
        const panelId = spawned.at(-1)!;
        assert.equal(service.Find(layout, panelId)?.Mode, "panel");
        assert.equal(service.Find(layout, "1"), undefined);
        service.Sync();
        assert.equal(removed.length, spawned.length);
        assert.equal(service.Covers(layout, buttons[0].Id), false);
    }
    finally
    {
        await Stop();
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
            const tints = new Map<string, ReturnType<typeof Tint>>([
                [ WidgetImages.BossEmpty.Image.Particle, Tint("#AA00AA") ],
                [ WidgetImages.BossFull.Image.Particle, Tint("#AA00AA") ],
                [ WidgetImages.RecipeBookIcon.Image.Particle, Tint("#242424") ]
            ]);
            for (const sprite of art)
            {
                assert.deepEqual(sprite.Tint, tints.get(sprite.Particle) ?? white);
            }

            const bars = layout.Items.filter((item) => item.Type === Kind.Bar);
            assert.deepEqual(bars.map((item) => item.Props.Kind),
                [ "health", "hunger", "armor", "air", "experience", "boss", "health" ]);
            const painted = Paint(layout, { Pressed: false }, () => false)
                .find((group) => group.View.Id === bars[0]!.ViewId)!.Sprites;
            for (const { Image } of [ WidgetImages.HealthHalf, WidgetImages.HungerHalf,
                WidgetImages.ArmorHalf, WidgetImages.AirFull, WidgetImages.ExperienceFull,
                WidgetImages.BossFull ])
            {
                assert.ok(painted.some((sprite) => sprite.Particle === Image.Particle), Image.Particle);
            }

            const particles = (hover: Parameters<typeof Paint>[1], scrollbar = false): Array<string> =>
                Paint(layout, hover, () => scrollbar).flatMap((group) =>
                    group.Sprites.map((sprite) => sprite.Particle));
            const idle = particles({ Pressed: false });
            assert.ok(idle.includes("bedform_canvas:widget_button_light_normal"));
            assert.ok(idle.includes(WidgetImages.SliderHandle.Image.Particle));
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
            assert.ok(particles({ Pressed: false }, true)
                .includes("bedform_canvas:widget_scroll_thumb_hover"));
            const scroll = layout.Items.find((item) => item.Type === Kind.ScrollView)!;
            const shared = (shown: boolean, track?: number) => Paint(layout, { Active: () => true,
                Pressed: false,
                Track: track }, () => shown, undefined, (id) => id === scroll.Id)
                .flatMap((group) => group.Sprites)
                .map((sprite) => sprite.Particle);
            const thumb = WidgetImages.ScrollThumbHover.Image.Particle;
            assert.ok(!shared(true, scroll.Id).includes(thumb), "the aimed viewer already sees the actors");
            assert.ok(shared(true).includes(thumb),
                "only the off-track gesture owner receives retention paint");
            assert.ok(!shared(false).includes(thumb), "another viewer receives no retention paint");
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

test("scrolling clips image geometry, frame UVs and pointer admission to the same rectangle", () =>
{
    const source = { ...WidgetImages.ButtonDisabled.Image,
        FrameCount: 2,
        FrameTicks: 1 };
    const image = { Children: [],
        Hidden: false,
        Id: 3,
        Props: { Height: 20,
            OnActivate: () => undefined,
            Source: source,
            Width: 16 },
        Type: Kind.Image };
    const viewport = { Children: [ image ],
        Hidden: false,
        Id: 2,
        Props: { Height: 10,
            ScrollY: 5,
            Width: 20,
            scrollbarVisibility: "hidden" },
        Type: Kind.ScrollView };
    const layout = Layout.Compute([ { Children: [ viewport ],
        Hidden: false,
        Id: 1,
        Props: { Dimension: "minecraft:overworld" },
        Type: Kind.View } ]);
    const [ sprite ] = Paint(layout, { Pressed: false }, () => false, undefined, undefined, 1)[0]!.Sprites;
    assert.deepEqual(sprite.Bounds, { Height: 10,
        Width: 16,
        X: 0,
        Y: 0 });
    assert.deepEqual(sprite.UV, { Height: source.Height / 2,
        Width: source.Width,
        X: 0,
        Y: source.Height * 1.25 });
    assert.equal(Pointer.Regions(layout, 1, { X: 4,
        Y: 4 })[0]?.Item.Id, image.Id);
    assert.ok(!Pointer.Regions(layout, 1, { X: 4,
        Y: 11 }).some((region) => region.Item.Id === image.Id));
});

test("hover and press recolor only the enabled toggle thumb, which rests flush with the back", async () =>
{
    const fixture = await Commit();
    try
    {
        const toggle = fixture.Layout.Items.find(({ Type }) => Type === Kind.Toggle)!;
        const paint = (checked: boolean, hovered: boolean, disabled: boolean = false,
            size: number = 1, pressed: boolean = false) =>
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
            return Paint(layout, { Active: (id) => pressed && id === toggle.Id,
                Control: hovered ? toggle.Id : undefined,
                Pressed: hovered && pressed }, () => false).flatMap(({ Sprites }) => Sprites);
        };

        for (const size of [ 1, 0.5 ])
        {
            for (const checked of [ false, true ])
            {
                const sprites = paint(checked, false, false, size);
                const [ track ] = sprites;
                const thumb = sprites.find(({ Bounds }) => Bounds.Height === 16 * size)!;
                assert.ok(track.Layer < thumb.Layer);
                assert.equal(track.Bounds.Height, 14 * size);
                assert.equal(thumb.Bounds.Height, 16 * size);
                assert.equal(track.Bounds.Y + track.Bounds.Height, thumb.Bounds.Y + thumb.Bounds.Height);
                assert.equal(thumb.Bounds.X - track.Bounds.X, (checked ? 15 : 0) * size);
                assert.equal(track.Bounds.Width, 30 * size);
                assert.ok(sprites.every(({ Bounds }) => Bounds.Height <= 16 * size &&
                    Bounds.X >= track.Bounds.X &&
                    Bounds.X + Bounds.Width <= track.Bounds.X + track.Bounds.Width));
                const rect = (Bounds: Layout.Box, parent: Layout.Box) => [
                    (Bounds.X - parent.X) / size, (Bounds.Y - parent.Y) / size,
                    Bounds.Width / size, Bounds.Height / size
                ];
                assert.deepEqual(sprites.slice(2, 6).map(({ Bounds }) => rect(Bounds, track.Bounds)), [
                    [ 1, 1, 28, 1 ], [ 1, 12, 28, 1 ], [ 1, 2, 1, 10 ], [ 28, 2, 1, 10 ]
                ]);
                assert.ok(sprites.slice(2, 6).every(({ Tint: color }) =>
                    JSON.stringify(color) === JSON.stringify(Tint(checked ? "#65964E" : "#A0A1A4"))));
                const [ rim, face ] = sprites.slice(-3);
                assert.deepEqual(rect(rim.Bounds, thumb.Bounds), [ 1, 1, 13, 14 ]);
                assert.deepEqual(rect(face.Bounds, thumb.Bounds), [ 2, 2, 11, 10 ]);
                assert.deepEqual(rim.Tint, Tint("#F0F1F2"));
                assert.deepEqual(face.Tint, Tint("#C6C8CA"));
                const highlighted = paint(checked, true, false, size);
                assert.deepEqual(highlighted.slice(0, -4), sprites.slice(0, -4));
                assert.deepEqual(highlighted.slice(-4).map(({ Tint: color }) => color),
                    [ "#1E1E1F", "#E6E8EB", "#B1B2B5", "#58585A" ].map((color) => Tint(color)));
                assert.deepEqual(paint(checked, false, false, size, true), highlighted);
                assert.deepEqual(paint(checked, true, false, size, true), highlighted);
                assert.deepEqual(paint(checked, true, true, size, true), paint(checked, false, true, size));
            }
        }
    }
    finally
    {
        await fixture.Stop();
    }
});

test("the 3D toggle hits each edge after three ticks, rebounds twice, and reverses in place", async () =>
{
    const fixture = await Commit();
    try
    {
        const { Layout: layout } = fixture;
        const item = layout.Items.find(({ Type }) => Type === Kind.Toggle)!;
        const view = layout.Views.find(({ Id }) => Id === item.ViewId)!;
        const origin = PoseOf(view).Position;
        const particles: Array<{ X: number;
            Red: number }> = [];
        let red = 0;
        let tick = 0;
        const surface = Create({
            CreateVariables: () => ({ setColorRGBA: (_, color) => { red = color.red; },
                setFloat: () => undefined,
                setVector3: () => undefined }),
            DepthWrite: () => true,
            OnError: (error) => { throw error; },
            Source: () => undefined,
            Tick: () => tick,
            Tracker: () => undefined
        }).Create({ RootId: 0,
            Viewer: { dimension: { id: view.Dimension },
                getHeadLocation: () => origin,
                id: "p",
                isValid: true,
                spawnParticle: (id: string, location: { x: number }) =>
                {
                    assert.equal(id, ToggleFill + OrientedSuffix + DepthSuffix);
                    particles.push({ Red: red,
                        X: location.x });
                } } as Renderer.Viewer } as Renderer.SurfaceContext);
        const commit = (checked: boolean) => surface.Commit({
            Layout: { ...layout,
                Items: [ { ...item,
                    Props: { ...item.Props,
                        Checked: checked } } ],
                Views: [ view ] },
            Nodes: [],
            Revision: tick
        });
        const draw = (at: number) =>
        {
            tick = at;
            particles.length = 0;
            surface.Update();
            return { Back: particles[0].X,
                Red: particles[1].Red,
                Thumb: particles.at(-4)!.X };
        };

        commit(false);
        const off = draw(0);
        tick = 1;
        commit(true);
        const forward = Array.from({ length: 8 }, (_, index) => draw(index + 1));
        const on = forward[3];
        const positions = (frames: typeof forward) => frames.map(({ Thumb }) =>
            Math.round(100 * (Thumb - off.Thumb) / (on.Thumb - off.Thumb)) + 0);
        assert.deepEqual(positions(forward), [ 0, 11, 44, 100, 88, 100, 96, 100 ]);
        assert.ok(forward.every(({ Back }) => Back === off.Back));
        assert.ok(off.Red > forward[1].Red && forward[1].Red > forward[2].Red && forward[2].Red > on.Red);
        assert.ok(forward.slice(3).every(({ Red }) => Red === on.Red));
        tick = 9;
        commit(false);
        const backward = Array.from({ length: 8 }, (_, index) => draw(index + 9));
        assert.deepEqual(positions(backward), [ 100, 89, 56, 0, 12, 0, 4, 0 ]);
        assert.deepEqual(backward.at(-1), off);

        tick = 17;
        commit(true);
        const midway = draw(18);
        commit(true);
        assert.deepEqual(draw(18), midway);
        commit(false);
        assert.deepEqual(draw(18), midway);
        assert.deepEqual(draw(25), off);
        surface.Dispose();
    }
    finally
    {
        await fixture.Stop();
    }
});

test("the slider particle surface settles across both overshoots and retargets in place", async () =>
{
    const { Layout: layout, Stop } = await Commit();
    try
    {
        const item = layout.Items.find(({ Type }) => Type === Kind.Slider)!;
        const view = layout.Views.find(({ Id }) => Id === item.ViewId)!;
        const drawn: Array<number> = [];
        let tick = 0;
        const surface = Create({
            CreateVariables: () => ({ setColorRGBA: () => undefined,
                setFloat: () => undefined,
                setVector3: () => undefined }),
            DepthWrite: () => false,
            OnError: (error) => { throw error; },
            Source: () => undefined,
            Tick: () => tick,
            Tracker: () => undefined
        }).Create({ RootId: 0,
            Viewer: { dimension: { id: view.Dimension },
                getHeadLocation: () => PoseOf(view).Position,
                id: "p",
                isValid: true,
                spawnParticle: (id: string, location: { x: number }) =>
                {
                    if (id === WidgetImages.SliderHandle.Image.Particle + OrientedSuffix)
                    {
                        drawn.push(location.x);
                    }
                } } as Renderer.Viewer } as Renderer.SurfaceContext);
        const commit = (value: number) => surface.Commit({
            Layout: { ...layout,
                Items: [ { ...item,
                    Props: { ...item.Props,
                        Value: value } } ],
                Views: [ view ] },
            Nodes: [],
            Revision: tick
        });
        const draw = (at: number, fraction: number) =>
        {
            tick = at;
            drawn.length = 0;
            surface.Update();
            assert.ok(drawn.length > 0);
            const actual = (Math.min(...drawn) + Math.max(...drawn)) / 2;
            const expected = Layout.Project(view, {
                X: item.Content.X + 8 + (item.Content.Width - 16) * fraction,
                Y: 0
            }).x;
            assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
        };

        commit(0.2);
        draw(0, 0.2);
        commit(0.8);
        draw(0, 0.2);
        draw(3, 0.872);
        commit(0.8);
        draw(5, 0.776);
        draw(7, 0.8);
        commit(0.4);
        draw(10, 0.352);
        commit(0.6);
        draw(10, 0.352);
        draw(13, 0.62976);
        draw(17, 0.6);
        commit(1);
        draw(20, 1 + Math.min(0.048, 4 / (item.Content.Width - 16)));
        draw(22, 0.984);
        draw(24, 1);
        surface.Dispose();
    }
    finally
    {
        await Stop();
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
        assert.ok(edges.length > 0 && edges.every(({ Bounds }) => Bounds.Width === 1));
        assert.ok(quads.every(({ Particle }) => !Particle.startsWith("bedform_canvas:rectangle")));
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
                    assert.equal(sprite.Bounds.Width, 1);
                }

                if (sprite.UV.Y === 0 || sprite.UV.Y === 3)
                {
                    assert.equal(sprite.Bounds.Height, 1);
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

test("the built packs depend on BedformCanvas and the bundle imports only native modules", async () =>
{
    const packs = await Build();
    const behavior = JSON.parse(await readFile(path.join(packs.Behavior, "manifest.json"), "utf8"));
    const canvas = JSON.parse(await readFile(path.join(packs.CanvasBehavior, "manifest.json"), "utf8"));
    assert.equal(behavior.header.uuid, Identity.Behavior);
    assert.ok(behavior.dependencies.some((entry: { uuid?: string }) => entry.uuid === canvas.header.uuid));
    const script = await readFile(path.join(packs.Behavior, "scripts/main.js"), "utf8");
    const imports = [ ...script.matchAll(/^import\s+(?:[^;]+?\sfrom\s+)?"([^"]+)"/gmu) ]
        .map((match) => match[1]);
    assert.deepEqual([ ...new Set(imports) ].sort(), [ "@minecraft/server", "@minecraft/server-ui" ]);
    assert.ok(behavior.dependencies.some((entry: { module_name?: string }) =>
        entry.module_name === "@minecraft/server-ui"), "the text field editor's form module is declared");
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
    const probeFile = path.join(packs.Resource, "animations/item_use_probe.animation.json");
    const probe = JSON.parse(await readFile(probeFile, "utf8"))
        .animations["animation.widget_demo.item_use_probe"];
    assert.equal(probe.animation_length, 15);
    assert.match(probe.bones.head.position[0], /query\.is_using_item/u);
    assert.match(probe.bones.head.position[1], /query\.item_in_use_duration/u);
    const texture = await readFile(path.join(packs.Resource, "textures/entity/panel_quad.tga"));
    assert.deepEqual(texture.subarray(18), Buffer.alloc(16 * 16 * 4, Buffer.from([ 0xC6, 0xC6, 0xC6, 3 ])));
    const beamModel = JSON.parse(await readFile(path.join(packs.Resource,
        "models/entity/pointer_beam.geo.json"), "utf8"));
    const beamBones = beamModel["minecraft:geometry"][0].bones;
    const [ near ] = beamBones.find(({ name }: { name: string }) => name === "beam_tip").cubes;
    const [ nearMiddle, farMiddle, far ] = beamBones.find(({ name }: { name: string }) => name === "beam_shaft").cubes;
    const beamTexture = await readFile(path.join(packs.Resource,
        `textures/entity/pointer_beam_${Palette[0].slice(1).toLowerCase()}.tga`));
    const width = beamTexture.readUInt16LE(12);
    const height = beamTexture.readUInt16LE(14);
    const alpha = (x: number, y: number): number =>
        beamTexture[18 + ((height - 1 - Math.floor(y)) * width + Math.floor(x)) * 4 + 3];
    // The tip peaks at the hand. The cursor-side section eases in from clear and back out to clear.
    assert.ok(near.uv.south && !far.uv.north, "only the end at the hand has a cap");
    for (const [ end, outerAtMaxZ ] of [ [ near, true ], [ farMiddle, true ], [ far, false ] ] as const)
    {
        for (const face of [ "east", "west", "up", "down" ])
        {
            const { uv: [ u, v ], uv_size: [ w, h ] } = end.uv[face];
            // Fraction 0 is the start of the strip and 1 is the junction with the next section.
            const sample = (fraction: number): number =>
            {
                const along = outerAtMaxZ === (face === "east" || face === "up") ? fraction : 1 - fraction;
                return face === "east" || face === "west" ? alpha(u + along * w, v + h / 2) :
                    alpha(u + w / 2, v + along * h);
            };

            if (end === near)
            {
                const peak = Math.round(255 * TipAlpha);
                const [ middleU, middleV ] = nearMiddle.uv[face].uv;
                assert.equal(sample(0.4), peak, face);
                assert.ok(sample(0.6) < peak && sample(0.6) > sample(0.85), face);
                assert.equal(sample(0.98), alpha(middleU, middleV), face);
            }
            else
            {
                assert.equal(sample(0.02), 0, face);
                assert.ok(sample(0.3) < sample(0.6) && sample(0.6) < sample(0.98), face);
            }

            assert.equal(sample(0.98), Math.round(255 * MiddleAlpha), face);
        }
    }

    for (const suffix of [ OrientedSuffix, OrientedSuffix + DepthSuffix ])
    {
        const file = path.join(packs.Resource, `particles/${ToggleFill.split(":")[1]}${suffix}.json`);
        const { particle_effect: particle } = JSON.parse(await readFile(file, "utf8"));
        assert.equal(particle.description.identifier, ToggleFill + suffix);
        assert.equal(particle.components["minecraft:particle_lifetime_expression"].max_lifetime, 0.05);
    }
});
