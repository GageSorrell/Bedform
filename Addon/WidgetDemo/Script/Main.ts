/**
 * Widget demonstration runtime: starts the spatial React runtime with a particle and TextPrimitive
 * backend, a shared scene and a private status panel per player, the pointer tracker with access
 * control, the native interaction router, and an imperative Canvas gallery.
 *
 * @module @sorrell/widget-demo/Script/Main
 *
 * @file      Main.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Access from "../../../Package/Bedform/Source/Spatial/Access.js";
import * as AnchoredTargets from "./AnchoredTargets.js";
import * as App from "./App.js";
import * as Backend from "./Backend.js";
import * as CameraFocus from "./CameraFocus.js";
import * as Cursor from "./Cursor.js";
import * as Focus from "../../../Package/Bedform/Source/Spatial/Focus.js";
import * as Gallery from "./Gallery.js";
import * as Interaction from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import * as Latency from "./Latency.js";
import type * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as PanelQuads from "./PanelQuads.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Text from "../../../Package/Bedform/Source/Spatial/Text.js";
import * as TextFlip from "./TextFlip.js";
import * as WidgetActors from "./WidgetActors.js";
import { CommandId, DynamicProperty, EntityProperty, Item, Marker, PanelEntity, ScriptEvent,
    TickingArea } from "./Keys.js";
import { CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus,
    ItemStack, MolangVariableMap, Player, TextPrimitive, system, world } from "@minecraft/server";
import type {
    CustomCommandOrigin,
    CustomCommandResult,
    Dimension,
    DimensionLocation,
    Entity,
    EntityHitBlockAfterEvent,
    EntityHitEntityAfterEvent,
    ItemReleaseUseAfterEvent,
    ItemStartUseAfterEvent,
    ItemStopUseAfterEvent,
    PlayerDimensionChangeAfterEvent,
    PlayerInteractWithBlockAfterEvent,
    PlayerInteractWithBlockBeforeEvent,
    PlayerInteractWithEntityAfterEvent,
    PlayerInteractWithEntityBeforeEvent,
    PlayerSpawnAfterEvent,
    ScriptEventCommandMessageAfterEvent,
    StartupEvent,
    Vector3
} from "@minecraft/server";
import { Floor, Pillar, Practice, RowZ, Strip } from "./Scene.js";
import type { Rgba } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { WidgetTarget } from "../../BedformCanvas/Public/WidgetTarget.js";

const SceneVersion = 2;
const Sources: Map<number, Renderer.Root> = new Map();
const Statuses: Map<string, Renderer.Root> = new Map();
const TargetViewers = new Set<string>();
const CursorTitles = new Map<string, readonly [ title: string, refreshAt: number ]>();
const TargetTypes: ReadonlyArray<string> = [ WidgetTarget.Cell.Type, WidgetTarget.Panel.Type ];
let Visuals: WidgetActors.Visuals | undefined;
let VisualMode: "particles" | "entities" = "entities";
// Occlusion only changes as viewers move or blocks change, so it is sampled every few ticks.
const OcclusionTicks = 4;
let TargetMode: AnchoredTargets.Mode | undefined;
let Anchors: AnchoredTargets.Anchors | undefined;

Latency.Configure((): number => system.currentTick);

system.beforeEvents.startup.subscribe(({ customCommandRegistry }: StartupEvent) =>
{
    customCommandRegistry.registerEnum(CommandId.WidgetAction, [ "cursor" ]);
    customCommandRegistry.registerCommand({ cheatsRequired: false,
        description: "Show or hide your widget cursor.",
        mandatoryParameters: [ { name: CommandId.WidgetAction,
            type: CustomCommandParamType.Enum }, { name: "enabled",
            type: CustomCommandParamType.Boolean } ],
        name: CommandId.Widget,
        permissionLevel: CommandPermissionLevel.Any },
    ({ sourceEntity }: CustomCommandOrigin, _action: string, enabled: boolean): CustomCommandResult =>
    {
        if (!(sourceEntity instanceof Player))
        {
            return { message: "Run this command as a player.",
                status: CustomCommandStatus.Failure };
        }

        system.run(() =>
        {
            if (sourceEntity.isValid)
            {
                sourceEntity.setDynamicProperty(DynamicProperty.CursorVisible, enabled);
                sourceEntity.sendMessage(enabled ? "Widget cursor enabled." : "Widget cursor disabled.");
            }
        });
        return { status: CustomCommandStatus.Success };
    });
});

/**
 * Whether widget particles use the depth-writing Canvas variants; toggled with widget_demo:depth.
 *
 * @category Model
 * @since 1.0.0
 */
