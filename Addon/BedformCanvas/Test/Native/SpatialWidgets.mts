/**
 * Runs the spatial widget renderer, pointer and input router against an isolated native BDS world.
 * A second process checks the router's startup sweep against a proxy saved by the first process.
 *
 * @module bedform-canvas/Test/Native/SpatialWidgets
 *
 * @file      SpatialWidgets.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Native evidence uses contextual callback types and chronological field order. */
/* eslint-disable @typescript-eslint/typedef, sort-keys, @stylistic/max-len */

import * as C from "../../../../Package/Bedform/Source/Spatial/Components.js";
import * as Interaction from "../../../../Package/Bedform/Source/Spatial/Interaction.js";
import * as Inventory from "../../../../Package/Bedform/Source/Spatial/Inventory.js";
import * as Layout from "../../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as Renderer from "../../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Text from "../../../../Package/Bedform/Source/Spatial/Text.js";
import { BlockTypes, Direction, GameMode, HudElement, InputPermissionCategory, ItemStack, MolangVariableMap, TextPrimitive, system, world } from "@minecraft/server";
import { CurveEntity, CurveProperty } from "../../../../Package/Bedform/Source/Canvas/Public/Curve.js";
import type { Dimension, DimensionLocation, Entity, PlayerInteractWithEntityBeforeEvent } from "@minecraft/server";
import { DynamicProperty, FixtureItem, Marker, TickingArea } from "./Keys.mjs";
import { EntityProperty, FocusProperty, HiddenSkin, SkinProperty, SliderMode, SliderProperty, WidgetSkin,
    WidgetVisualEntity }
    from "../../Public/WidgetVisual.js";
import { EntityProperty as HolderProperty, InventoryAsset } from
    "../../../../Package/Bedform/Source/Spatial/Internal/InventoryAssets.js";
import { Emit } from "../../../../Package/Bedform/Source/Canvas/Surface.js";
import { FrameSprites } from "../../../../Package/Bedform/Source/Canvas/Frame.js";
import { Kind } from "../../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { SimulatedPlayer } from "@minecraft/server-gametest";
import { WidgetTarget } from "../../Public/WidgetTarget.js";
import { createElement as h } from "../../../../Package/Bedform/Source/Spatial/React/index.js";
import { spawnSimulatedPlayer } from "@minecraft/server-gametest";

const Position = { x: 0.5,
    y: -60,
    z: 0.5 };
const OtherPosition = { ...Position,
    x: 1.5 };
const Bow = "minecraft:bow";
const Stick = "minecraft:stick";
const Wait = (ticks: number) => new Promise<void>((resolve) => system.runTimeout(resolve, ticks));

/**
 * Fails the fixture with the native condition that did not hold.
 *
 * @throws { Error } The condition failed.
 *
 * @category Testing
 * @since 1.0.2
 */
function Check(condition: unknown, label: string): asserts condition
{
    if (!condition)
    {
        throw new Error(label);
    }
}

/**
 * Waits for a bounded number of native updates to observe committed or asynchronous state.
 *
 * @throws { Error } The predicate timed out.
 *
 * @category Testing
 * @since 1.0.2
 */
async function Until(label: string, predicate: () => boolean): Promise<void>
{
    for (let tick = 0; tick < 80; tick++)
    {
        if (predicate())
        {
            return;
        }

        await Wait(1);
    }

    throw new Error(`${label} did not occur within 80 ticks.`);
}

/**
 * Compares a simulated air swing with a directed melee attempt against a disposable target.
 *
 * @category Testing
 * @since 1.0.7
 */
async function ObserveAttack(dimension: Dimension, player: SimulatedPlayer): Promise<unknown>
{
    const target = dimension.spawnEntity("minecraft:armor_stand", { ...player.location,
        x: player.location.x + 1 });
    const hits: Array<string> = [];
    const entityHit = world.afterEvents.entityHitEntity.subscribe(({ damagingEntity, hitEntity }) =>
    {
        if (damagingEntity.id === player.id)
        {
            hits.push(hitEntity.typeId);
        }
    });
    try
    {
        const head = player.getHeadLocation();
        player.lookAtLocation({ ...head,
            y: head.y + 5 });
        const airAccepted = player.attack();
        await Wait(12);
        const airHits = hits.splice(0);
        const targetAccepted = player.attackEntity(target);
        await Wait(3);
        return { AirAccepted: airAccepted,
            AirHits: airHits,
            TargetAccepted: targetAccepted,
            TargetHits: hits };
    }
    finally
    {
        world.afterEvents.entityHitEntity.unsubscribe(entityHit);
        if (target.isValid)
        {
            target.remove();
        }
    }
}

/**
 * Aims a simulated player at the center of a committed layout item.
 *
 * @category Testing
 * @since 1.0.2
 */
function Aim(player: SimulatedPlayer, root: Renderer.Root, bounds: Layout.Box): void
{
    const view = root.Layout?.Views[0];
    Check(view, "View was not committed");
    player.lookAtLocation(Layout.Project(view, { X: bounds.X + bounds.Width / 2,
        Y: bounds.Y + bounds.Height / 2 }));
}

/**
 * Compares the real entity ray boxes of the two stationary target shapes in an isolated lane.
 *
 * @category Testing
 * @since 1.0.5
 */
