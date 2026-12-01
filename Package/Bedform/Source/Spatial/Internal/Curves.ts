/**
 * Per-root Canvas rigs, viewer-private previews and authoritative Edge endpoint selection.
 *
 * @module bedform/Spatial/Internal/Curves
 *
 * @file      Curves.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Access from "../Access.js";
import * as Canvas from "../../Canvas/Surface.js";
import * as Geometry from "./CurveGeometry.js";
import * as Guides from "./CurveGuides.js";
import * as Layout from "../Layout.js";
import * as Pointer from "../Pointer.js";
import { CurveCoordinates, CurveEntity, CurveProperty as Prop } from "../../Canvas/Public/Curve.js";
import type { EdgeProps, LocalPoint as Point, Vector } from "../ComponentTypes.js";
import type {
    Entity, World as NativeWorld, Player, PlayerInteractWithEntityBeforeEvent
} from "@minecraft/server";
import type { System, Viewer, World } from "../Renderer.js";
import { Kind } from "./ComponentKind.js";

const DefaultReach = 3;
const MaximumSpan = 64;

/**
 * A curve and the interaction plane anchored at its committed box origin.
 *
 * @category Model
 * @since 1.0.0
 */
interface Plan
{
    readonly Item: Layout.Item;
    readonly Plane: Layout.View;
    readonly Props: EdgeProps;
    readonly Thickness: number;
    readonly Arrow: number;
    readonly Reach: number;
    readonly DragBounds: Layout.Box;
    readonly Guides: ReadonlyArray<Guides.Guide>;
    readonly Cubic: Geometry.Cubic;
    readonly Tier: number;
}

/**
 * An owned Canvas entity and its last transmitted properties.
 *
 * @category Model
 * @since 1.0.0
 */
interface Rig
{
    readonly Actor: Entity;
    Position: Vector;
    readonly Sent: Map<string, boolean | number>;
}

/**
 * An active per-viewer edit and its prepared density.
 *
 * @category Model
 * @since 1.0.0
 */
interface Edit
{
    readonly Plan: Plan;
    readonly Tier: number;
}

/**
 * A validated Use target for the viewer's current camera ray.
 *
 * @category Model
 * @since 1.0.0
 */
interface Target
{
    readonly Plan: Plan;
    readonly Hit: Pointer.Intersection;
}

/**
 * Private rig ownership and input state for a single player session.
 *
 * @category Model
 * @since 1.0.0
 */
interface Session
{
    readonly Player: Player;
    readonly Rigs: Map<number, Rig>;
    Edit?: Edit;
    Proxy?: Entity;
    Pending?: number;
}

/**
 * A confirmed endpoint and the authored endpoint it supersedes.
 *
 * @category Model
 * @since 1.0.0
 */
interface Confirmed
{
    readonly Authored: Point;
    readonly Point: Point;
}

/**
 * The renderer's native curve lifetime for a spatial root.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
export interface Presentation
{
    readonly Update: (layout: Layout.Result | undefined, audience: Iterable<Viewer>) => void;
    readonly Dispose: () => void;
}

/**
 * Compares point values across immutable React commits.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Same(a: Point, b: Point): boolean
{
    return a.X === b.X && a.Y === b.Y;
}

/**
 * Treats Path and Edge as geometry leaves with a dedicated native renderer.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function IsCurve(type: string): boolean
{
    return type === Kind.Path || type === Kind.Edge;
}

/**
 * Resolves degree elevation, layout visibility and the settled segment tier.
 *
 * @category Constructor
 * @since 1.0.0
 */
