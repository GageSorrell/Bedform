/**
 * Phone input demonstration runtime. Each player who joins is placed on the ground facing the widgets,
 * and a phone input session opens for them at once: a live keyboard in text mode, or a single image
 * request in image mode. Its prompt and the text or photo the phone sends are spatial React widgets.
 *
 * @module @sorrell/phone-input-demo/Script/Main
 *
 * @file      Main.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as App from "./App.js";
import * as Backend from "../../WidgetDemo/Script/Backend.js";
import * as Interaction from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import type * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as PhoneInput from "../../../Package/Bedform/Source/Spatial/PhoneInput.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import * as Renderer from "../../../Package/Bedform/Source/Spatial/Renderer.js";
import * as Server from "@minecraft/server";
import * as ServerNet from "@bedform/server-net";
import * as Store from "./Store.js";
import * as Text from "../../../Package/Bedform/Source/Spatial/Text.js";
import { AddonId, Marker, ScriptEvent } from "./Keys.js";
import type { Dimension, DimensionLocation, PlayerSpawnAfterEvent, ScriptEventCommandMessageAfterEvent }
    from "@minecraft/server";
import { ImageResolution, PhoneMaxEdge } from "./Presentation.js";
import { Mode, RelayUrl } from "./Mode.js";
import { MolangVariableMap, Player, TextPrimitive, system, world } from "@minecraft/server";
import { Placement } from "./App.js";

/**
 * Where players stand: on the flat world's grass, facing south toward the widgets.
 *
 * @category Constant
 * @since 1.0.0
 */
const Spawn = Object.freeze({ x: 0.5,
    y: -60,
    z: 0.5 });

/**
 * One player's mounted widgets and state.
 *
 * @category Model
 * @since 1.0.0
 */
interface Seat
{
    readonly Root: Renderer.Root;
    readonly Store: Store.Store;
}

const Seats = new Map<string, Seat>();

/**
 * The mounted root with this id, as a pointer source.
 *
 * @category Getter
 * @since 1.0.0
 */
function SourceOf(rootId: number): Pointer.Source | undefined
{
    return [ ...Seats.values() ].find((seat: Seat) => seat.Root.Id === rootId)?.Root;
}

/**
 * Logs a demonstration failure without stopping the runtime.
 *
 * @category ErrorHandling
 * @since 1.0.0
 */
function Report(where: string, error: unknown): void
{
    console.warn(`[PhoneInputDemo] ${where}: ${error instanceof Error ? error.message : String(error)}`);
}

PhoneInput.Configure({ Net: ServerNet,
    RelayUrl,
    Server });

const Runtime = Renderer.Start({
    Native: { MolangVariableMap,
        TextPrimitive },
    OnError: (failure: Renderer.Failure): void => Report(failure.Phase, failure.Cause),
    Surface: Backend.Combine(
        Backend.Create({
            CreateVariables: (): MolangVariableMap => new MolangVariableMap(),
            DepthWrite: (): boolean => true,
            OnError: (error: unknown): void => Report("surface", error),
            Pressed: (source: Pointer.Source, id: number): ReadonlyArray<string> =>
                Router.Pressed(source, id),
            Source: SourceOf,
            Tick: (): number => system.currentTick,
            Tracker: (): Pointer.Tracker => Tracker
        }),
        Text.CreateSurface({
            AddText: (text: Text.Primitive, dimension: unknown): void =>
                world.primitiveShapesManager.addText(text as unknown as TextPrimitive,
                    dimension as Dimension),
            CreateText: (location: Text.Location, text: string): Text.Primitive =>
                new TextPrimitive(location as unknown as DimensionLocation,
                    text) as unknown as Text.Primitive,
            Dimension: (id: string): unknown => world.getDimension(id),
            ResolveColor: (item: Layout.Item, layout: Layout.Result, context: Renderer.SurfaceContext) =>
            {
                const source = SourceOf(context.RootId);
                return Backend.LabelColor(item, layout, {
                    ...Backend.HoverOf(Tracker.Get(context.Viewer.id), source),
                    Active: (id: number): boolean =>
                        source !== undefined && Router.Pressed(source, id).includes(context.Viewer.id)
                });
            }
        })
    ),
    System: system,
    World: world
});

const Tracker = Pointer.Start({
    CreateVariables: (): MolangVariableMap => new MolangVariableMap(),
    OnError: (error: Error): void => Report("pointer", error),
    PressTicks: 2,
    Range: 16,
    Sources: (): Iterable<Pointer.Source> => [ ...Seats.values() ].map((seat: Seat) => seat.Root),
    System: system,
    World: world as unknown as Pointer.Players
});

const Router = Interaction.Start({
    OnError: (error: Error): void => Report("interaction", error),
    Pointer: Tracker,
    System: system,
    World: world as unknown as Interaction.World
});

