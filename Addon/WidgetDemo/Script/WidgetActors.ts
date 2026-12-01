/**
 * Reconciles inert Canvas actors that draw WidgetDemo's shared controls with client-local hover:
 * each client resolves hover from its own camera every frame instead of waiting for a server tick.
 *
 * @module @sorrell/widget-demo/Script/WidgetActors
 *
 * @file      WidgetActors.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Focus from "../../../Package/Bedform/Source/Spatial/Focus.js";
import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import type { Dimension, Entity } from "@minecraft/server";
import { EntityProperty, FocusProperty, HiddenSkin, SkinProperty, SliderMode, SliderProperty, WidgetSkin,
    WidgetVisualEntity }
    from "../../BedformCanvas/Public/WidgetVisual.js";
import { SkinParts, SliderTarget } from "./Backend.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { Motion as SliderTiming } from "../../BedformCanvas/Public/SliderMotion.js";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";

/**
 * Inputs from the router and the host. Pressed reports an accepted press by any viewer, because the
 * actors are shared. Eligible lets the host keep a control on per-viewer particles, for example
 * while a block hides its hit rectangle from a viewer. Range is the hover range in blocks.
 *
 * @category Model
 * @since 1.0.7
 */
export interface Input {
    readonly Pressed: (item: number) => boolean;
    readonly Eligible?: (view: Layout.View, item: Layout.Item, box: Layout.Box) => boolean;
    readonly Range?: number;
}

/**
 * An actor and its last successfully requested values.
 *
 * @category Model
 * @since 1.0.7
 */
interface Placement {
    readonly Actor: Entity;
    readonly Properties: Map<string, boolean | number>;
    Position: Vector;
}

/**
 * One actor wanted for a control: its type, pose and synced properties.
 *
 * @category Model
 * @since 1.0.15
 */
interface Plan {
    readonly Key: string;
    readonly Type: string;
    readonly Position: Vector;
    readonly Properties: ReadonlyArray<readonly [ string, boolean | number ]>;
}

/**
 * A control that a client can hover locally: its View and single-owner hit rectangle.
 *
 * @category Model
 * @since 1.0.15
 */
export interface Candidate {
    readonly View: Layout.View;
    readonly Item: Layout.Item;
    readonly Box: Layout.Box;
}

/**
 * Joint reconciliation and visibility state used by the demo scene and the particle backend. Has
 * reports a control of a root drawn by live actors, which the particle backend then skips. Local
 * reports the same controls, whose hover each client resolves itself. Sync reconciles every given
 * root that has a layout and input and retires the actors of all other roots.
 *
 * @category Model
 * @since 1.0.7
 */
export interface Visuals {
    readonly Frame: (root: number, item: number) => boolean;
    readonly Has: (root: number, item: number) => boolean;
    readonly Local: (root: number, item: number) => boolean;
    readonly RetireMoving: (root: number, layout: Layout.Result) => void;
    readonly Sync: (roots?: Iterable<Root>, input?: (root: number) => Input | undefined) => void;
    readonly SyncFrames: (roots: Iterable<Root>) => void;
}

/**
 * A shared root supplying its current layout for actor-drawn controls and persistent frames.
 *
 * @category Model
 * @since 1.0.32
 */
export interface Root {
    readonly Id: number;
    readonly Layout?: Layout.Result;
}

// Successive layers of one control sit this far apart in front of its committed depth.
const LayerStep = 0.002;

/**
 * Finds the controls whose hover a client can resolve from its camera: north-facing Buttons,
 * TabButtons, Toggles, Sliders and ScrollView scrollbars with one owner of their hit rectangle. A
 * light-blue Button's face switches here too; its TextPrimitive label follows the server's hover.
 *
 * @category Filtering
 * @since 1.0.15
 */
export function Candidates(layout: Layout.Result, dimension: string): ReadonlyArray<Candidate>
{
    const views = new Map(layout.Views.map((view: Layout.View) => [ view.Id, view ] as const));
    const result: Array<Candidate> = [];
    for (const item of layout.Items)
    {
        const view = views.get(item.ViewId);
        const drawn = item.Type === Kind.Toggle || SkinParts(item) !== undefined;
        if (!view || view.Dimension !== dimension || !drawn || !Focus.NorthFacing(view))
        {
            continue;
        }

        const box = Focus.HitBox(layout.Items, item, item.Type === Kind.ScrollView ? "Track" : "Body");
        if (box)
        {
            result.push({ Box: box,
                Item: item,
                View: view });
        }
    }

    return result;
}

/**
 * Converts a committed box to a size in blocks, or undefined beyond the synced property range.
 *
 * @category Converting
 * @since 1.0.15
 */
function Blocks(view: Layout.View, length: number): number | undefined
{
    const blocks = length / view.PixelsPerBlock;
    return blocks >= 0.0001 && blocks <= Focus.MaximumExtent ? blocks : undefined;
}

/**
 * Plans every actor for one control, or nothing when any of them cannot be placed.
 *
 * @category Converting
 * @since 1.0.15
 */