async function QualifyStationaryTargets(dimension: Dimension, player: SimulatedPlayer): Promise<unknown>
{
    const front = 2.5;
    const middle = -58.4;
    player.teleport(Position);
    player.selectedSlotIndex = 1;
    const guest = spawnSimulatedPlayer({ dimension,
        ...OtherPosition }, "WidgetRayGuest", GameMode.Creative);
    await Wait(2);
    const actors = new Array<Entity>();
    const spawn = (shape: typeof WidgetTarget[keyof typeof WidgetTarget], x: number): Entity =>
    {
        const actor = dimension.spawnEntity(shape.Type, { x,
            y: middle - shape.Height / 2,
            z: front + shape.Width / 2 + 0.01 });
        actors.push(actor);
        return actor;
    };

    const aim = async (viewer: SimulatedPlayer, x: number, y: number = middle): Promise<void> =>
    {
        viewer.lookAtLocation({ x,
            y,
            z: front });
        await Wait(1);
    };

    const ray = (viewer: SimulatedPlayer, ignoreBlockCollision: boolean = false) =>
        viewer.getEntitiesFromViewDirection({ maxDistance: 4,
            ignoreBlockCollision }).sort((a, b) => a.distance - b.distance);
    const entityEvents: Array<string> = [];
    const blockEvents: Array<string> = [];
    const entitySub = world.beforeEvents.playerInteractWithEntity.subscribe((event) =>
    {
        if (event.player.id === player.id)
        {
            entityEvents.push(event.target.typeId);
        }
    });
    const blockSub = world.beforeEvents.playerInteractWithBlock.subscribe((event) =>
    {
        if (event.player.id === player.id)
        {
            blockEvents.push(event.block.typeId);
        }
    });
    const obstruction = dimension.getBlock({ x: 0,
        y: -59,
        z: 1 });
    Check(obstruction?.isAir, "native comparison lane starts obstructed");
    try
    {
        const left = spawn(WidgetTarget.Cell, 0.2);
        const right = spawn(WidgetTarget.Cell, 0.8);
        const points = [ -0.2, 0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 0.9, 1, 1.2 ];
        const coverage = async (targets: ReadonlyArray<string>): Promise<Array<boolean>> =>
        {
            const hits: Array<boolean> = [];
            for (const x of points)
            {
                await aim(player, x);
                hits.push(ray(player).some((hit) => targets.includes(hit.entity.id)));
            }

            return hits;
        };

        const one = await coverage([ left.id, right.id ]);
        Check(one[3] && one[7], `cells did not cover their centers: ${JSON.stringify(one)}`);
        player.teleport({ ...Position,
            x: -0.7 });
        await Wait(2);
        const oblique = await coverage([ left.id, right.id ]);
        player.teleport(Position);
        await Wait(2);
        await aim(guest, 0.8);
        await aim(player, 0.2);
        Check(left.getEffect("invisibility") && right.getEffect("invisibility"),
            "stationary cells did not receive invisibility");
        Check(ray(player).some((hit) => hit.entity.id === left.id) &&
            ray(guest).some((hit) => hit.entity.id === right.id), "native viewers could not see distinct existing cells");
        const use = player.interact();
        await Wait(2);
        player.stopInteracting();
        left.remove();
        right.remove();

        const panel = spawn(WidgetTarget.Panel, 0.5);
        const two = await coverage([ panel.id ]);
        Check(panel.getEffect("invisibility"), "stationary panel did not receive invisibility");
        Check(two.every(Boolean), `panel did not span gap and outside edges: ${JSON.stringify(two)}`);
        await aim(player, 0.5, middle + 0.35);
        const high = ray(player).some((hit) => hit.entity.id === panel.id);
        panel.setRotation({ x: 0,
            y: 45 });
        const rotated = await coverage([ panel.id ]);
        Check(rotated.every((hit, index) => hit === two[index]), "yaw changed sampled panel coverage");
        await aim(player, 0.5);

        const item = dimension.spawnEntity("minecraft:armor_stand", { x: 0.5,
            y: -60,
            z: 3.5 });
        actors.push(item);
        const order = ray(player).map((hit) => hit.entity.typeId);
        Check(order.indexOf(panel.typeId) === 0 && order.includes(item.typeId),
            "the panel did not precede an ordinary entity along the same ray");
        obstruction.setType("minecraft:stone");
        const blocked = !ray(player).some((hit) => hit.entity.id === panel.id);
        const unoccluded = ray(player, true).some((hit) => hit.entity.id === panel.id);
        Check(blocked && unoccluded, "front-block occlusion did not fence the entity ray");
        obstruction.setType("minecraft:lever");
        const blockUse = player.interactWithBlock(obstruction.location, Direction.North);
        await Wait(2);
        player.stopInteracting();
        return { Points: points,
            RegionCoverage: one,
            ObliqueRegionCoverage: oblique,
            PanelCoverage: two,
            RotatedPanelCoverage: rotated,
            PanelAboveCell: high,
            SeparateViewerRays: true,
            BlockOccluded: blocked,
            EntityOrder: order,
            EmptyHandUse: use,
            BlockUse: blockUse,
            EntityEvents: entityEvents,
            BlockEvents: blockEvents };
    }
    finally
    {
        world.beforeEvents.playerInteractWithEntity.unsubscribe(entitySub);
        world.beforeEvents.playerInteractWithBlock.unsubscribe(blockSub);
        obstruction.setType("minecraft:air");
        for (const actor of actors)
        {
            if (actor.isValid)
            {
                actor.remove();
            }
        }

        guest.disconnect();
    }
}

/**
 * Checks the actual behavior entities and confirms that their state changes preserve proxy routing.
 *
 * @category Testing
 * @since 1.0.3
 */
async function QualifyVisualActors(dimension: Dimension, player: SimulatedPlayer, root: Renderer.Root,
    button: Layout.Item, pointer: Pointer.Tracker, router: Interaction.Router): Promise<void>
{
    const view = root.Layout?.Views[0];
    Check(view, "missing visual actor test view");
    const position = Layout.Project(view, { X: button.Bounds.X + button.Bounds.Width / 2,
        Y: button.Bounds.Y + button.Bounds.Height / 2 });
    const buttonActor = dimension.spawnEntity(WidgetVisualEntity.Button, position);
    const toggle = dimension.spawnEntity(WidgetVisualEntity.Toggle, { ...position,
        x: position.x + 1.5 });
    const skin = dimension.spawnEntity(WidgetVisualEntity.Skin, { ...position,
        x: position.x - 1.5 });
    const proxyId = router.Proxy(player.id)?.id;
    try
    {
        for (const actor of [ buttonActor, toggle, skin ])
        {
            Check(actor.getProperty(EntityProperty.Ready) === false, "visual actor was visible before initialization");
            actor.setRotation({ x: 0,
                y: 0 });
            actor.setProperty(EntityProperty.Width, 0.75);
            actor.setProperty(EntityProperty.Height, 0.5);
            actor.setProperty(EntityProperty.Ready, true);
        }

        for (const checked of [ true, false, true ])
        {
            buttonActor.setProperty(EntityProperty.Pressed, checked);
            buttonActor.setProperty(EntityProperty.Hovered, !checked);
            buttonActor.setProperty(EntityProperty.Disabled, !checked);
            buttonActor.setProperty(FocusProperty.Local, checked);
            buttonActor.setProperty(FocusProperty.Depth, 0.002);
            buttonActor.setProperty(FocusProperty.Reach, 3);
            toggle.setProperty(EntityProperty.Checked, checked);
            const writes = [ [ SkinProperty.BorderX, checked ? 0 : 0.0125 ], [ SkinProperty.BorderY, 0.025 ],
                [ SkinProperty.Normal, checked ? HiddenSkin : WidgetSkin.ScrollGutter.Index ],
                [ SkinProperty.Hover, WidgetSkin.SliderThumbHover.Index ],
                [ SkinProperty.Pressed, WidgetSkin.ButtonLightPressed.Index ],
                [ SkinProperty.Disabled, WidgetSkin.ButtonDisabled.Index ],
                [ SliderProperty.Mode, checked ? SliderMode.Thumb : SliderMode.Fill ],
                [ SliderProperty.Target, Number(checked) ], [ SliderProperty.Travel, checked ? 0 : 1.5 ],
                [ FocusProperty.OffsetX, -1.25 ], [ FocusProperty.OffsetY, 0.5 ], [ FocusProperty.Width, 2 ],
                [ FocusProperty.Height, 0.5 ], [ FocusProperty.Reach, 64 ], [ FocusProperty.Depth, 0.004 ],
                [ FocusProperty.Local, checked ] ] as const;
            for (const [ key, value ] of writes)
            {
                skin.setProperty(key, value);
            }

            await Wait(2);
            Check(writes.every(([ key, value ]) => typeof value === "boolean"
                ? skin.getProperty(key) === value
                : Math.abs(Number(skin.getProperty(key)) - value) < 0.00001), "skin actor state failed to synchronize");
            Check(toggle.getProperty(EntityProperty.Checked) === checked &&
                buttonActor.getProperty(EntityProperty.Pressed) === checked &&
                buttonActor.getProperty(EntityProperty.Hovered) === !checked &&
                buttonActor.getProperty(EntityProperty.Disabled) === !checked &&
                buttonActor.getProperty(FocusProperty.Local) === checked &&
                Math.abs(Number(buttonActor.getProperty(FocusProperty.Depth)) - 0.002) < 0.00001 &&
                buttonActor.getProperty(FocusProperty.Reach) === 3 &&
                buttonActor.getProperty(EntityProperty.Width) === 0.75 &&
                toggle.getProperty(EntityProperty.Height) === 0.5, "visual state failed to synchronize on BDS");
            Check(pointer.Probe(player)?.Hit.Control?.Id === button.Id && router.Proxy(player.id)?.id === proxyId,
                "visual actor changed analytic targeting or proxy identity");
            const hits = player.getEntitiesFromViewDirection({ maxDistance: 3 });
            Check(hits.some((hit) => hit.entity.id === proxyId) &&
                !hits.some((hit) => [ buttonActor.id, toggle.id, skin.id ].includes(hit.entity.id)),
            "visual actor intercepted native proxy targeting");
            Check(Math.hypot(buttonActor.location.x - position.x, buttonActor.location.y - position.y,
                buttonActor.location.z - position.z) < 0.001, "visual actor drifted");
        }
    }
    finally
    {
        buttonActor.remove();
        toggle.remove();
        skin.remove();
    }

    Check(!buttonActor.isValid && !toggle.isValid && !skin.isValid, "visual actor cleanup left native actors");
}