/**
 * The player with this id, if online.
 *
 * @category Getter
 * @since 1.0.0
 */
function Online(id: string): Player | undefined
{
    return world.getAllPlayers().find((player: Player) => player.id === id);
}

/**
 * Opens a new session for the player, ending any earlier one, and clears what the last phone sent.
 *
 * @category Running
 * @since 1.0.0
 */
function Open(player: Player, seat: Seat): void
{
    const { Root: root, Store: store } = seat;
    store.Get().Session?.Dispose();
    const common = {
        AddonId,
        DisplayName: "Phone Input Demo",
        OnEnd: (reason: PhoneInput.TerminationReason): void =>
            console.warn(`[PhoneInputDemo] ${player.name}'s ${Mode} session ended: ${reason}`),
        Player: player,
        Widget: root
    };
    let session: Store.Handle;
    try
    {
        session = Mode === "text"
            ? PhoneInput.CreateLiveKeyboardSession({ ...common,
                OnInput: (input: PhoneInput.KeyboardInput): void => store.Update(input.Kind === "text"
                    ? { Text: input.Text }
                    : { LastKey: [ input.Ctrl ? "Ctrl+" : "", input.Alt ? "Alt+" : "", input.Key ].join(""),
                        Text: input.Text }) })
            : PhoneInput.RequestPhoneImage({ ...common,
                MaxEdge: PhoneMaxEdge,
                OnImage: (image: PhoneInput.PhoneImage): void => store.Update({ Image: image }),
                Purpose: `Shown here at ${ImageResolution} samples across` });
    }
    catch (error)
    {
        Report("open session", error);
        console.warn(`${Marker.Fail} ${String(error)}`);
        return;
    }

    store.Update({ Connected: false,
        Generation: store.Get().Generation + 1,
        Image: undefined,
        LastKey: undefined,
        Session: session,
        Status: session.Status,
        Text: "" });
    session.Subscribe((status: PhoneInput.PhoneInputStatus): void =>
    {
        if (store.Get().Session === session)
        {
            store.Update({ Connected: store.Get().Connected || status.State === "approved",
                Status: status });
        }
    });
}

/**
 * Mounts the player's widgets the first time they join and opens their first session. A player who
 * rejoins keeps their widgets and session: phone input resumes if they return within its grace.
 *
 * @category Running
 * @since 1.0.0
 */
function Welcome(player: Player): void
{
    const existing = Seats.get(player.id);
    if (existing && !existing.Root.Disposed)
    {
        if (existing.Store.Get().Session === undefined)
        {
            Open(player, existing);
        }

        return;
    }

    const id = player.id;
    const root = Renderer.CreateRoot(Runtime, {
        Audience: (): Array<Player> =>
        {
            const online = Online(id);
            return online?.isValid ? [ online ] : [];
        },
        Shared: true
    });
    const seat: Seat = { Root: root,
        Store: Store.Create() };
    Seats.set(id, seat);
    root.Render(React.createElement(App.Demo, {
        Mode,
        OnRestart: (): void =>
        {
            const current = Online(id);
            if (current)
            {
                Open(current, seat);
            }
        },
        PlayerId: id,
        Store: seat.Store
    }));
    Open(player, seat);
}

world.afterEvents.playerSpawn.subscribe(({ initialSpawn, player }: PlayerSpawnAfterEvent) =>
{
    if (!initialSpawn)
    {
        return;
    }

    try
    {
        player.teleport(Spawn, { dimension: world.getDimension("minecraft:overworld"),
            rotation: { x: 0,
                y: 0 } });
        player.sendMessage(Mode === "text"
            ? "Scan the code in front of you with your phone, approve the four digits, then type on it."
            : "Scan the code in front of you with your phone, approve the four digits, then send a photo.");
        player.sendMessage(`Walk within three blocks of the prompt (Z ${Placement.Z}) to press its buttons.`);
        Welcome(player);
    }
    catch (error)
    {
        Report("join", error);
    }
});

system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity }: ScriptEventCommandMessageAfterEvent) =>
{
    if (id !== ScriptEvent.Restart || !(sourceEntity instanceof Player))
    {
        return;
    }

    const seat = Seats.get(sourceEntity.id);
    if (seat)
    {
        Open(sourceEntity, seat);
    }
    else
    {
        Welcome(sourceEntity);
    }
});

world.afterEvents.worldLoad.subscribe(() =>
{
    const overworld = world.getDimension("minecraft:overworld");
    world.setDefaultSpawnLocation({ x: 0,
        y: Spawn.y,
        z: 0 });
    for (const command of [ "gamerule dodaylightcycle false", "time set noon", "weather clear",
        "gamerule doweathercycle false" ])
    {
        try
        {
            overworld.runCommand(command);
        }
        catch (error)
        {
            Report(command, error);
        }
    }

    console.warn(`${Marker.Ready} mode=${Mode}`);
});