function PlanOf(item: Layout.Item, view: Layout.View, end: Point, previous?: Plan): Plan | undefined
{
    const props = item.Props as unknown as EdgeProps;
    const thickness = props.Thickness ?? 2;
    const arrow = item.Type === Kind.Edge && props.Arrow !== false ? props.ArrowSize ?? thickness * 4 : 0;
    const showGuides = props.ShowControlPoints ?? item.Type === Kind.Path;
    const color = Canvas.Tint(props.Color);
    const { X, Y, Width, Height } = item.Bounds;
    const cubic = Geometry.Elevate(props.Points, end);
    const margin = Math.max(thickness / 2, arrow * 1.1, showGuides ? Math.max(1.5, thickness * 0.875) : 0);
    const extent = showGuides ? [ ...props.Points.slice(0, -1), end ] : cubic;
    if (!Layout.NativeModelVisible(item) || thickness <= 0 || color.alpha === 0 ||
        Math.max(Width, Height, margin, ...extent.flatMap((point: Point) =>
            [ Math.abs(point.X), Math.abs(point.Y) ])) >
            MaximumSpan * view.PixelsPerBlock ||
        (item.Clip && extent.some((point: Point) =>
            X + point.X - margin < item.Clip!.X || X + point.X + margin > item.Clip!.X + item.Clip!.Width ||
            Y + point.Y - margin < item.Clip!.Y || Y + point.Y + margin > item.Clip!.Y + item.Clip!.Height)))
    {
        return undefined;
    }

    const anchor = Layout.Project(view, item.Bounds, item.Depth);
    const clip = item.Clip;
    const left = clip ? Math.max(0, clip.X + margin - X) : 0;
    const top = clip ? Math.max(0, clip.Y + margin - Y) : 0;
    const right = clip ? Math.min(Width, clip.X + clip.Width - margin - X) : Width;
    const bottom = clip ? Math.min(Height, clip.Y + clip.Height - margin - Y) : Height;
    const plane = { ...view,
        Transform: { position: anchor,
            rotation: view.Transform.rotation } };
    const tier = Geometry.Tier([ cubic ], props.Points.length === 2, thickness,
        item.Type === Kind.Edge || props.Editing === true, previous?.Tier);
    return { Arrow: arrow,
        Cubic: cubic,
        DragBounds: { Height: bottom - top,
            Width: right - left,
            X: left,
            Y: top },
        Guides: showGuides ? Guides.Build(plane, props.Points, end, thickness, color) : [],
        Item: item,
        Plane: plane,
        Props: props,
        Reach: Math.min(DefaultReach, item.Pointer.MaxDistance ?? Infinity),
        Thickness: thickness,
        Tier: tier };
}

/**
 * Bounds endpoint travel and keeps an arrow within inherited native clipping.
 *
 * @category Predicate
 * @since 1.0.0
 */
function InContainer(plan: Plan, point: Point): boolean
{
    const { X, Y, Width, Height } = plan.DragBounds;
    return point.X >= X && point.X <= X + Width && point.Y >= Y && point.Y <= Y + Height;
}

/**
 * Checks if the current player can continue editing without requiring the ray to remain on the plane.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Available(player: Player, plan: Plan, eye: Vector, held: string | undefined): boolean
{
    if (!plan.Arrow || plan.DragBounds.Width <= 0 || plan.DragBounds.Height <= 0 ||
        plan.Props.Disabled || !Layout.InputAvailable(plan.Item) ||
        plan.Item.Pointer.Enabled === false || plan.Plane.Dimension !== player.dimension.id ||
        plan.Item.RequiredItems.some((item: string) => item !== held))
    {
        return false;
    }

    const local = Layout.Unproject(plan.Plane, eye);
    const nearest = Layout.Project(plan.Plane, {
        X: Math.max(0, Math.min(plan.Item.Bounds.Width, local.X)),
        Y: Math.max(0, Math.min(plan.Item.Bounds.Height, local.Y))
    });
    return Math.hypot(eye.x - nearest.x, eye.y - nearest.y, eye.z - nearest.z) <= plan.Reach;
}

/**
 * Checks whether a committed layout change invalidates a pending press or active drag.
 *
 * @category Predicate
 * @since 1.0.0
 */
function SamePlan(a: Plan, b: Plan): boolean
{
    const first = a.Plane.Transform;
    const second = b.Plane.Transform;
    return a.Item.Id === b.Item.Id && a.Plane.Dimension === b.Plane.Dimension &&
        a.Plane.PixelsPerBlock === b.Plane.PixelsPerBlock &&
        first.position.x === second.position.x && first.position.y === second.position.y &&
        first.position.z === second.position.z && first.rotation.x === second.rotation.x &&
        first.rotation.y === second.rotation.y && first.rotation.z === second.rotation.z &&
        first.rotation.w === second.rotation.w && a.Item.Bounds.Width === b.Item.Bounds.Width &&
        a.Item.Bounds.Height === b.Item.Bounds.Height && a.Props.Points.length === b.Props.Points.length &&
        a.Cubic.every((point: Point, index: number) => Same(point, b.Cubic[index]!));
}

/**
 * Writes an actor pose and exposes visibility and camera input only to its owning viewer.
 *
 * @category Running
 * @since 1.0.0
 */
