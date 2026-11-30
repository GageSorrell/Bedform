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
import * as Layout from "../../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as Renderer from "../../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Text from "../../../../Package/Bedform/Source/Spatial/Text.js";
import type { Dimension, DimensionLocation, Entity } from "@minecraft/server";
import { DynamicProperty, Marker, TickingArea } from "./Keys.mjs";
import { GameMode, InputPermissionCategory, ItemStack, MolangVariableMap, TextPrimitive, system, world } from "@minecraft/server";
import { Kind } from "../../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { SimulatedPlayer } from "@minecraft/server-gametest";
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
 * Starts production routing over native events, with the native TextPrimitive surface.
 *
 * @category Testing
 * @since 1.0.2
 */
function Start(roots: Array<Renderer.Root>, failures: Array<unknown>)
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
    await Wait(3);
    const shapeText = world.primitiveShapesManager.getShapes().flatMap((shape) =>
        shape instanceof TextPrimitive ? [ shape.text ] : []);
    Check(shapeText.length === 2, `frame title and content differed: ${JSON.stringify(shapeText)}`);
    const frameId = find(Kind.TitledPanel)?.Id;
    const tabs = root.Layout?.Items.filter((item) => item.Type === Kind.TabButton);
    Check(tabs?.length === 3, "three frame tabs were not laid out");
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
    const invalid = h(C.View, view, h(C.Row, {}, h(C.ThemeProvider, {}, h(C.FramedPanel, {}))));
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
    const { runtime, pointer, router } = Start(roots, failures);
    const events: Array<Interaction.Event> = [];
    const native: Array<string> = [];
    const proxyEvents: Array<{ Viewer: string;
        Cancelled: boolean }> = [];
    const activate: Array<string> = [];
    const release = router.Subscribe((event) => events.push(event));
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
        }
    });
    const stopped = world.afterEvents.itemStopUse.subscribe((event) =>
    {
        if (event.source.id === player.id)
        {
            native.push("stop");
        }
    });
    const released = world.afterEvents.itemReleaseUse.subscribe((event) =>
    {
        if (event.source.id === player.id)
        {
            native.push("release");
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
        let requireSameDimension = false;
        const shared = Renderer.CreateRoot(runtime, { Shared: true,
            Audience: () => [ player, other ].filter((viewer) => viewer.isValid &&
                (!requireSameDimension || viewer.dimension.id === dimension.id)) });
        roots.push(shared);
        shared.Render(scene("pause"));
        await Until("shared leases", () => shared.Audience.length === 2);
        const sharedButton = shared.Layout?.Items.find((item) => item.Type === Kind.Button);
        Check(sharedButton, "shared button was not laid out");
        shared.Render(scene("disconnect"));
        await Until("reactive button appearance", () => shared.Layout?.Items.some((item) =>
            item.Id === sharedButton.Id && item.Props.appearance === "disconnect") === true);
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
        const useAccepted = player.useItemInSlot(0);
        await Wait(8);
        const stopItem = player.stopUsingItem()?.typeId;
        await Wait(6);
        console.warn(`CANVAS_NATIVE_STEP SpatialGesture ${JSON.stringify({ Native: native,
            Routed: events.map((event) => event.Kind),
            useAccepted,
            stopItem })}`);
        Check(native.includes("start") && native.includes("release") &&
            events.some((event) => event.Kind === "useStart") && events.some((event) => event.Kind === "useRelease"),
        "native held-item start or release did not route through the widget");
        Check(activate.at(-1) === player.id && Number(activate.length) === 2 &&
            player.getComponent("minecraft:inventory")?.container.getItem(0)?.typeId === Bow,
        "disconnect-style gesture did not activate exactly once or consumed its item");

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
        await QualifyLayout(dimension, player, roots, { runtime,
            pointer,
            router });
        Check(failures.length === 0, `spatial runtime failures: ${failures.map((failure) =>
            String((failure as Renderer.Failure)?.Cause ?? failure)).join(" | ")}`);
        return { Native: native,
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
        const stale = dimension.spawnEntity(Interaction.ProxyType, Position);
        world.setDynamicProperty(DynamicProperty.SpatialProxy, stale.id);
        await Wait(10);
        Check(stale.isValid, "restart sentinel vanished before save");
        console.warn(`${Marker.Evidence} ${JSON.stringify({ Input: input,
            SavedProxy: stale.id })}`);
        console.warn(Marker.Saved);
        return;
    }

    const byType = (): Array<Entity> => dimension.getEntities({ type: Interaction.ProxyType });
    await Until("saved proxy reload", () => byType().some((entity) => entity.id === saved));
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
        StartupSweep: true })}`);
    console.warn(Marker.Pass);
}

system.run(() =>
{
    void Run().catch((error: unknown) =>
        console.warn(`${Marker.Fail} ${String(error)}\n${error instanceof Error ? error.stack ?? "" : ""}`));
});