function PlanOf(root: number, candidate: Candidate, input: Input): ReadonlyArray<Plan> | undefined
{
    const { Box: box, Item: item, View: view } = candidate;
    const disabled = item.Props.Disabled === true;
    const pressed = !disabled && item.Props.scrollbarVisibility !== "hover" && input.Pressed(item.Id);
    const reach = Focus.ReachOf(item, input.Range);
    const focus = (position: Vector): ReadonlyArray<readonly [ string, boolean | number ]> | undefined =>
    {
        const region = Focus.RegionOf(view, box, position, reach);
        return region && [ [ FocusProperty.Depth, region.Depth ], [ FocusProperty.Reach, region.Reach ],
            [ FocusProperty.Width, region.Width ], [ FocusProperty.Height, region.Height ],
            [ FocusProperty.OffsetX, region.OffsetX ], [ FocusProperty.OffsetY, region.OffsetY ],
            [ FocusProperty.Local, true ] ];
    };

    if (item.Type === Kind.Toggle)
    {
        const { X, Y, Width, Height } = item.Bounds;
        const scale = Math.min(1, Width / 30, Height / 16);
        const size = Blocks(view, 16 * scale);
        const left = Math.min(3, (Width - 30 * scale) / 2);
        const position = Layout.Project(view, { X: X + left + 15 * scale,
            Y: Y + Height / 2 }, item.Depth + LayerStep);
        const local = focus(position);
        return size === undefined || !local ? undefined : [ { Key: `${root}/${item.Id}`,
            Position: position,
            Properties: [ [ EntityProperty.Width, size ], [ EntityProperty.Height, size ],
                [ EntityProperty.Disabled, disabled ], [ EntityProperty.Hovered, false ],
                [ EntityProperty.Pressed, pressed ], [ EntityProperty.Checked, item.Props.Checked === true ],
                ...local ],
            Type: WidgetVisualEntity.Toggle } ];
    }

    const slider = item.Type === Kind.Slider;
    // Anchor the animated parts at the full-travel positions. Only MoLang moves them on value changes.
    const parts = SkinParts(item, slider ? 1 : undefined) ?? [];
    const thumb = slider ? parts.at(-1)?.Box : undefined;
    const travel = thumb ? parts[0].Box.Width - thumb.Width : 0;
    if (thumb && travel > 0 && item.Clip)
    {
        const overhang = SliderTiming.Overhang * thumb.Width;
        if (thumb.X - travel - overhang < item.Clip.X ||
            thumb.X + thumb.Width + overhang > item.Clip.X + item.Clip.Width)
        {
            return undefined;
        }
    }

    const plans: Array<Plan> = [];
    for (const [ index, part ] of parts.entries())
    {
        const width = Blocks(view, part.Box.Width);
        const height = Blocks(view, part.Box.Height);
        const depth = (item.Scrollbar?.Depth ?? item.Depth) + LayerStep * ((part.Layer ?? index) + 1);
        const position = Layout.Project(view, { X: part.Box.X + part.Box.Width / 2,
            Y: part.Box.Y + part.Box.Height / 2 }, depth);
        const local = focus(position);
        if (width === undefined || height === undefined || !local)
        {
            return undefined;
        }

        const mode = part.Normal === "SliderHandle" ? SliderMode.Thumb
            : part.Normal === "SliderFill" ? SliderMode.Fill : SliderMode.Static;
        const key = mode === SliderMode.Static ? index : part.Normal;
        plans.push({ Key: `${root}/${item.Id}/${key}`,
            Position: position,
            Properties: [ [ EntityProperty.Width, width ], [ EntityProperty.Height, height ],
                [ SkinProperty.BorderX, Math.min(width / 2, part.Border[0] / view.PixelsPerBlock) ],
                [ SkinProperty.BorderY, Math.min(height / 2, part.Border[1] / view.PixelsPerBlock) ],
                [ SkinProperty.Normal, part.Normal ? WidgetSkin[part.Normal].Index : HiddenSkin ],
                [ SkinProperty.Hover, WidgetSkin[part.Hover].Index ],
                [ SkinProperty.Pressed, WidgetSkin[part.Pressed].Index ],
                [ SkinProperty.Disabled, part.Disabled ? WidgetSkin[part.Disabled].Index : HiddenSkin ],
                ...mode === SliderMode.Static ? [] : [
                    [ SliderProperty.Mode, mode ], [ SliderProperty.Target, SliderTarget(item) ],
                    [ SliderProperty.Travel, travel / view.PixelsPerBlock ]
                ] as const,
                [ EntityProperty.Disabled, disabled ], [ EntityProperty.Hovered, false ],
                [ EntityProperty.Pressed, pressed ], ...local ],
            Type: WidgetVisualEntity.Skin });
    }

    return plans.length ? plans : undefined;
}

/**
 * Starts a reconciler after the demo chunks load. Passing no layout retires all actors. Invalid
 * actors are recreated with the current committed pose and are shown only after initialization.
 * A control is drawn by actors only when every one of its layers can be placed; otherwise the
 * particle backend keeps drawing it with server-resolved hover.
 *
 * @category Factory
 * @since 1.0.7
 */