/**
 * Starts production routing over native events, with the native TextPrimitive surface.
 *
 * @category Testing
 * @since 1.0.2
 */
function Start(roots: Array<Renderer.Root>, failures: Array<unknown>, suppressCrosshair?: () => boolean)
{
    const runtime = Renderer.Start({ World: world,
        System: system,
        Native: { TextPrimitive },
        OnError: (failure) => failures.push(failure),
        Surface: Text.CreateSurface({ Dimension: (id) => world.getDimension(id),
            CreateText: (location, content) => new TextPrimitive(location as unknown as DimensionLocation, content) as unknown as Text.Primitive,
            AddText: (text, dimension) => world.primitiveShapesManager.addText(text as TextPrimitive, dimension as Dimension) }) });
    const pointer = Pointer.Start({ World: world as unknown as Pointer.Players,
        System: system,
        Sources: () => roots,
        CreateVariables: () => new MolangVariableMap(),
        OnError: (failure) => failures.push(failure) });
    const router = Interaction.Start({ World: world as unknown as Interaction.World,
        System: system,
        Pointer: pointer,
        Items: [ Bow ],
        ...(suppressCrosshair ? { SuppressCrosshair: suppressCrosshair } : {}),
        OnError: (failure) => failures.push(failure) });
    return { runtime,
        pointer,
        router };
}

/**
 * Tests scroll targeting and frame lifecycle through a committed native presentation root.
 *
 * @category Testing
 * @since 1.0.2
 */