function Draw(session: Session, plan: Plan, edit?: Edit): void
{
    const position = plan.Plane.Transform.position;
    let rig = session.Rigs.get(plan.Item.Id);
    if (!rig?.Actor.isValid || rig.Actor.dimension.id !== plan.Plane.Dimension)
    {
        if (rig?.Actor.isValid)
        {
            rig.Actor.remove();
        }

        const actor = session.Player.dimension.spawnEntity(CurveEntity.Rig, position);
        rig = { Actor: actor,
            Position: position,
            Sent: new Map() };
        session.Rigs.set(plan.Item.Id, rig);
        actor.setRotation({ x: 0,
            y: 0 });
    }

    if (rig.Position.x !== position.x || rig.Position.y !== position.y || rig.Position.z !== position.z)
    {
        rig.Actor.teleport(position, { rotation: { x: 0,
            y: 0 } });
        rig.Position = position;
    }

    const send = (name: string, value: boolean | number): void =>
    {
        if (rig!.Sent.get(name) !== value)
        {
            if (name === Prop.Visible)
            {
                session.Player.setPropertyOverrideForEntity(rig!.Actor, name, value);
            }
            else
            {
                rig!.Actor.setProperty(name, value);
            }

            rig!.Sent.set(name, value);
        }
    };

    const scale = 1 / plan.Plane.PixelsPerBlock;
    const color = Canvas.Tint(plan.Props.Color);
    const rotation = Geometry.Angles(plan.Plane.Transform.rotation);
    for (const [ index, [ x, y ] ] of CurveCoordinates.entries())
    {
        send(x, plan.Cubic[index]!.X * scale);
        send(y, plan.Cubic[index]!.Y * scale);
    }

    const [ weight1, weight2 ] = Geometry.EndpointWeight[plan.Props.Points.length];
    const { X, Y, Width, Height } = plan.DragBounds;
    for (const [ name, value ] of [
        [ Prop.Alpha, color.alpha ], [ Prop.Arrow, plan.Arrow * scale ], [ Prop.Blue, color.blue ],
        [ Prop.Drag, !!edit ], [ Prop.Green, color.green ], [ Prop.Height, (Y + Height) * scale ],
        [ Prop.MinX, X * scale ], [ Prop.MinY, Y * scale ],
        [ Prop.Reach, plan.Reach ], [ Prop.Red, color.red ], [ Prop.RotateX, rotation.x ],
        [ Prop.RotateY, rotation.y ], [ Prop.RotateZ, rotation.z ],
        [ Prop.Thickness, plan.Thickness * scale ],
        [ Prop.Tier, edit?.Tier ?? plan.Tier ], [ Prop.Width, (X + Width) * scale ],
        [ Prop.Weight1, weight1 ], [ Prop.Weight2, weight2 ], [ Prop.Visible, true ]
    ] as const)
    {
        send(name, value);
    }
}

/**
 * Reconciles viewer-private Canvas entities and owns the ordinary Use before-event for this root.
 * All native work happens during renderer ticks or a deferred Use dispatch.
 *
 * @category Factory
 * @since 1.0.0
 */