export function Create(dimension: Pick<Dimension, "getEntities" | "id" | "spawnEntity">): Visuals
{
    for (const type of Object.values(WidgetVisualEntity))
    {
        for (const stale of dimension.getEntities({ type }))
        {
            stale.remove();
        }
    }

    const placements = new Map<string, Placement>();
    const frames = new Map<string, Placement>();
    const drawn = new Set<string>();
    const place = (target: Map<string, Placement>, plan: Plan): void =>
    {
        let placement = target.get(plan.Key);
        if (placement && (!placement.Actor.isValid || placement.Actor.typeId !== plan.Type))
        {
            if (placement.Actor.isValid)
            {
                placement.Actor.remove();
            }

            placement = undefined;
        }

        if (!placement)
        {
            const actor = dimension.spawnEntity(plan.Type, plan.Position);
            actor.setRotation({ x: 0,
                y: 0 });
            placement = { Actor: actor,
                Position: plan.Position,
                Properties: new Map() };
            target.set(plan.Key, placement);
        }

        const last = placement.Position;
        if (last.x !== plan.Position.x || last.y !== plan.Position.y || last.z !== plan.Position.z)
        {
            placement.Actor.teleport(plan.Position, { rotation: { x: 0,
                y: 0 } });
            placement.Position = plan.Position;
        }

        for (const [ key, value ] of [ ...plan.Properties, [ EntityProperty.Ready, true ] as const ])
        {
            if (placement.Properties.get(key) !== value)
            {
                placement.Actor.setProperty(key, value);
                placement.Properties.set(key, value);
            }
        }
    };

    const release = (target: Map<string, Placement>, key: string): void =>
    {
        const actor = target.get(key)?.Actor;
        if (actor?.isValid)
        {
            actor.remove();
        }

        target.delete(key);
    };

    const prune = (target: Map<string, Placement>, live: ReadonlySet<string>): void =>
    {
        for (const key of target.keys())
        {
            if (!live.has(key))
            {
                release(target, key);
            }
        }
    };

    const syncFrames = (roots: Iterable<Root>): void =>
    {
        const live = new Set<string>();
        for (const root of roots)
        {
            const views = new Map(root.Layout?.Views.map((view: Layout.View) => [ view.Id, view ] as const));
            for (const item of root.Layout?.Items ?? [])
            {
                if (item.Hidden || item.Motion || item.Clip || item.Props.BackgroundColor !== undefined ||
                    (item.Type !== Kind.FramedPanel && item.Type !== Kind.TitledPanel) ||
                    item.Props.Variant === "loading")
                {
                    continue;
                }

                const view = views.get(item.ViewId);
                if (!view || view.Dimension !== dimension.id || !Focus.NorthFacing(view))
                {
                    continue;
                }

                const { Width, Height, X, Y } = item.Bounds;
                const width = Blocks(view, Width);
                const height = Blocks(view, Height);
                if (width === undefined || height === undefined)
                {
                    continue;
                }

                const key = `${root.Id}/${item.Id}`;
                const border = WidgetSkin.FrameOpaque.Border[0] / view.PixelsPerBlock;
                place(frames, { Key: key,
                    Position: Layout.Project(view, { X: X + Width / 2,
                        Y: Y + Height / 2 }, item.Depth),
                    Properties: [ [ EntityProperty.Width, width ], [ EntityProperty.Height, height ],
                        [ SkinProperty.BorderX, border ], [ SkinProperty.BorderY, border ],
                        [ SkinProperty.Normal, WidgetSkin.FrameOpaque.Index ] ],
                    Type: WidgetVisualEntity.Skin });
                live.add(key);
            }
        }

        prune(frames, live);
    };

    const sync = (roots: Iterable<Root> = [], input?: (root: number) => Input | undefined): void =>
    {
        const live = new Set<string>();
        drawn.clear();
        for (const root of roots)
        {
            const options = input?.(root.Id);
            for (const candidate of root.Layout && options ? Candidates(root.Layout, dimension.id) : [])
            {
                if (options!.Eligible?.(candidate.View, candidate.Item, candidate.Box) === false)
                {
                    continue;
                }

                const plans = PlanOf(root.Id, candidate, options!);
                for (const plan of plans ?? [])
                {
                    place(placements, plan);
                    live.add(plan.Key);
                }

                if (plans)
                {
                    drawn.add(`${root.Id}/${candidate.Item.Id}`);
                }
            }
        }

        prune(placements, live);
    };

    const has = (root: number, item: number): boolean => drawn.has(`${root}/${item}`);
    return {
        Frame: (root: number, item: number): boolean => frames.get(`${root}/${item}`)?.Actor.isValid === true,
        Has: has,
        Local: has,
        RetireMoving: (root: number, layout: Layout.Result): void =>
        {
            const moving = new Set(layout.Items.filter((item: Layout.Item) => item.Motion)
                .map((item: Layout.Item) => `${root}/${item.Id}`));
            for (const key of moving)
            {
                release(frames, key);
                drawn.delete(key);
            }

            for (const key of placements.keys())
            {
                if (moving.has(key.split("/", 2).join("/")))
                {
                    release(placements, key);
                }
            }
        },
        Sync: sync,
        SyncFrames: syncFrames
    };
}