async function QualifyLayout(dimension: Dimension, player: SimulatedPlayer, roots: Array<Renderer.Root>,
    { runtime, pointer, router }: ReturnType<typeof Start>): Promise<void>
{
    player.teleport(Position);
    Check(player.setItem(new ItemStack(Stick, 4), 0, true), "could not equip layout test item");
    const shapeCount = () => world.primitiveShapesManager.getShapes().length;
    const errors: Array<Renderer.Failure> = [];
    const root = Renderer.CreateRoot(runtime, { Player: player,
        OnError: (failure) => errors.push(failure) });
    roots.push(root);
    const view: C.ViewProps = { Dimension: dimension.id,
        Width: 52,
        Height: 64,
        PixelsPerBlock: 24,
        Pointer: { Visible: false },
        Transform: { position: { x: 1.3,
            y: -57,
            z: 2.5 },
        rotation: { x: 0,
            y: 1,
            z: 0,
            w: 0 } } };
    const find = (type: string) => root.Layout?.Items.find((item) => item.Type === type);
    const calls: Array<string> = [];
    let scroll = 0;
    const scrolled = (offset: C.LocalPoint) =>
    {
        scroll = offset.Y;
        root.Render(viewport(scroll));
    };

    const viewport = (offset: number) => h(C.View, view,
        h(C.ScrollView, { Width: 40,
            Height: 24,
            ScrollY: offset,
            scrollbarVisibility: "always",
            OnScroll: scrolled },
        h(C.Column, { Height: 48 }, h(C.Panel, { Height: 28 }),
            h(C.Button, { Height: 20,
                OnActivate: () => calls.push("clipped") }, h(C.Text, {}, "Clipped")))));
    root.Render(viewport(0));
    await Until("scroll layout", () => find(Kind.ScrollView)?.Track !== undefined);
    const viewportItem = find(Kind.ScrollView);
    const clipped = find(Kind.Button);
    Check(viewportItem?.Track && viewportItem.ScrollRange && clipped, "scroll layout omitted track or child");
    Aim(player, root, clipped.Bounds);
    await Wait(3);
    Check(!router.Activate(player) && !calls.length && !shapeCount(), "clipped button remained visible or interactive");
    const track = viewportItem.Track;
    Aim(player, root, track);
    await Until("pointer on scroll track", () => pointer.Get(player.id)?.Hit.Part === "track");
    Check(router.Activate(player) && scroll > 0 && scroll <= viewportItem.ScrollRange.Y,
        "track activation did not produce an in-range pixel offset");
    root.Render(viewport(1000));
    await Until("clamped scroll offset", () => find(Kind.ScrollView)?.Scroll?.Y === viewportItem.ScrollRange?.Y);
    Check(find(Kind.Button)?.Id === clipped.Id, "scroll changed the identity of the clipped button");

    let selected = false;
    const frame = (width: number, title: string, documentationDisabled: boolean = true) =>
        h(C.View, view, h(C.ThemeProvider, { theme: "dark" },
            h(C.TitledPanel, { Width: width,
                Height: 60,
                Variant: "loading",
                Title: h(C.Text, {}, title) },
            h(C.Tabs, {}, h(C.TabButton, { appearance: "recipe",
                Width: 10,
                Height: 10,
                Selected: selected,
                OnActivate: () =>
                {
                    selected = !selected;
                    calls.push("recipe");
                    root.Render(frame(width, title));
                } }),
            h(C.TabButton, { appearance: "subtle",
                Width: 10,
                Height: 10,
                Disabled: documentationDisabled,
                OnActivate: () => calls.push("documentation") }),
            h(C.TabButton, { appearance: "subtle",
                Width: 10,
                Height: 10,
                OnActivate: () => calls.push("close") })), h(C.Text, {}, "Body"))));
    root.Render(frame(52, "Title"));
    await Until("frame layout", () => find(Kind.TitledPanel) !== undefined || errors.length > 0);
    Check(find(Kind.TitledPanel), `frame did not commit: ${errors.map((failure) => String(failure.Cause)).join(" | ")}`);
    Check(root.Audience.length === 1 && root.Audience[0] === player.id, "frame escaped its private root");
    const bounds = { ...find(Kind.TitledPanel)!.Bounds,
        X: 0,
        Y: 0 };
    for (const variant of [ "crafting", "furnace", "loading" ] as const)
    {
        const report = Emit({ Content: { Kind: "viewport",
            Clip: bounds,
            Children: FrameSprites(variant, bounds) },
        CreateVariables: () => new MolangVariableMap(),
        Dimension: dimension.id,
        Pose: { Orientation: "FaceViewer",
            Scale: 1 / view.PixelsPerBlock!,
            Position: view.Transform!.position },
        Viewers: [ player ] });
        Check(report.Spawned === 9 && report.Viewers[0] === player.id && !report.Errors.length,
            `could not emit the ${variant} frame privately: ${report.Errors.join(" | ")}`);
    }

    await Wait(3);
    const shapeText = world.primitiveShapesManager.getShapes().flatMap((shape) =>
        shape instanceof TextPrimitive ? [ shape.text ] : []);
    Check(shapeText.length === 2, `frame title and content differed: ${JSON.stringify(shapeText)}`);
    const frameId = find(Kind.TitledPanel)?.Id;
    const tabs = root.Layout?.Items.filter((item) => item.Type === Kind.TabButton);
    Check(tabs?.length === 3, "three frame tabs were not laid out");
    const guest = spawnSimulatedPlayer({ dimension,
        ...Position }, "WidgetFrameGuest", GameMode.Creative);
    try
    {
        Aim(guest, root, tabs[0].Bounds);
        await Wait(3);
        Check(!pointer.Get(guest.id) && !router.Activate(guest),
            "private titled panel admitted another player");
    }
    finally
    {
        guest.disconnect();
    }

    for (const [ tab, allowed ] of [ [ tabs[0], true ], [ tabs[1], false ], [ tabs[2], true ] ] as const)
    {
        Aim(player, root, tab.Bounds);
        await Until("pointer on frame tab", () => pointer.Get(player.id)?.Hit.Control?.Id === tab.Id);
        Check(router.Activate(player) === allowed, "tab activation disagreed with its disabled state");
    }

    Check(selected && calls.join(",") === "recipe,close", "tab callbacks did not match frame ownership");
    root.Render(frame(46, "New", false));
    await Until("frame resize and title replacement", () => find(Kind.TitledPanel)?.Bounds.Width === 46 &&
        root.Layout?.Items.some((item) => item.Text?.Value === "New") === true);
    Check(find(Kind.TitledPanel)?.Id === frameId, "resizing remounted the frame");
    const documentation = root.Layout?.Items.find((item) => item.Id === tabs[1].Id);
    Check(documentation, "resizing lost the documentation tab");
    Aim(player, root, documentation.Bounds);
    await Until("enabled documentation tab", () => pointer.Get(player.id)?.Hit.Control?.Id === documentation.Id &&
        pointer.Get(player.id)?.Eligible === true);
    Check(router.Activate(player) && calls.at(-1) === "documentation", "enabled documentation callback did not run");
    const invalid = h(C.View, view, h(C.FramedPanel, {},
        h(C.ThemeProvider, {}, h(C.TitledPanel, { Title: h(C.Text, {}, "Nested") }))));
    root.Render(invalid);
    await Until("invalid update cleanup", () => errors.some((failure) => String(failure.Cause).includes("top-level")) &&
        !root.Layout?.Items.length && !shapeCount() && !pointer.Get(player.id));
    await root.Unmount();
    const initial = Renderer.CreateRoot(runtime, { Player: player,
        OnError: (failure) => errors.push(failure) });
    roots.push(initial);
    const priorErrors = errors.length;
    initial.Render(invalid);
    await Until("invalid initial render", () => errors.length > priorErrors);
    Check(!initial.Layout?.Items.length && !shapeCount() && !pointer.Get(player.id),
        "invalid initial render produced native presentation or hits");
    await initial.Unmount();
}

/**
 * Drives actual entity and held-item input across private and shared spatial roots.
 *
 * @category Testing
 * @since 1.0.2
 */
