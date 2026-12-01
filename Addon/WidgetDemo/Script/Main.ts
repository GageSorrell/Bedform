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
import * as Beam from "./Beam.js";
import * as CameraFocus from "./CameraFocus.js";
import * as Focus from "../../../Package/Bedform/Source/Spatial/Focus.js";
import * as Gallery from "./Gallery.js";
import * as Interaction from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import * as Inventory from "../../../Package/Bedform/Source/Spatial/Inventory.js";
import * as Latency from "./Latency.js";
import type * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as PanelQuads from "./PanelQuads.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as ServerUI from "@minecraft/server-ui";
import * as Showcase from "./Showcase.js";
import * as Text from "../../../Package/Bedform/Source/Spatial/Text.js";
import * as TextEditor from "../../../Package/Bedform/Source/Spatial/TextEditor.js";
import * as TextFlip from "./TextFlip.js";
import * as WidgetActors from "./WidgetActors.js";
import { BeamEntity, ChickenPreview, CommandId, DynamicProperty, EntityProperty, Item, Marker,
    PanelEntity, ScriptEvent, TickingArea } from "./Keys.js";
import { BlockTypes, BlockVolume, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus,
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
import {
    Floor, NearOriginal, OriginalOffset, OriginalStrip, Pillar, Practice, RowZ, Strip
} from "./Scene.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { Rgba } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { WidgetTarget } from "../../BedformCanvas/Public/WidgetTarget.js";

const SceneVersion = 5;
const Sources: Map<number, Renderer.Root> = new Map();
const Statuses: Map<string, Renderer.Root> = new Map();
const TargetViewers = new Set<string>();
const TargetTypes: ReadonlyArray<string> = [ WidgetTarget.Cell.Type, WidgetTarget.Panel.Type ];
let Visuals: WidgetActors.Visuals | undefined;
let VisualMode: "particles" | "entities" = "entities";
// Occlusion only changes as viewers move or blocks change, so it is sampled every few ticks.
const OcclusionTicks = 4;
let TargetMode: AnchoredTargets.Mode | undefined;
let Anchors: AnchoredTargets.Anchors | undefined;

/**
 * One shared root's last occlusion sample: the controls a block hides from a viewer, the layout they
 * were found in and the tick of the sample.
 *
 * @category Model
 * @since 1.0.34
 */
interface Occlusion {
    readonly At: number;
    readonly Blocked: ReadonlySet<number>;
    readonly Layout: Layout.Result | undefined;
}

Latency.Configure((): number => system.currentTick);

system.beforeEvents.startup.subscribe(({ customCommandRegistry }: StartupEvent) =>
{
    customCommandRegistry.registerEnum(CommandId.WidgetAction, [ "cursor" ]);
    customCommandRegistry.registerCommand({ cheatsRequired: false,
        description: "Show or hide your widget pointer beam.",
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
                sourceEntity.sendMessage(`Widget pointer beam ${enabled ? "enabled" : "disabled"}.`);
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
    Native: {
        MolangVariableMap,
        TextPrimitive
    },
    OnError: (failure: Renderer.Failure): void => Report(failure.Phase, failure.Cause),
    Surface: Backend.Combine(
        Backend.Create({
            CreateVariables: Variables,
            DepthWrite: (): boolean => Depth.Write,
            HasVisual: (root: number, item: number): boolean =>
                Visuals?.Frame(root, item) === true || Visuals?.Has(root, item) === true,
            OnError: (error: unknown): void => Report("surface", error),
            Pressed: (source: Pointer.Source, id: number): ReadonlyArray<string> =>
                Router.Pressed(source, id),
            RetireMovingVisuals: (root: number, layout: Layout.Result): void =>
                Visuals?.RetireMoving(root, layout),
            Source: (rootId: number): Pointer.Source | undefined => Sources.get(rootId),
            Tick: (): number => system.currentTick,
            Tracker: (): Pointer.Tracker => Tracker
        }),
        Inventory.CreateSurface({
            BlockType: BlockTypes.get,
            CreateItem: (id: string): ItemStack => new ItemStack(id),
            CreateVariables: Variables,
            DepthWrite: (): boolean => Depth.Write,
            Dimension: (id: string): Dimension => world.getDimension(id),
            MobModels: { "minecraft:chicken": { Actor: ChickenPreview,
                HalfDepth: 0.5,
                Height: 15 / 16,
                ScaleProperty: EntityProperty.MobScale,
                VisibleProperty: EntityProperty.MobVisible,
                Width: 0.5 } }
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
                // keeps its resting color rather than following a tick later. A light-blue face
                // needs a white label, which follows the server's hover a tick behind the face.
                const source = Sources.get(context.RootId);
                const hover = Backend.HoverOf(Tracker.Get(context.Viewer.id), source);
                const control = hover.Control === undefined ? undefined
                    : layout.Items.find((candidate: Layout.Item) => candidate.Id === hover.Control);
                const local = control !== undefined && Visuals?.Local(context.RootId, control.Id) === true &&
                    !(control.Type === Kind.Button && control.Props.hoverColor === "light-blue");
                return Backend.LabelColor(item, layout, {
                    ...local ? { Pressed: false } : hover,
                    Active: (id: number): boolean =>
                        source !== undefined && Router.Pressed(source, id).includes(context.Viewer.id)
                });
            }
        })
    ),
    System: system,
    World: world
});

const Seat = Access.CreateController({ MaxPlayers: 1 });

/**
 * The original exhibits and their text/particle leases are only active near their row.
 *
 * @category Filtering
 * @since 1.0.32
 */
function OriginalAudience(): Array<Player>
{
    return world.getAllPlayers().filter((player: Player) =>
        NearOriginal(player.dimension.id, player.location.z));
}

const Shared = Renderer.CreateRoot(Runtime, {
    Audience: OriginalAudience,
    Shared: true
});
Sources.set(Shared.Id, Shared);
Shared.Render(React.createElement(App.Scene, {
    OnLock: (viewerId: string): void => (viewerId ? Seat.LockTo(viewerId) : Seat.Unlock()),
    Seat
}));

/**
 * Whether the player's demo cursor and beam should replace the native crosshair.
 *
 * @category Predicate
 * @since 1.0.32
 */
function ShowCursor(player: Pointer.Player): boolean
{
    return !(player instanceof Player) || player.getDynamicProperty(DynamicProperty.CursorVisible) !== false;
}

const Tracker = Pointer.Start({
    // Each client poses its own beam and cursor from its camera; see Beams.Sync below.
    Draw: (): void => undefined,
    OnError: (error: Error): void => Report("pointer", error),
    // An ordinary Use has no release signal. Sample a pulse for the client press animation.
    PressTicks: 2,
    Range: Pointer.Raycasting.Range,
    ShowLine: ShowCursor,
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
    SuppressCrosshair: ShowCursor,
    System: system,
    TextEditor: TextEditor.Create(ServerUI),
    World: world as unknown as Interaction.World
});
const Beams = Beam.Create(ShowCursor, (error: unknown): void => Report("beam", error));
Tracker.Subscribe((states: ReadonlyMap<string, Pointer.State>) =>
{
    Beams.Sync(world.getAllPlayers(), states, Router);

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

    const root = Renderer.CreateRoot(Runtime, {
        Audience: (): Array<Player> =>
            player.isValid && NearOriginal(player.dimension.id, player.location.z) ? [ player ] : [],
        Shared: true
    });
    const alternateInventory = Statuses.size % 2 === 1;
    Statuses.set(player.id, root);
    Sources.set(root.Id, root);
    root.Render(React.createElement(App.Status, {
        AlternateInventory: alternateInventory,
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
    const version = world.getDynamicProperty(DynamicProperty.Scene);
    if (version === undefined)
    {
        dimension.fillBlocks(new BlockVolume(Strip.From, Strip.To), "minecraft:polished_andesite");
    }

    const originalFloor = new BlockVolume(OriginalStrip.From, OriginalStrip.To);
    dimension.fillBlocks(originalFloor, "minecraft:polished_andesite");
    dimension.fillBlocks(new BlockVolume(Pillar.From, Pillar.To), "minecraft:stone");
    if (version === 4)
    {
        for (let y = Pillar.From.y; y <= Pillar.To.y; y++)
        {
            const old = dimension.getBlock({ x: Pillar.From.x,
                y,
                z: -Pillar.From.z });
            if (old?.typeId === "minecraft:stone")
            {
                old.setType("minecraft:air");
            }
        }

        const previousFloor = new BlockVolume({ ...Strip.From,
            z: Strip.From.z + OriginalOffset }, { ...Strip.To,
            z: Strip.To.z + OriginalOffset });
        dimension.fillBlocks(previousFloor, "minecraft:grass_block", {
            blockFilter: { includeTypes: [ "minecraft:polished_andesite" ] }
        });
        Command(dimension, `tickingarea remove ${TickingArea.Previous}`);
    }

    world.setDynamicProperty(DynamicProperty.Scene, SceneVersion);
}

/**
 * Mounts each exhibit independently so distant cases do not emit particles or own text leases.
 *
 * @category Running
 * @since 1.0.31
 */
function PrepareShowcase(dimension: Dimension): ReadonlyArray<Renderer.Root>
{
    return Showcase.Stations.map((name: Showcase.Station) =>
    {
        const x = Showcase.CenterOf(name);
        const root = Renderer.CreateRoot(Runtime, {
            Audience: (): Array<Player> => world.getAllPlayers().filter((player: Player) =>
                player.dimension.id === dimension.id && Math.abs(player.location.x - x) <= 9 &&
                Math.abs(player.location.z - Strip.To.z) <= 12),
            Shared: true
        });
        Sources.set(root.Id, root);
        root.Render(React.createElement(Showcase.Exhibit, { Name: name }));
        return root;
    });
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
                        PanelEntity, BeamEntity, "minecraft:player" ],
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
    const previous = world.getDynamicProperty(DynamicProperty.Scene) === 4;
    Command(dimension, `tickingarea add ${At(Strip.From)} ${At({ ...Strip.To,
        y: Floor + 8,
        z: Strip.To.z + 2 })} ${TickingArea.Showcase}`);
    Command(dimension, `tickingarea add ${At({ ...OriginalStrip.From,
        y: Floor - 1,
        z: RowZ - 4 })} ${At({ ...Strip.To,
        y: Floor + 8,
        z: Math.ceil(Practice.Z) })} ${TickingArea.Original}`);
    const points = [ Strip.From, Strip.To, OriginalStrip.From, OriginalStrip.To ];
    if (previous)
    {
        points.push({ ...Strip.From,
            z: Strip.From.z + OriginalOffset }, { ...Strip.To,
            z: Strip.To.z + OriginalOffset });
    }

    const poll = system.runInterval(() =>
    {
        if (!points.every((point: Vector3) => dimension.getBlock(point) !== undefined))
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
            return;
        }

        const showcases = PrepareShowcase(dimension);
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
        const occlusion = new Map<number, Occlusion>();
        system.runInterval(() =>
        {
            const layout = Shared.Layout;
            if (layout)
            {
                syncPlates(layout);
            }

            try
            {
                Visuals?.SyncFrames(showcases);
                const players = VisualMode === "particles" ? [] : world.getAllPlayers()
                    .filter((player: Player) => player.dimension.id === dimension.id);
                const watched = (root: Renderer.Root): boolean =>
                    players.some((player: Player) => root.Audience.includes(player.id));
                const roots = [ Shared, ...showcases ].filter((root: Renderer.Root) =>
                    root.Layout !== undefined && watched(root));
                const tick = system.currentTick;
                for (const root of roots)
                {
                    const last = occlusion.get(root.Id);
                    if (!last || root.Layout !== last.Layout || tick - last.At >= OcclusionTicks)
                    {
                        const viewers = players.filter((player: Player) => root.Audience.includes(player.id));
                        occlusion.set(root.Id, { At: tick,
                            Blocked: Blocked(WidgetActors.Candidates(root.Layout!, dimension.id), viewers),
                            Layout: root.Layout });
                    }
                }

                for (const id of occlusion.keys())
                {
                    if (!roots.some((root: Renderer.Root) => root.Id === id))
                    {
                        occlusion.delete(id);
                    }
                }

                // Each client resolves hover from its own camera; the server keeps press and state.
                Visuals?.Sync(roots, (id: number): WidgetActors.Input => ({
                    Eligible: (_view: Layout.View, item: Layout.Item): boolean =>
                        occlusion.get(id)?.Blocked.has(item.Id) !== true,
                    Pressed: (item: number): boolean => Router.Pressed(Sources.get(id)!, item).length > 0 }));
                const active = roots.length > 0;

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
                Frames: showcases.flatMap((root: Renderer.Root) => root.Layout?.Items.filter(
                    (item: Layout.Item) => Visuals?.Frame(root.Id, item.Id)) ?? []).length,
                Items: layout?.Items.length ?? 0,
                Plates: plates.length,
                Showcases: showcases.filter((root: Renderer.Root) => root.Layout?.Views.length).length,
                Views: layout?.Views.length ?? 0
            })}`);
            if (!layout || layout.Views.length < 9 || plates.length < 8 || Shared.Disposed ||
                showcases.some((root: Renderer.Root) => !root.Layout?.Views.length) ||
                layout.Items.filter((item: Layout.Item) => item.Type === Kind.Slot).length !== 4)
            {
                console.warn(`${Marker.Fail} shared views, persistent plates or inventory samples missing`);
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
        player.sendMessage("Walk the stone strip south of spawn to browse the component showcases. " +
            "The original demos are north of spawn. Find the Use test near Z -102.");
    }
});
world.afterEvents.playerLeave.subscribe(({ playerId }: { playerId: string }) =>
{
    Beams.Remove(playerId);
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
    Audience: OriginalAudience,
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
