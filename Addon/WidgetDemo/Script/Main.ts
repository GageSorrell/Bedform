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
import * as App from "./App.js";
import * as Backend from "./Backend.js";
import * as Gallery from "./Gallery.js";
import * as Interaction from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import type * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as PanelQuads from "./PanelQuads.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Text from "../../../Package/Bedform/Source/Spatial/Text.js";
import * as TextFlip from "./TextFlip.js";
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
    PlayerInteractWithEntityBeforeEvent,
    PlayerSpawnAfterEvent,
    ScriptEventCommandMessageAfterEvent,
    StartupEvent
} from "@minecraft/server";
import { Floor, Pillar, RowZ, Strip } from "./Scene.js";
import type { Rgba } from "../../../Package/Bedform/Source/Canvas/Surface.js";

const SceneVersion = 2;
const Sources: Map<number, Renderer.Root> = new Map();
const Statuses: Map<string, Renderer.Root> = new Map();

system.beforeEvents.startup.subscribe(({ customCommandRegistry }: StartupEvent) =>
{
    customCommandRegistry.registerEnum(CommandId.WidgetAction, [ "cursor" ]);
    customCommandRegistry.registerCommand({ cheatsRequired: false,
        description: "Show or hide your widget cursor line.",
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
            OnError: (error: unknown): void => Report("surface", error),
            Source: (rootId: number): Pointer.Source | undefined => Sources.get(rootId),
            Tracker: (): Pointer.Tracker => Tracker
        }),
        Text.CreateSurface({
            AddText: (text: Text.Primitive, dimension: unknown): void =>
                world.primitiveShapesManager.addText(TextFlip.Unwrap(text), dimension as Dimension),
            CreateText: (location: Text.Location, text: string): Text.Primitive =>
                TextFlip.Wrap(new TextPrimitive(location as unknown as DimensionLocation, text)),
            Dimension: (id: string): unknown => world.getDimension(id),
            ResolveColor: (item: Layout.Item, layout: Layout.Result, context: Renderer.SurfaceContext):
            Rgba | undefined => Backend.LabelColor(item, layout,
                Backend.HoverOf(Tracker.Get(context.Viewer.id), Sources.get(context.RootId)))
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
    CreateVariables: Variables,
    OnError: (error: Error): void => Report("pointer", error),
    ShowLine: (player: Pointer.Player): boolean =>
        !(player instanceof Player) || player.getDynamicProperty(DynamicProperty.CursorVisible) !== false,
    Sources: (): Iterable<Pointer.Source> => Sources.values(),
    System: system,
    World: world as unknown as Pointer.Players
});

const Router = Interaction.Start({
    Items: [ Item.Bow ],
    OnError: (error: Error): void => Report("interaction", error),
    Pointer: Tracker,
    System: system,
    World: world as unknown as Interaction.World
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
        system.runInterval(() =>
        {
            const layout = Shared.Layout;
            if (layout)
            {
                syncPlates(layout);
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
        player.sendMessage("Look south for the Use test. Aim at a button and press Use with an empty hand. " +
            "Then try drawing and releasing your bow.");
    }
});
world.afterEvents.playerLeave.subscribe(({ playerId }: { playerId: string }) =>
{
    const root = Statuses.get(playerId);
    Statuses.delete(playerId);
    if (root)
    {
        Sources.delete(root.Id);
        void root.Unmount().catch((error: unknown) => Report("unmount", error));
    }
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
system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity }: ScriptEventCommandMessageAfterEvent) =>
{
    if (id === ScriptEvent.Activate && sourceEntity instanceof Player)
    {
        const activated = Router.Activate(sourceEntity as unknown as Interaction.Player);
        sourceEntity.sendMessage(activated ? "Direct activation routed." : "No eligible control in reach.");
    }
    else if (id === ScriptEvent.TextFlip)
    {
        world.sendMessage(`Widget text flip is now ${TextFlip.Toggle() ? "on" : "off"}.`);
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