async function Observe(dimension: Dimension, player: SimulatedPlayer): Promise<unknown>
{
    const other = spawnSimulatedPlayer({ dimension,
        ...OtherPosition }, "WidgetGuest", GameMode.Creative);
    const roots: Array<Renderer.Root> = [];
    const failures: Array<unknown> = [];
    let suppressCrosshair = true;
    const { runtime, pointer, router } = Start(roots, failures, () => suppressCrosshair);
    const events: Array<Interaction.Event> = [];
    const native: Array<string> = [];
    const samples: Array<readonly [string, number]> = [];
    const proxyEvents: Array<{ Viewer: string;
        Cancelled: boolean }> = [];
    const activate: Array<string> = [];
    const release = router.Subscribe((event) =>
    {
        events.push(event);
        samples.push([ event.Kind, system.currentTick ]);
    });
    const used = world.beforeEvents.playerInteractWithEntity.subscribe((event) =>
    {
        if (event.target.typeId === Interaction.ProxyType)
        {
            proxyEvents.push({ Viewer: event.player.name,
                Cancelled: event.cancel });
        }
    });
    const started = world.afterEvents.itemStartUse.subscribe((event) =>
    {
        if (event.source.id === player.id)
        {
            native.push("start");
            samples.push([ "native-start", system.currentTick ]);
        }
    });
    const stopped = world.afterEvents.itemStopUse.subscribe((event) =>
    {
        if (event.source.id === player.id)
        {
            native.push("stop");
            samples.push([ "native-stop", system.currentTick ]);
        }
    });
    const released = world.afterEvents.itemReleaseUse.subscribe((event) =>
    {
        if (event.source.id === player.id)
        {
            native.push("release");
            samples.push([ "native-release", system.currentTick ]);
        }
    });
    const proxies = () => dimension.getEntities({ type: Interaction.ProxyType });
    const scene = (appearance: C.ButtonProps["appearance"]) => h(C.View, { Dimension: dimension.id,
        Width: 40,
        Height: 22,
        PixelsPerBlock: 20,
        Pointer: { Visible: false },
        Transform: { position: { x: 1.5,
            y: -57.8,
            z: 2.5 },
        rotation: { x: 0,
            y: 1,
            z: 0,
            w: 0 } } },
    h(C.Button, { Width: 40,
        Height: 22,
        appearance,
        OnActivate: (event) => activate.push(event.ViewerId) }, h(C.Text, {}, "Fixture")));
    try
    {
        await QualifyLayout(dimension, player, roots, { runtime,
            pointer,
            router });
        const privateRoot = Renderer.CreateRoot(runtime, { Player: player });
        roots.push(privateRoot);
        privateRoot.Render(scene("pause"));
        await Until("private root lease", () => privateRoot.Audience.length === 1);
        const button = privateRoot.Layout?.Items.find((item) => item.Type === Kind.Button);
        Check(button, "private button was not laid out");
        Aim(player, privateRoot, button.Bounds);
        Aim(other, privateRoot, button.Bounds);
        await Until("owner proxy", () => proxies().length === 1 && pointer.Get(player.id)?.Eligible === true);
        Check(privateRoot.Audience[0] === player.id && pointer.Get(other.id) === undefined,
            "private pointer or presentation lease leaked to the guest");
        const shapes = world.primitiveShapesManager.getShapes().filter((shape) => shape instanceof TextPrimitive);
        Check(shapes.length === 1 && shapes[0].visibleTo.length === 1 && shapes[0].visibleTo[0].id === player.id,
            "private text was not registered with only its owner");

        const proxy = proxies()[0];
        Check(proxy.getEffect("invisibility"), "following proxy did not receive invisibility");
        Check(other.setItem(new ItemStack(Stick, 4), 0, true), "could not equip guest stick");
        const guestUse = other.interactWithEntity(proxy);
        await Wait(3);
        other.stopInteracting();
        Check(activate.length === 0, "guest activated a private button through another player's proxy");
        Check(player.setItem(new ItemStack(Stick, 4), 0, true), "could not equip owner stick");
        await Until("owner proxy after guest Use", () => proxies().length === 1);
        const seenProxy = player.getEntitiesFromViewDirection({ maxDistance: 3 }).some((hit) =>
            hit.entity.id === proxies()[0].id);
        Check(seenProxy, "native entity ray did not hit the proxy");
        await Until("native crosshair hidden for the eligible viewer", () =>
            player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        suppressCrosshair = false;
        await Until("native crosshair restored when the replacement cursor is disabled", () =>
            !player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        Check(router.IsActionable(player.id), "disabling the replacement cursor changed Use eligibility");
        suppressCrosshair = true;
        await Until("native crosshair hidden when the replacement cursor is enabled", () =>
            player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        Check(!other.onScreenDisplay.isForcedHidden(HudElement.Crosshair), "private widget hid the guest's crosshair");
        const head = player.getHeadLocation();
        player.lookAtLocation({ ...head,
            y: head.y + 5 });
        await Until("native crosshair restored after looking away", () =>
            !player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        Aim(player, privateRoot, button.Bounds);
        await Until("native crosshair hidden after aiming again", () =>
            player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        await QualifyVisualActors(dimension, player, privateRoot, button, pointer, router);
        const aimedUse = player.interact();
        await Wait(5);
        player.stopInteracting();
        const ownerUse = () => proxyEvents.some((event) => event.Viewer === player.name && event.Cancelled);
        const directedUse = ownerUse() ? undefined : player.interactWithEntity(proxies()[0]);
        await Wait(4);
        player.stopInteracting();
        let emptyHandUse: boolean | undefined;
        if (!ownerUse())
        {
            player.selectedSlotIndex = 1;
            await Wait(1);
            emptyHandUse = player.interact();
            await Wait(4);
            player.stopInteracting();
            player.selectedSlotIndex = 0;
        }

        console.warn(`CANVAS_NATIVE_STEP SpatialProxy ${JSON.stringify({ Native: proxyEvents,
            Activation: activate.length,
            guestUse,
            aimedUse,
            directedUse,
            emptyHandUse })}`);
        const nativeProxyUse = ownerUse();
        Check(nativeProxyUse || proxyEvents.length === 0, "a native proxy interaction was dispatched without cancellation");
        if (!nativeProxyUse)
        {
            Check(!router.Activate(other) && router.Activate(player), "the direct Use route did not enforce private admission");
        }

        Check(Number(activate.length) === 1 && activate[0] === player.id,
            "private button did not activate exactly once for its owner");
        Check(player.getComponent("minecraft:inventory")?.container.getItem(0)?.amount === 4 &&
            other.getComponent("minecraft:inventory")?.container.getItem(0)?.amount === 4,
        "proxy Use consumed an item");

        await privateRoot.Unmount();
        await Until("private root cleanup", () => proxies().length === 0 && !world.primitiveShapesManager.getShapes().length);
        await Until("native crosshair restored after unmount", () =>
            !player.onScreenDisplay.isForcedHidden(HudElement.Crosshair));
        let requireSameDimension = false;
        const shared = Renderer.CreateRoot(runtime, { Shared: true,
            Audience: () => [ player, other ].filter((viewer) => viewer.isValid &&
                (!requireSameDimension || viewer.dimension.id === dimension.id)) });
        roots.push(shared);
        shared.Render(scene("pause"));
        await Until("shared leases", () => shared.Audience.length === 2);
        const sharedButton = shared.Layout?.Items.find((item) => item.Type === Kind.Button);
        Check(sharedButton, "shared button was not laid out");
        shared.Render(scene("raised"));
        await Until("reactive button appearance", () => shared.Layout?.Items.some((item) =>
            item.Id === sharedButton.Id && item.Props.appearance === "raised") === true);
        Aim(player, shared, sharedButton.Bounds);
        Aim(other, shared, sharedButton.Bounds);
        await Until("two shared pointers", () => pointer.Get(player.id)?.Eligible === true &&
            pointer.Get(other.id)?.Eligible === true && proxies().length === 2);
        const sharedShapes = world.primitiveShapesManager.getShapes().filter((shape) => shape instanceof TextPrimitive);
        Check(sharedShapes.length === 2 && sharedShapes.every((shape) => shape.visibleTo.length === 1) &&
            new Set(sharedShapes.map((shape) => shape.visibleTo[0].id)).size === 2, "shared text audience differed from the two participants");
        Check(player.setItem(new ItemStack(Bow), 0, true), "could not equip bow");
        await Until("gesture item suppresses proxy", () => proxies().length === 1);
        Check(player.setItem(new ItemStack("minecraft:arrow", 8), 1, false), "could not equip arrows");
        const startTick = system.currentTick;
        const bowSample = samples.length;
        const useAccepted = player.useItemInSlot(0);
        await Wait(8);
        const held = router.Gesture(player.id)?.Item === Bow;
        const stopTick = system.currentTick;
        const stopItem = player.stopUsingItem()?.typeId;
        await Wait(6);
        const bowTimeline = samples.slice(bowSample).map(([ label, tick ]) =>
            [ label, tick - startTick ]);
        console.warn(`CANVAS_NATIVE_STEP SpatialGesture ${JSON.stringify({ Native: native,
            Routed: events.map((event) => event.Kind),
            Timeline: bowTimeline,
            HoldObserved: held,
            StopRequestOffset: stopTick - startTick,
            useAccepted,
            stopItem })}`);
        Check(held && native.includes("start") && native.includes("release") &&
            events.some((event) => event.Kind === "useStart") && events.some((event) => event.Kind === "useRelease"),
        "native held-item start or release did not route through the widget");
        Check(activate.at(-1) === player.id && Number(activate.length) === 2 &&
            player.getComponent("minecraft:inventory")?.container.getItem(0)?.typeId === Bow,
        "raised-style gesture did not activate exactly once or consumed its item");

        other.disconnect();
        await Until("guest disconnect cleanup", () => shared.Audience.length === 1 && proxies().length === 0 &&
            world.primitiveShapesManager.getShapes().length === 1);
        Check(player.useItemInSlot(0), "could not start gesture before dimension change");
        await Until("dimension gesture start", () => router.Gesture(player.id) !== undefined);
        const nether = world.getDimension("nether");
        nether.runCommand(`tickingarea add circle 0 100 0 1 ${TickingArea.Nether}`);
        player.teleport({ x: 0.5,
            y: 100,
            z: 0.5 }, { dimension: nether });
        await Until("dimension transition", () => player.dimension.id === nether.id && !router.Gesture(player.id));
        const dimensionReason = events.filter((event) => event.Kind === "cancel").at(-1)?.Reason;
        Check(dimensionReason === "dimension", `dimension transition ended the gesture with ${dimensionReason}`);
        requireSameDimension = true;
        await Until("dimension-filtered presentation cleanup", () => !world.primitiveShapesManager.getShapes().length &&
            pointer.Get(player.id) === undefined);
        player.stopUsingItem();
        player.teleport(Position, { dimension });
        nether.runCommand(`tickingarea remove ${TickingArea.Nether}`);
        const movement = player.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement);
        player.moveToLocation({ ...Position,
            x: -1.5 }, { speed: 1 });
        await Until("player movement", () => player.location.x < -0.5);
        player.stopMoving();
        Check(movement && player.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement),
            "routing disabled native movement");
        await shared.Unmount();
        Check(world.primitiveShapesManager.getShapes().length === 0, "unmount leaked text");
        const attack = await ObserveAttack(dimension, player);
        Check(failures.length === 0, `spatial runtime failures: ${failures.map((failure) =>
            String((failure as Renderer.Failure)?.Cause ?? failure)).join(" | ")}`);
        return { Native: native,
            BowTimeline: bowTimeline,
            HoldObserved: held,
            StopRequestOffset: stopTick - startTick,
            Attack: attack,
            NativeProxyUse: nativeProxyUse,
            ProxyRayHit: seenProxy,
            ProxyEvents: proxyEvents,
            ProxyUseCalls: { Directed: directedUse,
                Aimed: aimedUse,
                EmptyHand: emptyHandUse,
                Guest: guestUse },
            Routed: events.map((event) => event.Kind),
            Activations: activate.length,
            PrivateTextAudiences: shapes.length,
            SharedTextAudiences: sharedShapes.length,
            DisconnectCleanup: true,
            DimensionCancellation: true,
            ScrollTrackAndClip: true,
            FrameTabsAndResize: true,
            VisualActorStateAndNativeRay: true,
            FailedRenderCleanup: true,
            MovementEnabled: movement };
    }
    finally
    {
        world.beforeEvents.playerInteractWithEntity.unsubscribe(used);
        world.afterEvents.itemStartUse.unsubscribe(started);
        world.afterEvents.itemStopUse.unsubscribe(stopped);
        world.afterEvents.itemReleaseUse.unsubscribe(released);
        release();
        router.Dispose();
        pointer.Dispose();
        await runtime.Dispose();
        if (other.isValid)
        {
            other.disconnect();
        }
    }
}

/**
 * Exercises real holder and equipment operations, with native per-player property overrides.
 * Simulated players establish server state. Client pixels and visual privacy require real clients.
 *
 * @category Testing
 * @since 1.0.18
 */
async function QualifyInventory(dimension: Dimension, player: SimulatedPlayer): Promise<unknown>
{
    const other = spawnSimulatedPlayer({ dimension,
        ...OtherPosition }, "InventoryGuest", GameMode.Creative);
    const holders = () => dimension.getEntities({ type: InventoryAsset.Holder });
    const failures: Array<Renderer.Failure> = [];
    let failSpawn = false;
    const surface = Inventory.CreateSurface({ BlockType: BlockTypes.get,
        CreateItem: (id) => id === "test:missing_inventory_item" ? { maxAmount: 1,
            typeId: id } : new ItemStack(id),
        CreateVariables: () => new MolangVariableMap(),
        Dimension: (id) => failSpawn ? {
            spawnEntity: (_type, point) => world.getDimension(id).spawnEntity("test:unknown_holder", point)
        } : world.getDimension(id) });
    const runtime = Renderer.Start({ Native: { TextPrimitive },
        OnError: (error) => failures.push(error),
        Surface: surface,
        System: system,
        World: world });
    const root = Renderer.CreateRoot(runtime, { Player: player });
    const tree = (item: string, quantity: number, turned = false) =>
        h(C.View, { Dimension: dimension.id,
            PixelsPerBlock: 64,
            Transform: { position: { ...Position,
                y: -58,
                z: 2.5 },
            rotation: { x: 0,
                y: turned ? Math.SQRT1_2 : 0,
                z: 0,
                w: turned ? Math.SQRT1_2 : 1 } } },
        h(C.Slot, null, h(C.ItemStack, { Item: item,
            Quantity: quantity })));
    const equipped = (actor: Entity, item: string) => actor.runCommand(
        `testfor @s[hasitem={item=${item},location=slot.weapon.mainhand,quantity=1}]`).successCount === 1;
    try
    {
        root.Render(tree(Stick, 1));
        await Until("private inventory holder", () => holders().length === 1);
        await Wait(2);
        const initial = holders()[0];
        Check(initial.getProperty(HolderProperty.Visible) === false && equipped(initial, Stick),
            "private holder changed the global visibility default or equipped the wrong item");
        root.Render(tree(Stick, 32));
        await Until("inventory quantity", () => root.Layout?.Items.some((item) => item.Text?.Value === "32") === true);
        Check(holders()[0]?.id === initial.id && equipped(initial, Stick),
            "quantity change replaced or multiplied the equipped item");
        root.Render(tree("minecraft:stone", 16, true));
        await Until("inventory replacement", () => holders().length === 1 && holders()[0].id !== initial.id);
        await Wait(2);
        Check(!initial.isValid && equipped(holders()[0], "minecraft:stone") &&
            holders()[0].getProperty(HolderProperty.Block) === true &&
            Math.abs(Number(holders()[0].getProperty(HolderProperty.Yaw)) + 90) < 0.001,
        "replacement did not change the item and pose together");
        const stone = holders()[0];
        root.Render(tree(FixtureItem, 8));
        await Until("custom inventory replacement", () => holders().length === 1 && holders()[0].id !== stone.id);
        Check(equipped(holders()[0], FixtureItem), "could not equip a custom item");
        await root.Unmount();
        Check(!holders().length, "private unmount left a holder");

        const shared = Renderer.CreateRoot(runtime, { Shared: true,
            Audience: () => [ player, other ] });
        shared.Render(tree(Stick, 1));
        await Until("shared inventory holder leases", () => holders().length === 2);
        const nether = world.getDimension("nether");
        nether.runCommand(`tickingarea add circle 0 100 0 1 ${TickingArea.Nether}`);
        try
        {
            player.teleport({ x: 0.5,
                y: 100,
                z: 0.5 }, { dimension: nether });
            await Until("inventory dimension cleanup", () => holders().length === 1);
            other.disconnect();
            await Until("inventory disconnect cleanup", () => holders().length === 0);
            player.teleport(Position, { dimension });
            await Until("inventory re-entry", () => holders().length === 1);
        }
        finally
        {
            nether.runCommand(`tickingarea remove ${TickingArea.Nether}`);
        }

        await shared.Unmount();
        Check(failures.length === 0 && !holders().length, "shared inventory failed or leaked");
        const overstack = Renderer.CreateRoot(runtime, { Player: player });
        overstack.Render(tree(FixtureItem, 9));
        await Until("custom native stack maximum", () => overstack.Disposed && !holders().length);
        Check(Number(failures.length) === 1 && /native maximum 8/.test(String(failures[0].Cause)),
            "quantity beyond the native maximum was admitted");

        const invalid = Renderer.CreateRoot(runtime, { Player: player });
        invalid.Render(tree("test:missing_inventory_item", 1));
        await Until("failed equipment rollback", () => invalid.Disposed && !holders().length);
        Check(Number(failures.length) === 2 && failures[1].Phase === "surface",
            "failed holder initialization escaped its surface");
        const badSpawn = Renderer.CreateRoot(runtime, { Player: player });
        badSpawn.Render(tree(Stick, 1));
        await Until("holder before failed replacement", () => holders().length === 1);
        failSpawn = true;
        badSpawn.Render(tree("minecraft:stone", 1));
        await Until("failed native spawn rollback", () => badSpawn.Disposed && !holders().length);
        Check(Number(failures.length) === 3 && failures[2].Phase === "surface",
            "failed holder spawn escaped its surface");
        return { CustomItemAndMaximum: true,
            Dimensions: true,
            Disconnect: true,
            EquipmentFailure: true,
            GlobalVisibilityDefault: false,
            PrivateLeases: 1,
            SharedLeases: 2,
            SingleEquipmentUnit: true,
            SpawnFailure: true };
    }
    finally
    {
        await runtime.Dispose();
        if (other.isValid)
        {
            other.disconnect();
        }
    }
}

/**
 * Exercises native curve actors and routes scripted Use captures through the private widget.
 *
 * @category Testing
 * @since 1.0.25
 */
async function QualifyCurves(dimension: Dimension, player: SimulatedPlayer): Promise<unknown>
{
    type Use = (event: PlayerInteractWithEntityBeforeEvent) => void;
    let use: Use | undefined;
    const input = {
        subscribe: (listener: Use): void => { use = listener; },
        unsubscribe: (): void => { use = undefined; }
    };
    const nativeWorld = { beforeEvents: { playerInteractWithEntity: input },
        getAllPlayers: () => world.getAllPlayers() };
    const errors: Array<Renderer.Failure> = [];
    const runtime = Renderer.Start({
        Native: {
            MolangVariableMap,
            TextPrimitive
        },
        OnError: (error) => errors.push(error),
        Surface: { Create: () => ({
            Commit: () => {},
            Dispose: () => {},
            Update: () => {}
        }) },
        System: system,
        World: nativeWorld
    });
    const root = Renderer.CreateRoot(runtime, { Player: player });
    const received: Array<C.LocalPoint> = [];
    player.teleport(Position);
    const eye = player.getHeadLocation();
    const point = (X: number, Y: number): C.LocalPoint => ({ X,
        Y });
    try
    {
        root.Render(h(C.View, { Dimension: dimension,
            PixelsPerBlock: 32,
            Transform: {
                position: {
                    x: eye.x - 0.75,
                    y: eye.y + 0.5,
                    z: eye.z + 2
                },
                rotation: {
                    x: 0,
                    y: 0,
                    z: 0,
                    w: 1
                }
            },
            Width: 48 },
        h(C.Edge, {
            Height: 40,
            OnEndpointChange: (value) => received.push(value),
            Points: [ point(2, 35), point(11, 1), point(27, 40), point(43, 9) ],
            Thickness: 2,
            Width: 48
        }),
        h(C.Path, { Points: [ point(2, 2), point(32, 2) ] })));
        const rigs = (): Array<Entity> => dimension.getEntities({ type: CurveEntity.Rig });
        await Until("native curve rigs and synchronized properties", () => rigs().length === 2 &&
            rigs().some((rig) => Number(rig.getProperty(CurveProperty.Arrow)) > 0.1) &&
            rigs().some((rig) => rig.getProperty(CurveProperty.Arrow) === 0));
        const edge = rigs().find((rig) => Number(rig.getProperty(CurveProperty.Arrow)) > 0);
        Check(edge && Number(edge.getProperty(CurveProperty.Tier)) > 0 &&
            edge.getProperty(CurveProperty.Visible) === false,
        `edge's rig tier or private default is invalid: ${edge?.getProperty(CurveProperty.Tier)}, ${edge?.getProperty(CurveProperty.Visible)}`);
        Check(rigs().some((rig) => rig.getProperty(CurveProperty.Arrow) === 0 &&
            rig.getProperty(CurveProperty.Tier) === 0), "linear Path did not select the one-bone arrowless rig");
        const layout = root.Layout!;
        const item = layout.Items.find((value) => value.Type === Kind.Edge)!;
        const aim = (x: number, y: number): void => player.lookAtLocation(Layout.Project(layout.Views[0],
            point(item.Bounds.X + x, item.Bounds.Y + y), item.Depth));
        const proxy = (): Entity | undefined => dimension.getEntities({ type: CurveEntity.Target })[0];
        aim(43, 9);
        await Until("arrow native target", () => !!proxy());
        Check(player.getEntitiesFromViewDirection({ maxDistance: 3 }).some((hit) => hit.entity.id === proxy()?.id),
            "edge's native target does not intersect the player's ray");
        const press = (): void =>
        {
            const event = { cancel: false,
                player,
                target: proxy()! } as PlayerInteractWithEntityBeforeEvent;
            use!(event);
            Check(event.cancel, "curve Use was not captured");
        };

        press();
        await Until("edge preview armed", () => edge.getProperty(CurveProperty.Drag) === true);
        aim(31, 20);
        await Wait(4);
        const view = layout.Views[0];
        const curvePlane = { ...view,
            Transform: { ...view.Transform,
                position: Layout.Project(view, item.Bounds, item.Depth) } };
        const hit = Pointer.Intersect(curvePlane, { Direction: player.getViewDirection(),
            Origin: player.getHeadLocation() }, true);
        // SimulatedPlayer.lookAtLocation and getHeadLocation use slightly different eye heights.
        Check(hit && hit.Point.X > 25 && hit.Point.X < 37 && hit.Point.Y > 14 && hit.Point.Y < 26,
            `simulated player did not aim inside the requested drag area: ${JSON.stringify(hit?.Point)}`);
        press();
        await Until("edge endpoint confirmed", () => received.length === 1 &&
            edge.getProperty(CurveProperty.Drag) === false);
        Check(Math.hypot(received[0].X - hit.Point.X, received[0].Y - hit.Point.Y) < 0.001,
            `curve input did not commit the captured ray hit: ${JSON.stringify(received[0])}`);
        Check(errors.length === 0, String(errors[0]?.Cause));
        return { PrivateRig: true,
            LinearPath: true,
            NativeTarget: true,
            ScriptedUseDispatch: true };
    }
    finally
    {
        await runtime.Dispose();
        Check(!use && dimension.getEntities({ type: CurveEntity.Rig }).length === 0 &&
            dimension.getEntities({ type: CurveEntity.Target }).length === 0, "curve lease left native resources");
    }
}

/**
 * Runs the first process or validates a stale proxy after reopening the saved world.
 *
 * @category Testing
 * @since 1.0.2
 */
async function Run(): Promise<void>
{
    const dimension = world.getDimension("overworld");
    const saved = world.getDynamicProperty(DynamicProperty.SpatialProxy);
    if (saved === undefined)
    {
        dimension.runCommand(`tickingarea add circle 0 -60 0 2 ${TickingArea.Arena}`);
        dimension.runCommand("gamerule domobspawning false");
    }

    const player = spawnSimulatedPlayer({ dimension,
        ...Position }, "WidgetOwner", GameMode.Creative);
    await Wait(25);
    if (saved === undefined)
    {
        const input = await Observe(dimension, player);
        const stationary = await QualifyStationaryTargets(dimension, player);
        const inventory = await QualifyInventory(dimension, player);
        const curves = await QualifyCurves(dimension, player);
        const stale = dimension.spawnEntity(Interaction.ProxyType, Position);
        const holder = dimension.spawnEntity(InventoryAsset.Holder, Position);
        holder.runCommand(`replaceitem entity @s slot.weapon.mainhand 0 ${Stick} 1`);
        const visual = dimension.spawnEntity(WidgetVisualEntity.Toggle, { ...Position,
            z: Position.z + 1 });
        visual.setProperty(EntityProperty.Checked, true);
        visual.setProperty(EntityProperty.Width, 0.75);
        visual.setProperty(EntityProperty.Height, 0.5);
        visual.setProperty(EntityProperty.Ready, true);
        world.setDynamicProperty(DynamicProperty.SpatialProxy, stale.id);
        await Wait(10);
        Check(stale.isValid && visual.isValid && holder.isValid, "restart sentinel vanished before save");
        console.warn(`${Marker.Evidence} ${JSON.stringify({ Input: input,
            Curves: curves,
            Inventory: inventory,
            StationaryTargets: stationary,
            SavedProxy: stale.id,
            SavedVisual: visual.id })}`);
        console.warn(Marker.Saved);
        return;
    }

    const byType = (): Array<Entity> => dimension.getEntities({ type: Interaction.ProxyType });
    const visuals = (): Array<Entity> => dimension.getEntities({ type: WidgetVisualEntity.Toggle });
    await Until("saved proxy reload", () => byType().some((entity) => entity.id === saved));
    await Until("saved visual reload", () => visuals().length === 1);
    Check(dimension.getEntities({ type: InventoryAsset.Holder }).length === 0,
        "a transient equipped item holder survived restart");
    const visual = visuals()[0];
    Check(visual.getProperty(EntityProperty.Ready) === true && visual.getProperty(EntityProperty.Checked) === true &&
        visual.getProperty(EntityProperty.Width) === 0.75 && visual.getProperty(EntityProperty.Height) === 0.5,
    "visual inputs did not survive native save and reload");
    visual.remove();
    const failures: Array<unknown> = [];
    const { runtime, pointer, router } = Start([], failures);
    try
    {
        await Until("router startup sweep", () => byType().length === 0);
        Check(world.primitiveShapesManager.getShapes().length === 0 && failures.length === 0,
            "restart left a spatial primitive or reported a runtime failure");
        world.setDynamicProperty(DynamicProperty.SpatialProxy, undefined);
        dimension.runCommand(`tickingarea remove ${TickingArea.Arena}`);
    }
    finally
    {
        router.Dispose();
        pointer.Dispose();
        await runtime.Dispose();
    }

    console.warn(`${Marker.Evidence} ${JSON.stringify({ ReloadedProxy: saved,
        ReloadedVisual: visual.id,
        StartupSweep: true })}`);
    console.warn(Marker.Pass);
}

system.run(() =>
{
    void Run().catch((error: unknown) =>
        console.warn(`${Marker.Fail} ${String(error)}\n${error instanceof Error ? error.stack ?? "" : ""}`));
});