const Depth = { Write: true };

/**
 * Logs a demonstration failure without stopping the runtime.
 *
 * @category ErrorHandling
 * @since 1.0.0
 */
function Report(where: string, error: unknown): void
{
    console.warn(`[WidgetDemo] ${where}: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * Finds the local-hover candidates that a block hides from any viewer in reach. A client cannot see
 * blocks, so those controls keep server-resolved hover, which respects world occlusion.
 *
 * @category Filtering
 * @since 1.0.15
 */
function Blocked(candidates: ReadonlyArray<WidgetActors.Candidate>, viewers: ReadonlyArray<Player>):
ReadonlySet<number>
{
    const blocked = new Set<number>();
    const eyes = viewers.map((player: Player) => [ player, player.getHeadLocation() ] as const);
    for (const { Box: box, Item: item, View: view } of candidates)
    {
        const reach = Focus.ReachOf(item);
        const samples = Focus.Samples(view, box);
        const hidden = eyes.some(([ player, eye ]: readonly [ Player, Vector3 ]) =>
            eye.z < view.Transform.position.z && samples.some((point: Vector3) =>
            {
                const Direction = { x: point.x - eye.x,
                    y: point.y - eye.y,
                    z: point.z - eye.z };
                const distance = Math.hypot(Direction.x, Direction.y, Direction.z);
                const hit = distance <= reach
                    ? Pointer.Obstruction(player as unknown as Pointer.Player, { Direction,
                        Origin: eye }, distance)
                    : undefined;
                return hit !== undefined && hit < distance - Pointer.Defaults.OcclusionTolerance;
            }));
        if (hidden)
        {
            blocked.add(item.Id);
        }
    }

    return blocked;
}

/**
 * Removes the opted-in camera override and clears its crash-recovery marker after success.
 *
 * @category ResourceManagement
 * @since 1.0.8
 */
function RestoreCamera(player: Player): void
{
    try
    {
        if (player.getDynamicProperty(DynamicProperty.FocusCamera) === true)
        {
            player.camera.clear();
            player.setDynamicProperty(DynamicProperty.FocusCamera, undefined);
        }
    }
    catch (error)
    {
        Report("focus camera cleanup", error);
    }
}

/**
 * A fresh Molang variable map for particle emission.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Variables(): MolangVariableMap
{
    return new MolangVariableMap();
}

const Runtime = Renderer.Start({
    Native: { TextPrimitive },
    OnError: (failure: Renderer.Failure): void => Report(failure.Phase, failure.Cause),
    Surface: Backend.Combine(
        Backend.Create({
            CreateVariables: Variables,
            DepthWrite: (): boolean => Depth.Write,
            HasVisual: (item: number): boolean => Visuals?.Has(item) === true,
            OnError: (error: unknown): void => Report("surface", error),
            Pressed: (source: Pointer.Source, id: number): ReadonlyArray<string> =>
                Router.Pressed(source, id),
            Source: (rootId: number): Pointer.Source | undefined => Sources.get(rootId),
            Tick: (): number => system.currentTick,
            Tracker: (): Pointer.Tracker => Tracker
        }),
        Text.CreateSurface({
            AddText: (text: Text.Primitive, dimension: unknown): void =>
                world.primitiveShapesManager.addText(TextFlip.Unwrap(text), dimension as Dimension),
            CreateText: (location: Text.Location, text: string): Text.Primitive =>
                TextFlip.Wrap(new TextPrimitive(location as unknown as DimensionLocation, text)),
            Dimension: (id: string): unknown => world.getDimension(id),
            ResolveColor: (item: Layout.Item, layout: Layout.Result, context: Renderer.SurfaceContext):
            Rgba | undefined =>
            {
                // A locally focused actor changes skin before the server samples hover, so its label
                // keeps its resting color rather than following a tick later.
                const hover = Backend.HoverOf(Tracker.Get(context.Viewer.id), Sources.get(context.RootId));
                return Backend.LabelColor(item, layout, hover.Control !== undefined &&
                    Visuals?.Local(hover.Control) === true ? { Pressed: false } : hover);
            }
        })
    ),
    System: system,
    World: world
});

const Seat = Access.CreateController({ MaxPlayers: 1 });
const Shared = Renderer.CreateRoot(Runtime, {
    Audience: (): Array<Player> => world.getAllPlayers(),
    Shared: true
});
Sources.set(Shared.Id, Shared);
Shared.Render(React.createElement(App.Scene, {
    OnLock: (viewerId: string): void => (viewerId ? Seat.LockTo(viewerId) : Seat.Unlock()),
    Seat
}));

const Tracker = Pointer.Start({
    // The HUD uses the resolved state below and draws its own fixed-length line.
    Draw: (): void => undefined,
    OnError: (error: Error): void => Report("pointer", error),
    ShowLine: (player: Pointer.Player): boolean =>
        !(player instanceof Player) || player.getDynamicProperty(DynamicProperty.CursorVisible) !== false,
    Sources: (): Iterable<Pointer.Source> => Sources.values(),
    System: system,
    World: world as unknown as Pointer.Players
});

world.beforeEvents.playerInteractWithEntity.subscribe((event: PlayerInteractWithEntityBeforeEvent) =>
{
    const viewer = event.player.id;
    if (!Latency.Active(viewer))
    {
        return;
    }

    const type = event.target.typeId;
    if (type === Interaction.ProxyType)
    {
        Latency.Native(viewer, event.target.id, Router.Proxy(viewer)?.id ?? null, Tracker.Get(viewer));
    }
    else if (TargetTypes.includes(type))
    {
        const anchor = Anchors?.Find(Shared.Layout, event.target.id);
        Latency.Native(viewer, event.target.id, Router.Proxy(viewer)?.id ?? null, Tracker.Get(viewer), {
            anchor: anchor?.Key ?? null,
            item: anchor?.Item ?? null,
            mode: type === WidgetTarget.Cell.Type ? "region" : "panel"
        });
    }
    else
    {
        Latency.Record(viewer, "world-entity-use", { type });
    }
});
world.beforeEvents.playerInteractWithBlock.subscribe((event: PlayerInteractWithBlockBeforeEvent) =>
{
    const viewer = event.player.id;
    if (Latency.Active(viewer))
    {
        Latency.Record(viewer, "world-block-use", { type: event.block.typeId });
    }
});
world.afterEvents.playerInteractWithEntity.subscribe((event: PlayerInteractWithEntityAfterEvent) =>
{
    Latency.Record(event.player.id, "entity-use-completed", { type: event.target.typeId });
});
world.afterEvents.playerInteractWithBlock.subscribe(({ player, block }: PlayerInteractWithBlockAfterEvent) =>
{
    Latency.Record(player.id, "block-use-completed", { type: block.typeId });
});
world.afterEvents.entityHitEntity.subscribe(({ damagingEntity, hitEntity }: EntityHitEntityAfterEvent) =>
{
    Latency.Record(damagingEntity.id, "entity-hit", { type: hitEntity.typeId });
});
world.afterEvents.entityHitBlock.subscribe((event: EntityHitBlockAfterEvent) =>
{
    Latency.Record(event.damagingEntity.id, "block-hit", { type: event.hitBlockPermutation.type.id });
});
world.afterEvents.itemStartUse.subscribe(({ source, itemStack, useDuration }: ItemStartUseAfterEvent) =>
{
    Latency.ItemUse(source.id, "item-start", itemStack.typeId, useDuration);
});
world.afterEvents.itemReleaseUse.subscribe(({ source, itemStack, useDuration }: ItemReleaseUseAfterEvent) =>
{
    Latency.ItemUse(source.id, "item-release", itemStack?.typeId, useDuration);
});
world.afterEvents.itemStopUse.subscribe(({ source, itemStack, useDuration }: ItemStopUseAfterEvent) =>
{
    Latency.ItemUse(source.id, "item-stop", itemStack?.typeId, useDuration);
});
const Router = Interaction.Start({
    FollowProxy: (state: Pointer.State): boolean => state.Hit.Source !== Shared ||
        state.Hit.Control === undefined || Anchors?.Covers(Shared.Layout, state.Hit.Control.Id) !== true,
    Items: [ Item.Bow ],
    OnError: (error: Error): void => Report("interaction", error),
    Pointer: { ...Tracker,
        CaptureUse: (player: Pointer.Player): Pointer.State | undefined =>
        {
            const state = Tracker.CaptureUse(player);
            if (Latency.Active(player.id))
            {
                Latency.Record(player.id, "probe", { target: Latency.Target(state) });
            }

            return state;
        },
        get Disposed(): boolean
        {
            return Tracker.Disposed;
        },
        Probe: (player: Pointer.Player): Pointer.State | undefined =>
        {
            const state = Tracker.Probe(player);
            if (Latency.Active(player.id))
            {
                Latency.Record(player.id, "probe", { target: Latency.Target(state) });
            }

            return state;
        } },
    ResolveTarget: (entity: Interaction.Entity): Interaction.NativeTarget | null | undefined =>
    {
        if (!TargetTypes.includes(entity.typeId))
        {
            return undefined;
        }

        const anchor = Anchors?.Find(Shared.Layout, entity.id);
        return anchor ? { Items: anchor.Items,
            Source: Shared } : null;
    },
    System: system,
    World: world as unknown as Interaction.World
});
Tracker.Subscribe((states: ReadonlyMap<string, Pointer.State>) =>
{
    const tick = system.currentTick;
    for (const player of world.getAllPlayers())
    {
        const title = Cursor.TitleOf(states.get(player.id)?.Line?.Color);
        const current = CursorTitles.get(player.id);
        if ((title === Cursor.HiddenTitle && current === undefined) ||
            (current?.[0] === title && current[1] > tick))
        {
            continue;
        }

        try
        {
            player.onScreenDisplay.setTitle(title, { fadeInDuration: 0,
                fadeOutDuration: 0,
                stayDuration: 40 });
            if (title === Cursor.HiddenTitle)
            {
                CursorTitles.delete(player.id);
            }
            else
            {
                CursorTitles.set(player.id, [ title, tick + 20 ]);
            }
        }
        catch (error)
        {
            Report("cursor", error);
        }
    }

    for (const viewer of Latency.Viewers())
    {
        Latency.Sample(viewer, states.get(viewer), Router.Proxy(viewer)?.id ?? null);
        Latency.Gesture(viewer, Router.Gesture(viewer)?.Item ?? null);
    }
});

/**
 * Supplies the key and the bow equipment when a player has none of the corresponding item.
 *
 * @category Running
 * @since 1.0.0
 */
function Equip(player: Player): void
{
    const container = player.getComponent("minecraft:inventory")?.container;
    if (!container)
    {
        return;
    }

    for (const id of [ Item.Key, Item.Bow, Item.Arrow ])
    {
        let held = false;
        for (let slot = 0; slot < container.size; slot++)
        {
            held ||= container.getItem(slot)?.typeId === id;
        }

        if (!held)
        {
            container.addItem(new ItemStack(id, id === Item.Arrow ? 16 : 1));
        }
    }
}

/**
 * Creates a player's private status root.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Welcome(player: Player): void
{
    RestoreCamera(player);
    Equip(player);
    if (Statuses.has(player.id))
    {
        return;
    }

    const root = Renderer.CreateRoot(Runtime, { Player: player });
    Statuses.set(player.id, root);
    Sources.set(root.Id, root);
    root.Render(React.createElement(App.Status, {
        Name: player.name,
        PlayerId: player.id,
        Tracker: (): Pointer.Tracker | undefined => Tracker
    }));
}

/**
 * Runs a command, ignoring an unsuccessful result such as an existing ticking area.
 *
 * @category Running
 * @since 1.0.0
 */
function Command(dimension: Dimension, command: string): void
{
    try
    {
        dimension.runCommand(command);
    }
    catch (error)
    {
        Report(`command ${command}`, error);
    }
}

/**
 * Formats a block position for a command.
 *
 * @category Converting
 * @since 1.0.0
 */
function At(position: { readonly x: number;
    readonly y: number;
    readonly z: number; }): string
{
    return `${position.x} ${position.y} ${position.z}`;
}

/**
 * Builds the ground strip and occlusion pillar once per world.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Build(dimension: Dimension): void
{
    world.gameRules.doDayLightCycle = false;
    world.gameRules.doWeatherCycle = false;
    world.gameRules.doMobSpawning = false;
    world.setTimeOfDay(6_000);
    Command(dimension, `fill ${At(Strip.From)} ${At(Strip.To)} polished_andesite`);
    Command(dimension, `fill ${At(Pillar.From)} ${At(Pillar.To)} stone`);
    world.setDynamicProperty(DynamicProperty.Scene, SceneVersion);
}

/**
 * Updates the stationary target comparison from committed geometry and the shared trial envelope.
 *
 * @category Running
 * @since 1.0.9
 */
function PrepareTargets(dimension: Dimension): void
{
    const anchors = AnchoredTargets.Create(dimension);
    Anchors = anchors;
    let active: AnchoredTargets.Mode | undefined;
    let staged: AnchoredTargets.Plan | undefined;
    let stagedMode: AnchoredTargets.Mode | undefined;
    system.runInterval(() =>
    {
        try
        {
            const mode = TargetMode;
            const layout = Shared.Layout;
            let plan: AnchoredTargets.Plan | undefined;
            if (mode && layout)
            {
                const players = world.getAllPlayers();
                const supported = players.length > 0 && players.length <= 2 &&
                    players.every((player: Player) => player.dimension.id === dimension.id &&
                        TargetViewers.has(player.id) && Shared.Audience.includes(player.id) &&
                        CameraFocus.InLane(player.getHeadLocation()) &&
                        Pointer.HeldItem(player as unknown as Pointer.Player) === undefined);
                const clear = supported && CameraFocus.Clear((cell: Vector3) =>
                    dimension.getBlock(cell)?.isAir === true,
                AnchoredTargets.Shape(mode).Width + AnchoredTargets.Inset) &&
                    dimension.getEntities({ excludeTypes: [ ...TargetTypes, Interaction.ProxyType,
                        PanelEntity, "minecraft:player" ],
                    location: { x: Practice.X,
                        y: Practice.Top - 1,
                        z: Practice.Z },
                    maxDistance: 4 }).length === 0;
                const pair = clear ? CameraFocus.Pair(Shared, Sources.values(), dimension.id) : undefined;
                if (pair)
                {
                    if (staged?.Layout !== layout || stagedMode !== mode)
                    {
                        staged = AnchoredTargets.Build(layout, pair, mode);
                        stagedMode = mode;
                    }

                    plan = staged;
                }
            }

            anchors.Sync(plan);
            const next = plan ? mode : undefined;
            if (active !== next)
            {
                active = next;
                console.warn(`${Marker.Targets} ${JSON.stringify({ mode: next ?? "follow",
                    targets: plan?.Targets.length ?? 0,
                    tick: system.currentTick })}`);
            }
        }
        catch (error)
        {
            TargetMode = undefined;
            Report("stationary targets", error);
        }
    }, 1);
}

/**
 * Waits for the scene chunks, builds the scene once, then reports readiness.
 *
 * @category Running
 * @since 1.0.0
 */
function Prepare(): void
{
    const dimension = world.getDimension("overworld");
    Command(dimension, `tickingarea add ${At({ ...Strip.From,
        y: Floor - 1 })} ${At({ ...Strip.To,
        y: Floor + 8,
        z: RowZ + 1 })} ${TickingArea}`);
    const poll = system.runInterval(() =>
    {
        if (!dimension.getBlock(Strip.From) || !dimension.getBlock(Strip.To))
        {
            return;
        }

        system.clearRun(poll);
        try
        {
            if (world.getDynamicProperty(DynamicProperty.Scene) !== SceneVersion)
            {
                Build(dimension);
            }
        }
        catch (error)
        {
            console.warn(`${Marker.Fail} ${String(error)}`);
        }

        const syncPlates = PanelQuads.Create(dimension);
        try
        {
            PrepareTargets(dimension);
        }
        catch (error)
        {
            Report("stationary targets startup", error);
        }

        try
        {
            Visuals = WidgetActors.Create(dimension);
        }
        catch (error)
        {
            Report("widget visual startup", error);
        }

        let localFocusLive = false;
        let blocked: ReadonlySet<number> = new Set();
        let blockedAt = -Infinity;
        let blockedLayout: Layout.Result | undefined;
        system.runInterval(() =>
        {
            const layout = Shared.Layout;
            if (layout)
            {
                syncPlates(layout);
            }

            try
            {
                const viewers = VisualMode === "particles" ? [] : world.getAllPlayers()
                    .filter((player: Player) => player.dimension.id === dimension.id &&
                        Shared.Audience.includes(player.id));
                const active = layout !== undefined && viewers.length > 0;
                if (active)
                {
                    const tick = system.currentTick;
                    if (layout !== blockedLayout || tick - blockedAt >= OcclusionTicks)
                    {
                        blocked = Blocked(WidgetActors.Candidates(layout, dimension.id), viewers);
                        blockedAt = tick;
                        blockedLayout = layout;
                    }

                    // Each client resolves hover from its own camera; the server keeps press and state.
                    Visuals?.Sync(layout, { Eligible: (_view: Layout.View, item: Layout.Item): boolean =>
                        !blocked.has(item.Id),
                    Pressed: (item: number): boolean => Router.Pressed(Shared, item).length > 0 });
                }
                else
                {
                    Visuals?.Sync();
                }

                if (active !== localFocusLive)
                {
                    localFocusLive = active;
                    console.warn(`${Marker.CameraFocus} tick=${system.currentTick} active=${active}`);
                }
            }
            catch (error)
            {
                VisualMode = "particles";
                Visuals?.Sync();
                Report("widget visual update", error);
            }
        }, 1);

        system.runTimeout(() =>
        {
            const layout = Shared.Layout;
            const plates = dimension.getEntities({ type: PanelEntity }).filter((actor: Entity) =>
                Number(actor.getProperty(EntityProperty.Width)) > 0.01 &&
                Number(actor.getProperty(EntityProperty.Height)) > 0.01);
            console.warn(`${Marker.Evidence} ${JSON.stringify({
                Disposed: Shared.Disposed,
                Items: layout?.Items.length ?? 0,
                Plates: plates.length,
                Views: layout?.Views.length ?? 0
            })}`);
            if (!layout || layout.Views.length !== 7 || plates.length !== 8 || Shared.Disposed)
            {
                console.warn(`${Marker.Fail} expected seven shared views and eight persistent plates`);
                return;
            }

            console.warn(Marker.Ready);
        }, 40);
    }, 10);
}

world.afterEvents.playerSpawn.subscribe(({ initialSpawn, player }: PlayerSpawnAfterEvent) =>
{
    Welcome(player);
    if (initialSpawn)
    {
        player.sendMessage("Look south for the Use test at eye level on your right. " +
            "Aim at a button and press Use with an empty hand. Then try drawing and releasing your bow.");
    }
});
world.afterEvents.playerLeave.subscribe(({ playerId }: { playerId: string }) =>
{
    CursorTitles.delete(playerId);
    TargetViewers.delete(playerId);
    Latency.End(playerId, "disconnect");
    const root = Statuses.get(playerId);
    Statuses.delete(playerId);
    if (root)
    {
        Sources.delete(root.Id);
        void root.Unmount().catch((error: unknown) => Report("unmount", error));
    }
});
world.afterEvents.playerDimensionChange.subscribe(({ player }: PlayerDimensionChangeAfterEvent) =>
{
    TargetViewers.delete(player.id);
    RestoreCamera(player);
});
world.beforeEvents.playerInteractWithEntity.subscribe((event: PlayerInteractWithEntityBeforeEvent) =>
{
    if (event.target.typeId === Interaction.ProxyType)
    {
        console.warn(`${Marker.Proxy} player=${event.player.name} cancelled=${event.cancel}`);
    }
});
Router.Subscribe((event: Interaction.Event) =>
{
    if (event.Kind === "activate")
    {
        Latency.Record(event.ViewerId, "route", { item: event.TargetId,
            kind: event.Type,
            part: event.Part,
            viaItem: event.Item ?? null });
    }
    else if (event.Kind === "useStart" || event.Kind === "useRelease" || event.Kind === "cancel")
    {
        Latency.Record(event.ViewerId, "gesture-route", { item: event.TargetId,
            kind: event.Kind,
            reason: event.Reason,
            viaItem: event.Item });
    }

    const player = world.getEntity(event.ViewerId);
    if (player instanceof Player)
    {
        const messages = { activate: event.Item === Item.Bow ? "Activated on bow release" : "Activated",
            cancel: `Gesture cancelled (${event.Reason})`,
            useRelease: "Bow release routed",
            useStart: "Bow start routed" } as const;
        if (event.Kind in messages)
        {
            player.onScreenDisplay.setActionBar(messages[event.Kind as keyof typeof messages]);
        }
    }
});
const Art = Gallery.Start({
    Audience: (): Array<Player> => world.getAllPlayers(),
    CreateVariables: Variables,
    OnError: (error: Error): void => Report("gallery", error),
    System: system
});
Art.SetDepthWrite(Depth.Write);
system.afterEvents.scriptEventReceive.subscribe((event: ScriptEventCommandMessageAfterEvent) =>
{
    const { id, message, sourceEntity } = event;
    if (id === ScriptEvent.Latency && sourceEntity instanceof Player)
    {
        if (message === "off")
        {
            Latency.End(sourceEntity.id, "manual");
            sourceEntity.onScreenDisplay.setActionBar("Latency trial ended");
        }
        else if (/^[a-z0-9-]{1,32}$/u.test(message))
        {
            const trial = Latency.Begin(sourceEntity.id, message);
            Latency.Record(sourceEntity.id, "input-context", { mode: sourceEntity.inputInfo.lastInputModeUsed,
                slot: sourceEntity.selectedSlotIndex });
            sourceEntity.onScreenDisplay.setActionBar(`Latency trial ${trial} ${message}`);
        }
        else
        {
            sourceEntity.onScreenDisplay.setActionBar("Supply a trial label such as empty-pause, or off");
        }
    }
    else if (id === ScriptEvent.Activate && sourceEntity instanceof Player)
    {
        const activated = Router.Activate(sourceEntity as unknown as Interaction.Player);
        sourceEntity.sendMessage(activated ? "Direct activation routed." : "No eligible control in reach.");
    }
    else if (id === ScriptEvent.TextFlip)
    {
        world.sendMessage(`Widget text flip is now ${TextFlip.Toggle() ? "on" : "off"}.`);
    }
    else if (id === ScriptEvent.Targets && sourceEntity instanceof Player)
    {
        if (message === "follow")
        {
            TargetMode = undefined;
            TargetViewers.clear();
            sourceEntity.sendMessage("Following proxy selected.");
        }
        else if (message === "region" || message === "panel")
        {
            if (TargetMode !== message)
            {
                TargetViewers.clear();
            }

            TargetMode = message;
            TargetViewers.add(sourceEntity.id);
            sourceEntity.sendMessage(`Stationary ${message} target comparison armed. ` +
                "Keep an empty hand in the lane.");
        }
    }
    else if (id === ScriptEvent.Visuals && [ "entities", "focus", "particles" ].includes(message))
    {
        // Camera focus is built into every widget actor; "focus" remains as an alias.
        VisualMode = message === "particles" ? "particles" : "entities";
        for (const player of world.getAllPlayers())
        {
            RestoreCamera(player);
        }

        world.sendMessage(VisualMode === "entities"
            ? "Widget actors enabled. Hover follows each client's camera every frame."
            : "Widget particles enabled. Hover follows the server pointer each tick.");
    }
    else if (id === ScriptEvent.Depth)
    {
        Depth.Write = !Depth.Write;
        Art.SetDepthWrite(Depth.Write);
        world.sendMessage(Depth.Write
            ? "Widget particles now write depth (particles_alpha, alpha-tested)."
            : "Widget particles are now blended without depth writes (particles_blend).");
    }
});
system.run(() =>
{
    // Players already online after a script reload; world reads are unavailable in early execution.
    for (const player of world.getAllPlayers())
    {
        Welcome(player);
    }
});

system.runTimeout(Prepare, 20);