export function Create(world: World, system: System, VariableMap: (new () => Canvas.Variables) | undefined,
    report: (error: unknown) => void): Presentation
{
    const signal = (world as Partial<Pick<NativeWorld, "beforeEvents">>).beforeEvents
        ?.playerInteractWithEntity;
    const createVariables = VariableMap ? (): Canvas.Variables => new VariableMap() : undefined;
    const sessions = new Map<string, Session>();
    const confirmed = new Map<number, Confirmed>();
    const admission = Access.CreateAdmission({ OnError: report });
    let plans = new Map<number, Plan>();
    let current: Layout.Result | undefined;
    let subscribed = false;
    let dirty = false;
    let disposed = false;

    const remove = (actor?: Entity): void =>
    {
        if (actor?.isValid)
        {
            actor.remove();
        }
    };

    const release = (session: Session): void =>
    {
        if (session.Pending !== undefined)
        {
            system.clearRun(session.Pending);
        }

        sessions.delete(session.Player.id);
        for (const actor of [ session.Proxy, ...Array.from(session.Rigs.values(), (rig: Rig) => rig.Actor) ])
        {
            try
            {
                remove(actor);
            }
            catch (error)
            {
                report(error);
            }
        }
    };

    const target = (session: Session): Target | undefined =>
    {
        const player = session.Player;
        const origin = player.getHeadLocation();
        const ray = { Direction: player.getViewDirection(),
            Origin: origin };
        const held = Pointer.HeldItem(player);
        const obstruction = Pointer.Obstruction(player, ray, DefaultReach) ?? Infinity;
        const edit = session.Edit;
        let nearest: Target | undefined;
        for (const plan of plans.values())
        {
            if ((edit && edit.Plan.Item.Id !== plan.Item.Id) || !Available(player, plan, origin, held) ||
                Array.from(sessions.values()).some((other: Session) =>
                    other !== session && other.Edit?.Plan.Item.Id === plan.Item.Id))
            {
                continue;
            }

            const hit = Pointer.Intersect(plan.Plane, ray, true);
            if (!hit || hit.Distance > Math.min(plan.Reach, obstruction) ||
                (nearest && (nearest.Hit.Distance < hit.Distance ||
                    nearest.Hit.Distance === hit.Distance && nearest.Plan.Item.Order > plan.Item.Order)))
            {
                continue;
            }

            if (edit ? InContainer(plan, hit.Point) :
                Geometry.OnArrow(hit.Point, plan.Cubic, plan.Arrow, 0.02 * plan.Plane.PixelsPerBlock))
            {
                nearest = { Hit: hit,
                    Plan: plan };
            }
        }

        return nearest;
    };

    const onUse = (event: PlayerInteractWithEntityBeforeEvent): void =>
    {
        if (event.target.typeId !== CurveEntity.Target || disposed)
        {
            return;
        }

        const viewerId = event.player.id;
        const session = sessions.get(viewerId);
        if (session?.Proxy?.id !== event.target.id)
        {
            return;
        }

        event.cancel = true;
        if (!session || session.Pending !== undefined)
        {
            return;
        }

        try
        {
            const picked = target(session);
            if (!picked || !admission.TryAdmit({ Policies: picked.Plan.Item.Access,
                ViewerId: viewerId }))
            {
                return;
            }

            const capturedEdit = session.Edit;
            session.Pending = system.run((): void =>
            {
                session.Pending = undefined;
                if (disposed || sessions.get(viewerId) !== session || !session.Player.isValid ||
                    session.Edit !== capturedEdit)
                {
                    return;
                }

                try
                {
                    const plan = plans.get(picked.Plan.Item.Id);
                    const player = session.Player;
                    if (!plan || !SamePlan(picked.Plan, plan) ||
                        !Available(player, plan, player.getHeadLocation(), Pointer.HeldItem(player)) ||
                        !admission.TryAdmit({ Policies: plan.Item.Access,
                            ViewerId: player.id }) ||
                        Array.from(sessions.values()).some((other: Session) =>
                            other !== session && other.Edit?.Plan.Item.Id === plan.Item.Id))
                    {
                        return;
                    }

                    if (session.Edit)
                    {
                        session.Edit = undefined;
                        const point = picked.Hit.Point;
                        if (InContainer(plan, point))
                        {
                            confirmed.set(plan.Item.Id, { Authored: plan.Props.Points.at(-1)!,
                                Point: point });
                            dirty = true;
                            plan.Props.OnEndpointChange?.(point, player.id);
                        }
                    }
                    else
                    {
                        const { X, Y, Width, Height } = plan.DragBounds;
                        const candidates = [ plan.Cubic, ...[ X, X + Width ].flatMap((x: number) =>
                            [ Y, Y + Height ].map((y: number) =>
                                Geometry.Elevate(plan.Props.Points, { X: x,
                                    Y: y }))) ];
                        const tier = Geometry.Tier(candidates, plan.Props.Points.length === 2, plan.Thickness,
                            true);
                        session.Edit = {
                            Plan: plan,
                            Tier: Math.max(plan.Tier, tier)
                        };
                    }
                }
                catch (error)
                {
                    report(error);
                }
            });
        }
        catch (error)
        {
            report(error);
        }
    };

    return {
        Dispose: (): void =>
        {
            disposed = true;
            if (subscribed)
            {
                signal!.unsubscribe(onUse);
            }

            for (const session of sessions.values())
            {
                release(session);
            }

            confirmed.clear();
            admission.Reset();
        },
        Update: (layout: Layout.Result | undefined, audience: Iterable<Viewer>): void =>
        {
            if (layout !== current || dirty)
            {
                const views = new Map(layout?.Views.map((view: Layout.View) => [ view.Id, view ] as const));
                const next = new Map<number, Plan>();
                const live = new Set<number>();
                for (const item of layout?.Items ?? [])
                {
                    const view = views.get(item.ViewId);
                    if (!IsCurve(item.Type) || !view)
                    {
                        continue;
                    }

                    live.add(item.Id);
                    const authored = (item.Props as unknown as EdgeProps).Points.at(-1)!;
                    const saved = confirmed.get(item.Id);
                    if (saved && !Same(authored, saved.Authored))
                    {
                        confirmed.delete(item.Id);
                    }

                    const end = confirmed.get(item.Id)?.Point ?? authored;
                    const plan = PlanOf(item, view, end, plans.get(item.Id));
                    if (plan)
                    {
                        next.set(item.Id, plan);
                    }
                }

                for (const id of confirmed.keys())
                {
                    if (!live.has(id))
                    {
                        confirmed.delete(id);
                    }
                }

                plans = next;
                current = layout;
                dirty = false;
            }

            const online = new Map(plans.size ? Array.from(audience, (viewer: Viewer) =>
                [ viewer.id, viewer ] as const) : []);
            for (const [ id, session ] of sessions)
            {
                if (online.get(id) !== session.Player)
                {
                    release(session);
                }
            }

            const canEdit = signal && Array.from(plans.values()).some((plan: Plan) =>
                plan.Arrow > 0 && !plan.Props.Disabled);
            if (canEdit && !subscribed)
            {
                signal.subscribe(onUse);
                subscribed = true;
            }
            else if (!canEdit && subscribed)
            {
                signal!.unsubscribe(onUse);
                subscribed = false;
            }

            const picks = new Map<Session, Target>();
            const requests: Array<Access.Request> = [];
            for (const [ id, viewer ] of online)
            {
                const player = viewer as Player;
                if (typeof player.setPropertyOverrideForEntity !== "function")
                {
                    continue;
                }

                let session = sessions.get(id);
                if (!session)
                {
                    session = { Player: player,
                        Rigs: new Map() };
                    sessions.set(id, session);
                }

                const editing = session.Edit && plans.get(session.Edit.Plan.Item.Id);
                if (session.Edit && (!editing || !SamePlan(editing, session.Edit.Plan) || player.isSneaking ||
                    !Available(player, editing, player.getHeadLocation(), Pointer.HeldItem(player))))
                {
                    session.Edit = undefined;
                }

                const picked = canEdit ? target(session) : undefined;
                if (picked)
                {
                    picks.set(session, picked);
                }

                const access = session.Edit ? editing : picked?.Plan;
                if (access)
                {
                    requests.push({ Policies: access.Item.Access,
                        ViewerId: id });
                }
            }

            const denied = admission.Admit(requests);
            for (const session of sessions.values())
            {
                const player = session.Player;
                const picked = denied.has(player.id) ? undefined : picks.get(session);
                if (denied.has(player.id))
                {
                    session.Edit = undefined;
                }

                for (const [ id, rig ] of session.Rigs)
                {
                    if (plans.get(id)?.Plane.Dimension !== player.dimension.id)
                    {
                        remove(rig.Actor);
                        session.Rigs.delete(id);
                    }
                }

                for (const [ id, plan ] of plans)
                {
                    if (plan.Plane.Dimension === player.dimension.id)
                    {
                        Draw(session, plan, session.Edit?.Plan.Item.Id === id ? session.Edit : undefined);
                        if (createVariables)
                        {
                            for (const guide of plan.Guides)
                            {
                                Canvas.Emit({ ...guide,
                                    CreateVariables: createVariables,
                                    Dimension: plan.Plane.Dimension,
                                    Viewers: [ player ] });
                            }
                        }
                    }
                }

                if (picked)
                {
                    const eye = player.getHeadLocation();
                    const { x, y, z } = picked.Hit.Position;
                    const inset = Math.min(0.08 / Math.max(picked.Hit.Distance, 0.00001), 0.5);
                    const position = { x: x + (eye.x - x) * inset,
                        y: y + (eye.y - y) * inset - 0.05,
                        z: z + (eye.z - z) * inset };
                    if (session.Proxy?.isValid && session.Proxy.dimension.id === player.dimension.id)
                    {
                        session.Proxy.teleport(position);
                    }
                    else
                    {
                        remove(session.Proxy);
                        session.Proxy = player.dimension.spawnEntity(CurveEntity.Target, position);
                    }
                }
                else
                {
                    remove(session.Proxy);
                    session.Proxy = undefined;
                }
            }
        }
    };
}
