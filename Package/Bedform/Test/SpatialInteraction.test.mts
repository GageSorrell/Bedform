/**
 * Qualifies native input routing: interaction proxy placement, revalidated proxy activation, reach,
 * dynamic item requirements, control activation, the registered-item gesture lifecycle, every
 * cancellation path, simultaneous slider input, lock changes and ScrollView track gestures.
 *
 * @module bedform/Test/SpatialInteraction.test
 *
 * @file      SpatialInteraction.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Geometry fixtures keep coordinates in reading order and infer callback types from public contracts. */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as Access from "../Source/Spatial/Access.js";
import * as Interaction from "../Source/Spatial/Interaction.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import type { Activation, CancelReason, LocalPoint } from "../Source/Spatial/ComponentTypes.js";
import { InternalProp, Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import type { Node } from "../Source/Spatial/Internal/Surface.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

let Next = 0;
const World = "test:world";
const Wand = "test:wand";

/**
 * Creates a structural host node.
 *
 * @category Testing
 * @since 1.0.0
 */
function N(Type: string, Props: Record<string, unknown> = {}, Children: Array<Node> = []): Node
{
    return { Id: ++Next,
        Type,
        Props,
        Children,
        Hidden: false };
}

/**
 * A host node whose props and children a test may replace before recomputing its layout.
 *
 * @category Testing
 * @since 1.0.0
 */
type Editable = { -readonly [Key in keyof Node]: Node[Key] };

/**
 * Views a host node as editable.
 *
 * @category Testing
 * @since 1.0.0
 */
function Mutable(node: Node): Editable
{
    return node as Editable;
}

/**
 * Creates a Text node with one scalar child.
 *
 * @category Testing
 * @since 1.0.0
 */
function T(value: string): Node
{
    return N(Kind.Text, {}, [ { Id: ++Next,
        Type: "#text",
        Props: {},
        Children: [],
        Hidden: false,
        Text: value } ]);
}

/**
 * Creates an unrotated View at y = 10 in the test dimension.
 *
 * @category Testing
 * @since 1.0.0
 */
function V(children: Array<Node>, props: Record<string, unknown> = {}): Node
{
    return N(Kind.View, { Dimension: World,
        Transform: { position: { x: 0,
            y: 10,
            z: 0 },
        rotation: { x: 0,
            y: 0,
            z: 0,
            w: 1 } },
        ...props }, children);
}

/**
 * Builds a ray that reaches a View's local point from its visible side at a distance in blocks.
 *
 * @category Testing
 * @since 1.0.0
 */
function Aim(view: Layout.View, point: LocalPoint, distance = 2): Pointer.Ray
{
    const target = Layout.Project(view, point);
    const base = Layout.Project(view, { X: 0,
        Y: 0 });
    const tip = Layout.Project(view, { X: 0,
        Y: 0 }, 1);
    const origin = {
        x: target.x + (tip.x - base.x) * distance,
        y: target.y + (tip.y - base.y) * distance,
        z: target.z + (tip.z - base.z) * distance
    };
    return { Origin: origin,
        Direction: { x: target.x - origin.x,
            y: target.y - origin.y,
            z: target.z - origin.z } };
}

/**
 * A recording native signal.
 *
 * @category Testing
 * @since 1.0.0
 */
class Signal<E> implements Interaction.Signal<E>
{
    readonly Listeners = new Set<(event: E) => void>();
    subscribe(callback: (event: E) => void)
    {
        this.Listeners.add(callback);
        return callback;
    }

    unsubscribe(callback: (event: E) => void)
    {
        this.Listeners.delete(callback);
    }

    Fire(event: E)
    {
        for (const listener of [ ...this.Listeners ])
        {
            listener(event);
        }
    }
}

/**
 * A recording proxy entity.
 *
 * @category Testing
 * @since 1.0.0
 */
class Entity implements Interaction.Entity
{
    isValid = true;
    Teleports = 0;
    constructor(readonly id: string, readonly typeId: string, public Location: Pointer.Ray["Origin"])
    {
    }

    teleport(location: Pointer.Ray["Origin"])
    {
        this.Location = location;
        this.Teleports++;
    }

    remove()
    {
        this.isValid = false;
    }
}

/**
 * A recording dimension that spawns entities.
 *
 * @category Testing
 * @since 1.0.0
 */
class Dimension implements Interaction.Dimension
{
    readonly Spawned: Array<Entity> = [];
    constructor(readonly id: string)
    {
    }

    spawnEntity(type: string, location: Pointer.Ray["Origin"])
    {
        const entity = new Entity(`e${this.Spawned.length + 1}:${this.id}`, type, location);
        this.Spawned.push(entity);
        return entity;
    }

    getEntities(query: Interaction.EntityQuery)
    {
        return this.Spawned.filter((entity) => entity.isValid && entity.typeId === query.type);
    }
}

/**
 * A player fake with a fixed view ray and held item.
 *
 * @category Testing
 * @since 1.0.0
 */
class Player implements Interaction.Player
{
    isValid = true;
    Held: string | undefined;
    constructor(readonly id: string, public Ray: Pointer.Ray, public dimension: Dimension)
    {
    }

    getHeadLocation()
    {
        return this.Ray.Origin;
    }

    getViewDirection()
    {
        return this.Ray.Direction;
    }

    spawnParticle()
    {
    }
}

/**
 * A mutable pointer source whose layout is recomputed from its nodes.
 *
 * @category Testing
 * @since 1.0.0
 */
class Source implements Pointer.Source
{
    Layout: Layout.Result | undefined;
    Audience: Array<string>;
    constructor(readonly Nodes: Array<Node>, audience: Array<string>)
    {
        this.Layout = Layout.Compute(Nodes);
        this.Audience = audience;
    }

    Recompute()
    {
        this.Layout = Layout.Compute(this.Nodes, (this.Layout?.Revision ?? 0) + 1);
    }

    get View(): Layout.View
    {
        return this.Layout!.Views[0]!;
    }

    Item(node: Node): Layout.Item
    {
        return this.Layout!.Items.find((item) => item.Id === node.Id)!;
    }

    /* Aims at the centre of a node's box, or of its track, offset by a local delta. */
    At(node: Node, part: "content" | "track" = "content", dx = 0, dy = 0, distance = 2): Pointer.Ray
    {
        const item = this.Item(node);
        const box = part === "track" ? item.Track! : item.Bounds;
        return Aim(this.View, { X: box.X + box.Width / 2 + dx,
            Y: box.Y + box.Height / 2 + dy }, distance);
    }
}

/**
 * The native world fake.
 *
 * @category Testing
 * @since 1.0.0
 */
class Native implements Interaction.World
{
    Players: Array<Player> = [];
    readonly Runs: Array<() => void> = [];
    readonly Dimensions = new Map<string, Dimension>([ [ World, new Dimension(World) ] ]);
    readonly beforeEvents = { playerInteractWithEntity: new Signal<Interaction.InteractEvent>() };
    readonly afterEvents = {
        itemStartUse: new Signal<Interaction.ItemUseEvent>(),
        itemReleaseUse: new Signal<Interaction.ItemUseEvent>(),
        itemStopUse: new Signal<Interaction.ItemUseEvent>(),
        itemCompleteUse: new Signal<Interaction.ItemUseEvent>(),
        playerLeave: new Signal<Interaction.LeaveEvent>(),
        playerDimensionChange: new Signal<Interaction.DimensionEvent>(),
        entityDie: new Signal<Interaction.DieEvent>()
    };

    readonly getAllPlayers = () => this.Players;
    readonly getDimension = (id: string) => this.Dimensions.get(id);
    get Home(): Dimension
    {
        return this.Dimensions.get(World)!;
    }

    Join(id: string, ray: Pointer.Ray): Player
    {
        const player = new Player(id, ray, this.Home);
        this.Players.push(player);
        return player;
    }

    Start(player: Player, item = Wand)
    {
        this.afterEvents.itemStartUse.Fire({ source: player,
            itemStack: { typeId: item } });
    }

    Release(player: Player, item = Wand)
    {
        this.afterEvents.itemReleaseUse.Fire({ source: player,
            itemStack: { typeId: item } });
    }

    Stop(player: Player, item = Wand)
    {
        this.afterEvents.itemStopUse.Fire({ source: player,
            itemStack: { typeId: item } });
    }

    /* Fires a native Use of an entity and lets the deferred routing run; returns the cancel flag. */
    async Use(player: Player, target: Interaction.Entity, beforeDispatch?: () => void): Promise<boolean>
    {
        const event = { player,
            target,
            cancel: false };
        this.beforeEvents.playerInteractWithEntity.Fire(event);
        beforeDispatch?.();
        await new Promise<void>((resolve) => setImmediate(resolve));
        for (const callback of this.Runs.splice(0))
        {
            callback();
        }

        return event.cancel;
    }
}

/**
 * Starts a manually stepped tracker and router over sources.
 *
 * @category Testing
 * @since 1.0.0
 */
function Setup(
    sources: Array<Pointer.Source> | (() => Array<Pointer.Source>),
    options: Partial<Interaction.Configuration> = {},
    pointer: Partial<Pointer.Configuration> = {}
)
{
    const native = new Native();
    const errors: Array<Error> = [];
    const read = typeof sources === "function" ? sources : () => sources;
    const tracker = Pointer.Start({
        World: native,
        System: { runInterval: () => 1,
            clearRun: () => undefined },
        Sources: read,
        Draw: () => undefined,
        Occlusion: false,
        HeldItem: (player) => (player as Player).Held,
        OnError: (error) => errors.push(error),
        ...pointer
    });
    const router = Interaction.Start({
        World: native,
        System: { run: (callback) => native.Runs.push(callback),
            clearRun: () => undefined },
        Pointer: tracker,
        Items: [ Wand ],
        HeldItem: (player) => (player as Player).Held,
        OnError: (error) => errors.push(error),
        ...options
    });
    return { Native: native,
        Tracker: tracker,
        Router: router,
        Errors: errors,
        Runs: native.Runs,
        Step: (count = 1) =>
        {
            for (let index = 0; index < count; index++)
            {
                tracker.Update();
            }
        } };
}

/**
 * Records callback invocations by name.
 *
 * @category Testing
 * @since 1.0.0
 */
function Spy()
{
    const calls: Array<{ Name: string;
        Event: Activation;
        Value?: unknown; }> = [];
    const named = (name: string) => (first: unknown, second?: unknown) =>
        calls.push(second === undefined
            ? { Name: name,
                Event: first as Activation }
            : { Name: name,
                Event: second as Activation,
                Value: first });
    return { Calls: calls,
        Names: () => calls.map((call) => call.Name),
        Props: {
            OnActivate: named("activate"),
            OnUseStart: named("useStart"),
            OnUseRelease: named("useRelease"),
            OnCancel: named("cancel"),
            OnChange: named("change"),
            OnScroll: named("scroll")
        } };
}

/**
 * Asserts two numbers agree within a small tolerance.
 *
 * @category Testing
 * @since 1.0.0
 */
function Near(actual: number, expected: number, epsilon = 1e-6): void
{
    assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not near ${expected}`);
}

test("the proxy type matches the Canvas interaction proxy entity", () =>
{
    const file = new URL("../../../Addon/BedformCanvas/Public/Widget.generated.ts", import.meta.url);
    const catalog = readFileSync(file, "utf8");
    assert.match(catalog, new RegExp(`"InteractionProxy": "${Interaction.ProxyType}"`, "u"));
});

test("proxies follow eligible hits within reach and are removed otherwise", () =>
{
    const button = N(Kind.Button, { Width: 32,
        Height: 16 }, [ T("Go") ]);
    const plate = N(Kind.Panel, { Width: 32,
        Height: 16,
        BackgroundColor: "#202020" });
    const source = new Source([ V([ N(Kind.Column, {}, [ button, plate ]) ]) ], [ "p" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(button));
    run.Step();
    const proxy = run.Router.Proxy("p") as Entity;
    assert.ok(proxy, "an eligible hit within reach gets a proxy");
    assert.equal(proxy.typeId, Interaction.ProxyType);
    const hit = run.Tracker.Get("p")!.Hit.Position;
    Near(Math.hypot(proxy.Location.x - hit.x, proxy.Location.y + Interaction.Defaults.ProxyHalfHeight - hit.y,
        proxy.Location.z - hit.z), Interaction.Defaults.ProxyInset);
    assert.ok(proxy.Location.z > hit.z, "the proxy sits in front of the surface, toward the eye");

    run.Step();
    assert.equal(proxy.Teleports, 0, "an unchanged hit does not move the proxy");
    p.Ray = source.At(button, "content", 4, 2);
    run.Step();
    assert.equal(proxy.Teleports, 1);
    assert.equal(run.Router.Proxy("p"), proxy);

    p.Ray = source.At(button, "content", 0, 0, 5);
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined, "beyond native reach there is no proxy");
    assert.equal(proxy.isValid, false);

    p.Ray = source.At(plate);
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined, "noninteractive surfaces get no proxy");

    p.Ray = source.At(button);
    p.Held = Wand;
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined, "registered gesture items keep their native use cycle");
    p.Held = undefined;
    run.Step();
    const second = run.Router.Proxy("p") as Entity;
    assert.ok(second && second !== proxy);
    second.isValid = false;
    run.Step();
    assert.ok(run.Router.Proxy("p") !== second, "an invalid proxy is replaced");

    run.Native.Players = [];
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined, "offline players lose their proxies");
    assert.ok(run.Native.Home.Spawned.every((entity) => !entity.isValid));
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("stationary coverage suppresses following proxies and preserves direct Use and gestures", () =>
{
    const spy = Spy();
    const button = N(Kind.Button, { Height: 16,
        Width: 32,
        ...spy.Props });
    const source = new Source([ V([ button ]) ], [ "p" ]);
    let anchored = false;
    const run = Setup([ source ], {
        FollowProxy: (state) => !anchored || state.Hit.Control?.Id !== button.Id
    });
    const p = run.Native.Join("p", source.At(button));
    try
    {
        run.Step();
        const previous = run.Router.Proxy("p")!;
        assert.ok(previous.isValid);
        anchored = true;
        run.Step();
        assert.equal(run.Router.Proxy("p"), undefined);
        assert.equal(previous.isValid, false);
        assert.equal(run.Router.Activate(p), true);
        assert.equal(spy.Calls[0].Event.TargetId, button.Id);
        p.Held = Wand;
        run.Native.Start(p);
        assert.equal(run.Router.Gesture("p")?.TargetId, button.Id);
        run.Native.Release(p);
        assert.equal(run.Router.Gesture("p"), undefined);
        p.Held = undefined;
        anchored = false;
        run.Step();
        assert.ok(run.Router.Proxy("p")?.isValid);
    }
    finally
    {
        run.Router.Dispose();
        run.Tracker.Dispose();
    }
});

test("proxy Use revalidates targeting, reach and access, suppresses native handling, never releases",
    async () =>
    {
        const spy = Spy();
        const controller = Access.CreateController({ MaxPlayers: 1 });
        const button = N(Kind.Button, { Width: 32,
            Height: 16,
            Access: controller,
            ...spy.Props }, [ T("Go") ]);
        const plate = N(Kind.Panel, { Width: 32,
            Height: 16,
            BackgroundColor: "#202020" });
        const source = new Source([ V([ N(Kind.Column, {}, [ button, plate ]) ]) ], [ "p", "q" ]);
        const run = Setup([ source ]);
        const events: Array<Interaction.Event> = [];
        run.Router.Subscribe((event) => events.push(event));
        const p = run.Native.Join("p", source.At(button, "content", -6, 0));
        const q = run.Native.Join("q", source.At(button, "content", 6, 0));
        run.Step();
        const proxy = run.Router.Proxy("p")!;
        assert.equal(run.Router.Proxy("q"), undefined, "access-denied players get no proxy");

        assert.equal(await run.Native.Use(p, proxy), true, "native handling of proxies is cancelled");
        assert.deepEqual(spy.Names(), [ "activate" ]);
        const event = spy.Calls[0]!.Event;
        assert.equal(event.Kind, "activate");
        assert.equal(event.TargetId, button.Id);
        assert.equal(event.ViewerId, "p");
        assert.equal(event.Part, "content");
        Near(event.Point!.X, source.Item(button).Bounds.X + 10);
        assert.ok(Object.isFrozen(event));
        assert.equal(events.length, 1);
        assert.equal(events[0]!.Source, source);
        assert.equal(events[0]!.Type, Kind.Button);
        assert.deepEqual(run.Router.Pressed(source, button.Id), [ "p" ],
            "activation shows brief pressed feedback");
        run.Step();
        assert.equal(run.Tracker.Get("p")!.Input.Use, true, "the pointer shows an observed Use");
        run.Step(Interaction.Defaults.PressTicks);
        assert.deepEqual(run.Router.Pressed(source, button.Id), []);
        assert.ok(!spy.Names().includes("useRelease"), "ordinary Use never fabricates a release");

        assert.equal(await run.Native.Use(q, proxy), true);
        assert.deepEqual(spy.Names(), [ "activate" ],
            "another player's Use of the proxy is revalidated and denied");
        assert.equal(run.Router.Activate(q), false);

        p.Ray = source.At(plate);
        assert.equal(await run.Native.Use(p, proxy), true);
        assert.deepEqual(spy.Names(), [ "activate" ],
            "a stale proxy cannot activate what the player no longer aims at");

        p.Ray = source.At(button, "content", -6, 0, 5);
        run.Step();
        assert.equal(run.Router.Activate(p), false, "ordinary Use respects native entity reach");
        assert.equal(run.Router.Activate(p), false);

        p.Ray = source.At(button, "content", -6, 0);
        run.Step();
        const stale = new Entity("stale", Interaction.ProxyType, { x: 0,
            y: 0,
            z: 0 });
        assert.equal(await run.Native.Use(p, stale), true);
        assert.equal(spy.Names().length, 1, "an untracked proxy cannot route a Use");
        assert.equal(stale.isValid, false, "untracked proxies are removed after use");

        const other = new Entity("other", "minecraft:pig", { x: 0,
            y: 0,
            z: 0 });
        assert.equal(await run.Native.Use(p, other), false, "other entities keep native handling");
        p.Held = Wand;
        assert.equal(await run.Native.Use(p, run.Router.Proxy("p") ?? stale), false,
            "a registered gesture item is not intercepted by proxies");
        assert.equal(spy.Names().length, 1);
        run.Router.Dispose();
        run.Tracker.Dispose();
    });

test("stationary Use captures the widget and local point independently of sampled hover", async () =>
{
    const spy = Spy();
    const seat = Access.CreateController({ MaxPlayers: 1 });
    const governed = N(Kind.Button, { Width: 32,
        Height: 16,
        Access: seat,
        ...spy.Props });
    const open = N(Kind.Button, { Width: 32,
        Height: 16,
        ...spy.Props });
    const source = new Source([ V([ N(Kind.Row, { Gap: 8 }, [ governed, open ]) ]) ], [ "p", "q" ]);
    const run = Setup([ source ], {
        Proxies: false,
        ResolveTarget: (entity) => entity.typeId !== "test:anchor" ? undefined : {
            Source: source,
            Items: new Set(entity.id === "cell" ? [ governed.Id ] : [ governed.Id, open.Id ])
        }
    });
    const panel = new Entity("panel", "test:anchor", source.At(governed).Origin);
    const cell = new Entity("cell", "test:anchor", panel.Location);
    const outside = Aim(source.View, { X: 500,
        Y: 500 });
    const p = run.Native.Join("p", outside);
    const q = run.Native.Join("q", outside);
    run.Step();
    p.Ray = source.At(governed, "content", -5);
    q.Ray = source.At(governed);
    assert.equal(run.Tracker.Probe(p)?.Denial, "access",
        "the gesture probe still requires sampled admission");

    await Promise.all([
        run.Native.Use(p, panel, () =>
        {
            assert.deepEqual(spy.Names(), [], "the read-only event never dispatches callbacks");
            p.Ray = source.At(open);
        }),
        run.Native.Use(q, panel)
    ]);
    assert.deepEqual(spy.Names(), [ "activate" ], "the first Use reserves the seat before the next Use");
    assert.equal(spy.Calls[0]!.Event.TargetId, governed.Id);
    Near(spy.Calls[0]!.Event.Point!.X, source.Item(governed).Bounds.X + 11);
    assert.deepEqual(seat.Admitted, [ "p" ]);
    assert.equal(run.Tracker.Get("p"), undefined, "admission leaves sampled hover alone");
    assert.deepEqual(run.Router.Pressed(source, governed.Id), [ "p" ]);
    run.Step();
    assert.equal(run.Tracker.Get("p")?.Hit.Control?.Id, open.Id);
    assert.equal(run.Tracker.Get("p")?.Input.Use, false, "press feedback stays on the captured control");
    assert.deepEqual(seat.Admitted, [ "q" ], "the next sample admits the viewer who stayed on target");

    assert.equal(await run.Native.Use(p, cell), true);
    assert.deepEqual(spy.Names(), [ "activate" ], "a cell cannot route its neighbour");
    p.Ray = outside;
    run.Step();
    p.Ray = source.At(open);
    assert.equal(await run.Native.Use(p, panel), true);
    assert.equal(spy.Calls[1]!.Event.TargetId, open.Id, "the first ungoverned Use also works");
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("stationary Use revalidates current target, viewer, world and item before dispatch", async () =>
{
    const spy = Spy();
    const seat = Access.CreateController();
    const button = N(Kind.Button, { Width: 32,
        Height: 16,
        Access: seat,
        RequiredItem: "test:key",
        ...spy.Props });
    const scroll = N(Kind.ScrollView, { Width: 50,
        Height: 20 }, [ button ]);
    const source = new Source([ V([ scroll ]) ], [ "p" ]);
    let blocked = false;
    let stale = false;
    const run = Setup([ source ], {
        Proxies: false,
        ResolveTarget: (entity) => entity.typeId !== "test:anchor" ? undefined : stale ? null : {
            Source: source,
            Items: new Set([ button.Id ])
        }
    }, { Occlusion: () => blocked ? 1 : undefined });
    const original = button.Props;
    const p = run.Native.Join("p", source.At(button));
    const anchor = new Entity("panel", "test:anchor", p.Ray.Origin);
    const denied = async (change: () => void, reason: string) =>
    {
        assert.equal(await run.Native.Use(p, anchor, change), true);
        assert.deepEqual(spy.Names(), [], reason);
        assert.deepEqual(seat.Admitted, [], "a rejected Use does not reserve a seat");
        anchor.isValid = true;
        stale = blocked = false;
        p.Held = "test:key";
        Mutable(button).Props = original;
        Mutable(scroll).Children = [ button ];
        source.Audience = [ "p" ];
        source.Recompute();
        p.Ray = source.At(button);
    };

    await denied(() => undefined, "the required item must be held at capture");
    const outsider = run.Native.Join("q", p.Ray);
    outsider.Held = "test:key";
    assert.equal(await run.Native.Use(outsider, anchor), true);
    assert.deepEqual(spy.Names(), [], "a viewer outside the audience cannot capture the control");
    await denied(() =>
    {
        p.Held = undefined;
    }, "the required item must still be held at dispatch");
    await denied(() =>
    {
        Mutable(button).Props = { ...original,
            Disabled: true };
        source.Recompute();
    }, "disabled since capture");
    await denied(() =>
    {
        Mutable(button).Props = { ...original,
            Visible: false };
        source.Recompute();
    }, "hidden since capture");
    await denied(() =>
    {
        Mutable(scroll).Children = [];
        source.Recompute();
    }, "removed since capture");
    await denied(() =>
    {
        Mutable(scroll).Children = [ N(Kind.Panel, { Width: 32,
            Height: 60 }), button ];
        source.Recompute();
    }, "clipped out since capture");
    await denied(() =>
    {
        source.Audience = [];
    }, "audience lost since capture");
    await denied(() =>
    {
        blocked = true;
    }, "occluded since capture");
    await denied(() =>
    {
        p.Ray = source.At(button, "content", 0, 0, 4);
    }, "out of native reach since capture");
    await denied(() =>
    {
        anchor.isValid = false;
    }, "invalid native actor");
    await denied(() =>
    {
        stale = true;
    }, "unregistered native actor");
    await denied(() =>
    {
        seat.LockTo("q");
    }, "staged lock since capture");
    seat.Unlock();
    assert.equal(await run.Native.Use(p, anchor), true);
    assert.deepEqual(spy.Names(), [ "activate" ]);
    p.Held = Wand;
    assert.equal(await run.Native.Use(p, anchor), false, "the gesture item owns this action");
    assert.deepEqual(spy.Names(), [ "activate" ]);
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("controls need no item by default; control and ancestor RequiredItem restrict reactively", () =>
{
    const spy = Spy();
    const open = N(Kind.Button, { Width: 32,
        Height: 16,
        ...spy.Props }, [ T("Open") ]);
    const keyed = N(Kind.Button, { Width: 32,
        Height: 16,
        ...spy.Props }, [ T("Keyed") ]);
    const scope = N(Kind.InputScope, { RequiredItem: "test:key" }, [ keyed ]);
    const source = new Source([ V([ N(Kind.Column, {}, [ open, scope ]) ]) ], [ "p" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(open));
    run.Step();
    assert.equal(run.Router.Activate(p), true, "an empty hand activates an unrestricted control");

    p.Ray = source.At(keyed);
    run.Step();
    assert.equal(run.Tracker.Get("p")!.Denial, "item");
    assert.equal(run.Router.Proxy("p"), undefined);
    assert.equal(run.Router.Activate(p), false, "an ancestor requirement restricts its descendants");
    p.Held = "test:key";
    run.Step();
    assert.ok(run.Router.Proxy("p"));
    assert.equal(run.Router.Activate(p), true);

    Mutable(scope).Props = { RequiredItem: "test:card" };
    source.Recompute();
    assert.equal(run.Router.Activate(p), false, "a changed requirement applies on the next activation");
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined);
    p.Held = "test:card";
    assert.equal(run.Router.Activate(p), true);

    Mutable(keyed).Props = { ...keyed.Props,
        RequiredItem: "test:key" };
    source.Recompute();
    assert.equal(run.Router.Activate(p), false, "control and ancestor requirements both apply");
    Mutable(keyed).Props = { ...keyed.Props,
        RequiredItem: "test:card" };
    source.Recompute();
    assert.equal(run.Router.Activate(p), true);
    assert.equal(spy.Names().filter((name) => name === "activate").length, 4);
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("both Button appearances honor ancestor access and keep active gestures across styling changes", () =>
{
    const spy = Spy();
    const controller = Access.CreateController({ MaxPlayers: 1 });
    const button = N(Kind.Button, { Width: 32,
        Height: 16,
        appearance: "pause",
        ...spy.Props }, [ T("Continue") ]);
    const scope = N(Kind.InputScope, { Access: controller }, [ button ]);
    const source = new Source([ V([ scope ]) ], [ "p", "q" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(button));
    const q = run.Native.Join("q", source.At(button));
    const change = (appearance: "pause" | "raised", Disabled: boolean = false) =>
    {
        Mutable(button).Props = { ...button.Props,
            appearance,
            Disabled };
        source.Recompute();
        run.Step();
    };

    run.Step();
    assert.equal(run.Router.Activate(q), false);
    assert.equal(run.Router.Activate(p), true);
    assert.deepEqual(run.Router.Pressed(source, button.Id), [ "p" ]);
    change("raised");
    assert.deepEqual(run.Router.Pressed(source, button.Id), [ "p" ]);
    assert.equal(run.Tracker.Get("p")?.Hit.Control?.Id, button.Id);
    assert.equal(run.Router.Activate(q), false);
    assert.equal(run.Router.Activate(p), true);
    assert.deepEqual(spy.Names(), [ "activate", "activate" ]);
    assert.deepEqual(spy.Calls[0]!.Event, spy.Calls[1]!.Event);

    p.Held = Wand;
    run.Step();
    run.Native.Start(p);
    const gesture = run.Router.Gesture("p");
    assert.ok(gesture);
    change("pause");
    assert.deepEqual(run.Router.Gesture("p"), gesture);
    run.Native.Release(p);
    assert.deepEqual(spy.Names().slice(-3), [ "useStart", "useRelease", "activate" ]);
    for (const appearance of [ "pause", "raised" ] as const)
    {
        change(appearance, true);
        assert.equal(run.Tracker.Get("p")?.Denial, "disabled");
        assert.equal(run.Router.Proxy("p"), undefined);
        assert.equal(run.Router.Activate(p), false);
    }

    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("tabs route recipe toggles and documentation/close actions under frame policies", () =>
{
    const calls: Array<string> = [];
    let recipesOpen = false;
    const recipe = N(Kind.TabButton, { Width: 20,
        Height: 16,
        Selected: false,
        appearance: "recipe",
        OnActivate: () =>
        {
            recipesOpen = !recipesOpen;
            calls.push("recipe");
        } }, [ T("R") ]);
    const documentation = N(Kind.TabButton, { Width: 20,
        Height: 16,
        Disabled: true,
        appearance: "subtle",
        OnActivate: () => calls.push("documentation") }, [ T("?") ]);
    const close = N(Kind.TabButton, { Width: 20,
        Height: 16,
        appearance: "subtle",
        OnActivate: () => calls.push("close") }, [ T("X") ]);
    const tabs = N(Kind.Tabs, { Gap: 4 }, [ recipe, documentation, close ]);
    const frame = N(Kind.FramedPanel, { Position: "absolute",
        Y: 20,
        Width: 100,
        Height: 60,
        BackgroundColor: "#313131" }, [ tabs ]);
    const source = new Source([ V([ frame ]) ], [ "p", "q" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(recipe));
    const select = (): void =>
    {
        Mutable(recipe).Props = { ...recipe.Props,
            Selected: recipesOpen };
        source.Recompute();
        run.Step();
    };

    run.Step();
    assert.equal(run.Router.Activate(p), true);
    select();
    assert.equal(source.Item(recipe).Props.Selected, true, "the caller selects the recipe tab");

    p.Ray = source.At(documentation);
    run.Step();
    assert.equal(run.Tracker.Get("p")!.Denial, "disabled");
    assert.equal(run.Router.Proxy("p"), undefined);
    assert.equal(run.Router.Activate(p), false, "a disabled action never activates");

    p.Ray = source.At(close);
    run.Step();
    assert.equal(run.Router.Activate(p), true);
    assert.deepEqual(calls, [ "recipe", "close" ]);
    assert.equal(source.Item(recipe).Props.Selected, true, "an action leaves selection to the caller");
    assert.equal(source.Item(close).Props.Selected, undefined, "an action tab never becomes selected");
    assert.equal(source.Item(close).Hidden, false, "activation does not dispose the frame");

    p.Ray = source.At(tabs, "content", -12, -4);
    run.Step();
    assert.equal(run.Tracker.Get("p")?.Hit.Control, undefined, "gaps between tabs are not controls");

    Mutable(frame).Props = { ...frame.Props,
        RequiredItem: "test:key" };
    source.Recompute();
    p.Ray = source.At(close);
    run.Step();
    assert.equal(run.Tracker.Get("p")!.Denial, "item", "frame item requirements govern tabs");
    assert.equal(run.Router.Activate(p), false);
    p.Held = "test:key";
    Mutable(frame).Props = { ...frame.Props,
        RequiredItem: "test:key",
        Access: { LockedTo: "p" } };
    source.Recompute();
    run.Step();
    assert.equal(run.Router.Activate(p), true);
    const q = run.Native.Join("q", source.At(close));
    q.Held = "test:key";
    run.Step();
    assert.equal(run.Tracker.Get("q")!.Denial, "access", "frame access policies govern tabs");
    assert.equal(run.Router.Activate(q), false);

    Mutable(frame).Props = { ...frame.Props,
        Width: 50 };
    source.Recompute();
    run.Step();
    assert.ok(source.Item(close).Hidden);
    assert.equal(run.Router.Proxy("p"), undefined, "a hidden strip has no interaction proxy");
    assert.equal(run.Router.Activate(p), false, "a hidden strip has no hit targets");
    assert.deepEqual(calls, [ "recipe", "close", "close" ]);
    assert.deepEqual(run.Errors, []);
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("toggles, sliders and ScrollView tracks respond to activation", () =>
{
    const spy = Spy();
    const toggle = N(Kind.Toggle, { Width: 32,
        Height: 16,
        Checked: false,
        ...spy.Props }, [ T("On") ]);
    const slider = N(Kind.Slider, { Width: 100,
        Height: 10,
        Value: 0,
        Min: 0,
        Max: 10,
        ...spy.Props });
    const scroll = N(Kind.ScrollView, { Width: 40,
        Height: 20,
        ...spy.Props }, [ N(Kind.Panel, { Width: 30,
        Height: 60,
        BackgroundColor: "#303030" }) ]);
    const source = new Source([ V([ N(Kind.Column, {}, [ toggle, slider, scroll ]) ]) ],
        [ "p" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(toggle));
    const activate = (ray: Pointer.Ray) =>
    {
        p.Ray = ray;
        run.Step();
        spy.Calls.length = 0;
        assert.equal(run.Router.Activate(p), true);
        return spy.Calls.map((call) => ({ ...call }));
    };

    const toggled = activate(source.At(toggle));
    assert.deepEqual(toggled.map((call) => call.Name), [ "activate", "change" ]);
    assert.equal(toggled[1]!.Value, true, "a toggle inverts its controlled value");
    Mutable(toggle).Props = { ...toggle.Props,
        Checked: true };
    source.Recompute();
    assert.equal(activate(source.At(toggle))[1]!.Value, false);

    const item = source.Item(slider);
    const set = activate(source.At(slider, "content", -25, 0));
    assert.deepEqual(set.map((call) => call.Name), [ "activate", "change" ]);
    Near(set[1]!.Value as number, Interaction.SliderValue(item, set[1]!.Event.Point!)!);
    Near(set[1]!.Value as number, 10 * (item.Bounds.Width / 2 - 25 - (item.Content.X - item.Bounds.X)) /
        item.Content.Width, 1e-6);

    const scrolled = activate(source.At(scroll, "track", 0, 5));
    assert.deepEqual(scrolled.map((call) => call.Name), [ "activate", "scroll" ]);
    const range = source.Item(scroll).ScrollRange!;
    assert.equal(range.Y, 40);
    const offset = scrolled[1]!.Value as LocalPoint;
    assert.equal(offset.X, 0);
    Near(offset.Y, 40 * (15 - 4) / (20 - 8));
    assert.equal(scrolled[0]!.Event.Part, "track");
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("registered items drive the gesture lifecycle: start, drag, release and activation on release", () =>
{
    const spy = Spy();
    const slider = N(Kind.Slider, { Width: 100,
        Height: 10,
        Value: 0,
        Min: 0,
        Max: 10,
        ...spy.Props });
    const button = N(Kind.Button, { Width: 32,
        Height: 16,
        ...spy.Props }, [ T("Hold") ]);
    const plate = N(Kind.Panel, { Width: 32,
        Height: 16,
        BackgroundColor: "#202020" });
    const source = new Source([ V([ N(Kind.Column, {}, [ slider, button, plate ]) ]) ], [ "p" ]);
    const run = Setup([ source ], { Items: [] });
    const p = run.Native.Join("p", source.At(slider, "content", -40, 0));
    p.Held = Wand;
    run.Step();
    run.Native.Start(p);
    assert.equal(run.Router.Gesture("p"), undefined, "unregistered items start no gesture");
    const unregister = run.Router.Register(Wand);
    assert.equal(run.Router.Registered(Wand), true);

    run.Native.Start(p);
    const gesture = run.Router.Gesture("p")!;
    assert.equal(gesture.TargetId, slider.Id);
    assert.equal(gesture.Item, Wand);
    assert.deepEqual(spy.Names(), [ "useStart", "change" ]);
    assert.equal(spy.Calls[0]!.Event.Item, Wand);
    const start = spy.Calls[1]!.Value as number;
    assert.deepEqual(run.Router.Pressed(source, slider.Id), [ "p" ], "a held gesture shows pressed feedback");

    p.Ray = source.At(slider, "content", 20, 0);
    run.Step();
    assert.deepEqual(spy.Names(), [ "useStart", "change", "change" ]);
    assert.ok((spy.Calls[2]!.Value as number) > start, "the drag follows the ray");
    assert.equal(spy.Calls[2]!.Event.Kind, "useStart");
    run.Step();
    assert.equal(spy.Calls.length, 3, "unchanged values are not repeated");

    const along = spy.Calls[2]!.Event.Point!;
    p.Ray = Aim(source.View, { X: along.X,
        Y: along.Y + 30 });
    run.Step();
    assert.equal(spy.Calls.length, 3, "an off-axis aim over another surface keeps the same value");
    p.Ray = Aim(source.View, { X: 400,
        Y: 2 });
    run.Step();
    assert.equal(spy.Calls.at(-1)!.Value, 10, "dragging past the end clamps to Max");
    run.Native.Release(p);
    assert.deepEqual(spy.Names().slice(-1), [ "useRelease" ]);
    assert.equal(run.Router.Gesture("p"), undefined);
    assert.ok(!spy.Names().includes("activate"), "a slider release does not activate");
    assert.ok(!spy.Names().includes("cancel"));

    spy.Calls.length = 0;
    p.Ray = source.At(button);
    run.Step();
    run.Native.Start(p);
    assert.deepEqual(spy.Names(), [ "useStart" ]);
    run.Native.Release(p);
    assert.deepEqual(spy.Names(), [ "useStart", "useRelease", "activate" ],
        "release over the control activates");

    spy.Calls.length = 0;
    run.Native.Start(p);
    p.Ray = source.At(plate);
    run.Step();
    run.Native.Release(p);
    assert.deepEqual(spy.Names(), [ "useStart", "useRelease" ], "release elsewhere only releases");

    spy.Calls.length = 0;
    p.Ray = source.At(button);
    run.Step(Interaction.Defaults.PressTicks);
    run.Native.Start(p);
    assert.deepEqual(run.Router.Pressed(source, button.Id), [ "p" ]);
    run.Native.Stop(p);
    assert.deepEqual(run.Router.Pressed(source, button.Id), [], "a stopping gesture no longer shows pressed");
    run.Native.Release(p);
    assert.deepEqual(spy.Names(), [ "useStart", "useRelease", "activate" ],
        "a release following a stop within the grace period is a release");

    spy.Calls.length = 0;
    run.Native.Start(p);
    run.Native.Stop(p);
    run.Step();
    assert.ok(run.Router.Gesture("p"), "a stop waits for a matching release");
    run.Step();
    assert.deepEqual(spy.Names(), [ "useStart", "cancel" ], "an unmatched stop is a cancellation");
    assert.equal(spy.Calls[1]!.Event.Reason, "stop");

    spy.Calls.length = 0;
    run.Native.Start(p);
    run.Native.afterEvents.itemCompleteUse.Fire({ source: p,
        itemStack: { typeId: Wand } });
    run.Step(2);
    assert.deepEqual(spy.Names(), [ "useStart", "cancel" ], "an ambiguous completion is a cancellation");

    spy.Calls.length = 0;
    run.Native.Release(p);
    assert.deepEqual(spy.Names(), [], "a release without a gesture is ignored");
    unregister();
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("every cancellation path ends the gesture with OnCancel and a reason, never a release", async () =>
{
    /* Builds a fresh slider gesture, applies a change, steps and returns the cancellation reasons. */
    const scenario = async (
        mutate: (context: {
            Run: ReturnType<typeof Setup>;
            Player: Player;
            Source: Source;
            Slider: Node;
            Wrapper: Node;
            Sources: Array<Pointer.Source>;
        }) => void | Promise<void>,
        step = true,
        props: Record<string, unknown> = {}
    ): Promise<Array<CancelReason | undefined>> =>
    {
        const spy = Spy();
        const slider = N(Kind.Slider, { Width: 100,
            Height: 10,
            Value: 0,
            ...props,
            ...spy.Props });
        const wrapper = N(Kind.ScrollView, { Width: 120,
            Height: 30 }, [ slider ]);
        const source = new Source([ V([ wrapper ]) ], [ "p" ]);
        const sources: Array<Pointer.Source> = [ source ];
        const run = Setup(() => sources);
        const player = run.Native.Join("p", source.At(slider));
        player.Held = Wand;
        run.Step();
        run.Native.Start(player);
        assert.ok(run.Router.Gesture("p"), "the gesture starts");
        await mutate({ Run: run,
            Player: player,
            Source: source,
            Slider: slider,
            Wrapper: wrapper,
            Sources: sources });
        if (step)
        {
            run.Step();
        }

        assert.equal(run.Router.Gesture("p"), undefined, "the gesture ended");
        assert.ok(!spy.Names().includes("useRelease"));
        const reasons = spy.Calls.filter((call) => call.Name === "cancel").map((call) => call.Event.Reason);
        assert.equal(reasons.length, 1, `exactly one cancellation: ${reasons.join(", ")}`);
        assert.equal(spy.Calls.at(-1)!.Event.Kind, "cancel");
        if (!run.Router.Disposed)
        {
            run.Router.Dispose();
        }

        run.Tracker.Dispose();
        return reasons;
    };

    assert.deepEqual(await scenario(({ Player: p }) =>
    {
        p.Held = "test:other";
    }), [ "item" ]);
    assert.deepEqual(await scenario(({ Source: s, Slider: slider }) =>
    {
        Mutable(slider).Props = { ...slider.Props,
            RequiredItem: "test:key" };
        s.Recompute();
    }), [ "requirement" ]);
    assert.deepEqual(await scenario(({ Source: s, Slider: slider }) =>
    {
        Mutable(slider).Props = { ...slider.Props,
            Disabled: true };
        s.Recompute();
    }), [ "disabled" ]);
    assert.deepEqual(await scenario(({ Source: s, Slider: slider }) =>
    {
        Mutable(slider).Props = { ...slider.Props,
            Pointer: { MaxDistance: 1 } };
        s.Recompute();
    }), [ "distance" ]);
    assert.deepEqual(await scenario(({ Source: s, Slider: slider }) =>
    {
        Mutable(slider).Props = { ...slider.Props,
            Access: { LockedTo: "q" } };
        s.Recompute();
    }), [ "access" ]);
    assert.deepEqual(await scenario(({ Run: run, Player: p }) =>
    {
        run.Native.afterEvents.playerLeave.Fire({ playerId: p.id });
    }, false), [ "disconnect" ]);
    assert.deepEqual(await scenario(({ Run: run }) =>
    {
        run.Native.Players = [];
    }), [ "disconnect" ]);
    assert.deepEqual(await scenario(({ Player: p }) =>
    {
        p.isValid = false;
    }), [ "disconnect" ]);
    assert.deepEqual(await scenario(({ Run: run, Player: p }) =>
    {
        run.Native.afterEvents.playerDimensionChange.Fire({ player: p });
    }, false), [ "dimension" ]);
    assert.deepEqual(await scenario(({ Player: p }) =>
    {
        p.dimension = new Dimension("test:elsewhere");
    }), [ "dimension" ]);
    assert.deepEqual(await scenario(({ Run: run, Player: p }) =>
    {
        run.Native.afterEvents.entityDie.Fire({ deadEntity: { id: p.id,
            typeId: "minecraft:player" } });
    }, false), [ "death" ]);
    assert.deepEqual(await scenario(({ Sources: sources }) =>
    {
        sources.length = 0;
    }), [ "removed" ], "unmounting the root");
    assert.deepEqual(await scenario(({ Source: s }) =>
    {
        s.Layout = undefined;
    }), [ "removed" ], "a root without a committed layout");
    assert.deepEqual(await scenario(({ Source: s, Wrapper: wrapper }) =>
    {
        Mutable(wrapper).Children = [];
        s.Recompute();
    }), [ "removed" ], "unmounting the control");
    assert.deepEqual(await scenario(({ Source: s, Slider: slider }) =>
    {
        Mutable(slider).Props = { ...slider.Props,
            Visible: false };
        s.Recompute();
    }), [ "removed" ], "hiding the control");
    assert.deepEqual(await scenario(({ Source: source, Wrapper: wrapper }) =>
    {
        const page = N(Kind.NavigationPage, {
            [InternalProp.PageMotion]: { Phase: "incoming",
                Timing: { Duration: 5,
                    Offset: 0 } }
        }, [ wrapper ]);
        source.Nodes.splice(0, 1, V([ N(Kind.NavigationOutlet, {}, [ page ]) ]));
        source.Recompute();
        assert.ok(source.Item(wrapper).Motion);
    }), [ "removed" ], "suspending a page during navigation");
    assert.deepEqual(await scenario(({ Source: s, Wrapper: wrapper }) =>
    {
        Mutable(wrapper).Children = [ N(Kind.Panel, { Width: 100,
            Height: 200 }), ...wrapper.Children ];
        s.Recompute();
    }), [ "removed" ], "scrolling or reflow clipping the control out of its viewport");
    assert.deepEqual(await scenario(({ Source: s }) =>
    {
        s.Audience = [];
    }), [ "audience" ]);
    assert.deepEqual(await scenario(({ Run: run, Player: p, Source: s }) =>
    {
        p.Ray = Aim(s.View, { X: 500,
            Y: 500 });
        run.Native.Start(p);
    }, false), [ "replaced" ]);
    assert.deepEqual(await scenario(({ Run: run, Player: p }) =>
    {
        run.Native.Start(p, "test:sword");
    }, false), [ "replaced" ], "starting an unregistered item's use");
    assert.deepEqual(await scenario(({ Run: run, Player: p }) =>
    {
        run.Native.Release(p, "test:sword");
    }, false), [ "item" ], "releasing another item");
    assert.deepEqual(await scenario(({ Run: run }) =>
    {
        run.Router.Dispose();
    }, false), [ "disposed" ]);
});

test("track gestures keep the hover scrollbar, follow the drag and cancel when their mode changes", () =>
{
    const spy = Spy();
    const scroll = N(Kind.ScrollView, { Width: 40,
        Height: 20,
        scrollbarVisibility: "hover",
        ...spy.Props }, [ N(Kind.Panel, { Width: 30,
        Height: 60,
        BackgroundColor: "#303030" }) ]);
    const plate = N(Kind.Panel, { Width: 40,
        Height: 16,
        BackgroundColor: "#202020" });
    const source = new Source([ V([ N(Kind.Column, {}, [ scroll, plate ]) ]) ], [ "p" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(scroll, "track", 0, -10));
    p.Held = Wand;
    run.Step();
    const item = () => source.Item(scroll);
    assert.equal(run.Tracker.ScrollbarVisible("p", source, item()), true);
    run.Native.Start(p);
    assert.equal(run.Router.Gesture("p")!.Part, "track");
    assert.deepEqual(spy.Names(), [ "useStart", "scroll" ]);
    assert.equal((spy.Calls[1]!.Value as LocalPoint).Y, 0);

    p.Ray = source.At(plate, "content", 0, 4);
    run.Step();
    assert.equal(run.Tracker.ScrollbarVisible("p", source, item()), true,
        "the hover scrollbar stays shown during its gesture");
    assert.equal((spy.Calls.at(-1)!.Value as LocalPoint).Y, 40,
        "the drag maps past the track's end to the range");
    run.Native.Release(p);
    assert.equal(spy.Names().at(-1), "useRelease");
    assert.equal(run.Tracker.ScrollbarVisible("p", source, item()), false,
        "release drops the retained scrollbar");

    p.Ray = source.At(scroll, "track");
    run.Step();
    run.Native.Start(p);
    Mutable(scroll).Props = { ...scroll.Props,
        scrollbarVisibility: "hidden" };
    source.Recompute();
    run.Step();
    assert.equal(spy.Calls.at(-1)!.Event.Reason, "removed", "losing the track cancels its gesture");
    assert.equal(run.Tracker.ScrollbarVisible("p", source, item()), false);
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("horizontal arrows activate once and thumb dragging preserves an off-center grab", () =>
{
    const spy = Spy();
    const scroll = N(Kind.ScrollView, { Arrows: true,
        Height: 20,
        Orientation: "horizontal",
        ScrollX: 20,
        Width: 48,
        ...spy.Props }, [ N(Kind.Panel, { Width: 128,
        Height: 15 }) ]);
    const source = new Source([ V([ scroll ]) ], [ "p" ]);
    const run = Setup([ source ]);
    const at = (x: number) => source.At(scroll, "track", x - 24);
    const p = run.Native.Join("p", at(2));
    const last = () => (spy.Calls.filter((call) => call.Name === "scroll").at(-1)!.Value as LocalPoint).X;
    run.Step();
    assert.equal(run.Router.Activate(p), true);
    assert.equal(last(), 4);
    assert.ok(!spy.Names().includes("useRelease"));

    p.Ray = at(46);
    p.Held = Wand;
    run.Step();
    run.Native.Start(p);
    assert.equal(last(), 36);
    const afterArrow = spy.Names().length;
    p.Ray = at(20);
    run.Step();
    assert.equal(spy.Names().length, afterArrow);
    run.Native.Release(p);

    const bar = source.Item(scroll).Scrollbar!;
    const x = bar.Thumb.X + 2;
    p.Ray = at(x);
    run.Step();
    run.Native.Start(p);
    assert.equal(last(), 20, "grabbing near the edge keeps the committed offset");
    p.Ray = at(x + 5);
    run.Step();
    Near(last(), 20 + 80 * 5 / (bar.Rail.Width - bar.Thumb.Width));
    p.Ray = at(60);
    run.Step();
    assert.equal(last(), 80);
    run.Native.Release(p);
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("simultaneous slider input keeps per-player gestures and serializes shared changes", () =>
{
    let value = 0;
    const order: Array<string> = [];
    const slider = N(Kind.Slider, { Width: 100,
        Height: 10,
        Value: 0,
        Min: 0,
        Max: 100,
        OnChange: (next: number, event: Activation) =>
        {
            value = next;
            order.push(`${event.ViewerId}:${Math.round(next)}`);
        },
        OnUseRelease: (event: Activation) => order.push(`${event.ViewerId}:release`) });
    const source = new Source([ V([ slider ]) ], [ "p", "q" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(slider, "content", -30, 0));
    const q = run.Native.Join("q", source.At(slider, "content", 30, 0));
    p.Held = Wand;
    q.Held = Wand;
    run.Step();
    run.Native.Start(q);
    run.Native.Start(p);
    assert.equal(run.Router.Gestures().size, 2);
    assert.equal(run.Router.Gesture("p")!.TargetId, run.Router.Gesture("q")!.TargetId);
    assert.deepEqual([ ...run.Router.Pressed(source, slider.Id) ].sort(), [ "p", "q" ]);
    assert.deepEqual(order, [ "q:80", "p:20" ]);
    assert.equal(value, 20);

    p.Ray = source.At(slider, "content", -10, 0);
    q.Ray = source.At(slider, "content", 10, 0);
    run.Step();
    assert.deepEqual(order.slice(2), [ "q:60", "p:40" ], "changes follow gesture order within an update");
    assert.equal(value, 40, "the shared value is the last serialized change");

    run.Native.Release(q);
    q.Ray = source.At(slider, "content", 40, 0);
    p.Ray = source.At(slider, "content", 0, 0);
    run.Step();
    assert.deepEqual(order.slice(4), [ "q:release", "p:50" ],
        "one player's release leaves the other dragging");
    assert.equal(run.Router.Gesture("q"), undefined);
    assert.ok(run.Router.Gesture("p"));
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("lock changes cancel newly unauthorized gestures on the next update, aimed or not", () =>
{
    const cancels: Array<string> = [];
    const controller = Access.CreateController();
    const slider = N(Kind.Slider, { Width: 100,
        Height: 10,
        Value: 0,
        Access: controller,
        OnCancel: (event: Activation) => cancels.push(`${event.ViewerId}:${event.Reason}`) });
    const other = N(Kind.Slider, { Width: 100,
        Height: 10,
        Value: 0,
        Access: { Allows: (id: string) => allow.has(id) },
        OnCancel: (event: Activation) => cancels.push(`${event.ViewerId}:${event.Reason}`) });
    const plate = N(Kind.Panel, { Width: 100,
        Height: 16,
        BackgroundColor: "#202020" });
    const allow = new Set([ "p", "q", "r" ]);
    const source = new Source([ V([ N(Kind.Column, {}, [ slider, other, plate ]) ]) ], [ "p", "q", "r" ]);
    const run = Setup([ source ]);
    const p = run.Native.Join("p", source.At(slider, "content", -20, 0));
    const q = run.Native.Join("q", source.At(slider, "content", 20, 0));
    const r = run.Native.Join("r", source.At(other));
    for (const player of [ p, q, r ])
    {
        player.Held = Wand;
    }

    run.Step();
    run.Native.Start(p);
    run.Native.Start(q);
    run.Native.Start(r);
    assert.equal(run.Router.Gestures().size, 3);

    q.Ray = source.At(plate);
    run.Step();
    controller.LockTo("p");
    assert.equal(run.Router.Gestures().size, 3, "a lock waits for the next input update");
    run.Step();
    assert.deepEqual(cancels, [ "q:access" ],
        "a newly unauthorized player is cancelled even when aiming away");
    assert.ok(run.Router.Gesture("p"), "the locked player keeps its gesture");

    controller.Unlock();
    run.Step();
    q.Ray = source.At(slider);
    run.Step();
    run.Native.Start(q);
    assert.ok(run.Router.Gesture("q"), "unlocking admits a new gesture");
    controller.LockTo("p");
    run.Step();
    assert.deepEqual(cancels, [ "q:access", "q:access" ],
        "relocking cancels an aimed gesture through admission");

    allow.delete("r");
    run.Step();
    assert.deepEqual(cancels.slice(2), [ "r:access" ], "a rejecting predicate cancels too");
    assert.ok(run.Router.Gesture("p"));
    run.Router.Dispose();
    run.Tracker.Dispose();
});

test("router validation, registration counting, listeners, stale-proxy sweeps and disposal", async () =>
{
    const native = new Native();
    const tracker = Pointer.Start({
        World: native,
        System: { runInterval: () => 1,
            clearRun: () => undefined },
        Sources: () => [],
        Draw: () => undefined
    });
    const system = { run: () => 1,
        clearRun: () => undefined };
    assert.throws(() => Interaction.Start({ World: native,
        System: system } as unknown as Interaction.Configuration), TypeError);
    assert.throws(() => Interaction.Start({ World: native,
        System: system,
        Pointer: tracker,
        Reach: 0 }), TypeError);
    assert.throws(() => Interaction.Start({ World: native,
        System: system,
        Pointer: tracker,
        PressTicks: 1.5 }), TypeError);
    assert.throws(() => Interaction.Start({ World: native,
        System: system,
        Pointer: tracker,
        Items: [ "" ] }), TypeError);
    assert.throws(() => Interaction.Start({ World: native,
        System: system,
        Pointer: tracker,
        Proxies: {} as Interaction.ProxyBackend }), TypeError);
    tracker.Dispose();

    const button = N(Kind.Button, { Width: 32,
        Height: 16 }, [ T("Go") ]);
    const source = new Source([ V([ button ]) ], [ "p" ]);
    const spawned: Array<Entity> = [];
    const run = Setup([ source ], { Sweep: [ World ],
        Proxies: { Spawn: (_player, location) =>
        {
            const entity = new Entity(`custom${spawned.length}`, Interaction.ProxyType, location);
            spawned.push(entity);
            return entity;
        } } });
    const leftover = run.Native.Home.spawnEntity(Interaction.ProxyType, { x: 1,
        y: 2,
        z: 3 });
    const unrelated = run.Native.Home.spawnEntity("minecraft:pig", { x: 1,
        y: 2,
        z: 3 });
    assert.equal(run.Runs.length, 1, "the stale-proxy sweep is deferred");
    run.Runs.shift()!();
    assert.equal(leftover.isValid, false, "stale proxies from an earlier session are removed");
    assert.equal(unrelated.isValid, true);

    const p = run.Native.Join("p", source.At(button));
    run.Step();
    assert.equal(run.Router.Proxy("p"), spawned[0], "a proxy backend replaces native spawning");
    const kinds: Array<string> = [];
    const unsubscribe = run.Router.Subscribe((event) => kinds.push(event.Kind));
    assert.equal(await run.Native.Use(p, spawned[0]!), true);
    assert.deepEqual(kinds, [ "activate" ]);
    unsubscribe();
    assert.equal(run.Router.Activate(p), true);
    assert.deepEqual(kinds, [ "activate" ]);

    const first = run.Router.Register("test:extra");
    const second = run.Router.Register("test:extra");
    first();
    first();
    assert.equal(run.Router.Registered("test:extra"), true, "registration is reference counted");
    second();
    assert.equal(run.Router.Registered("test:extra"), false);
    assert.throws(() => run.Router.Register(""), TypeError);

    run.Router.Dispose();
    run.Router.Dispose();
    assert.equal(run.Router.Disposed, true);
    assert.equal(spawned[0]!.isValid, false, "disposal removes proxies");
    for (const signal of [ run.Native.beforeEvents.playerInteractWithEntity,
        ...Object.values(run.Native.afterEvents) ])
    {
        assert.equal(signal.Listeners.size, 0, "disposal unsubscribes every native event");
    }

    assert.throws(() => run.Router.Register(Wand), /disposed/u);
    assert.throws(() => run.Router.Activate(p), /disposed/u);
    assert.throws(() => run.Router.Subscribe(() => undefined), /disposed/u);
    run.Step();
    assert.equal(run.Router.Proxy("p"), undefined);
    assert.deepEqual(run.Errors, []);
    run.Tracker.Dispose();
});
