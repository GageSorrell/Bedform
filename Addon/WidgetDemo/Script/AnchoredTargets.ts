/**
 * Plans and reconciles stationary native targets for the shared practice controls.
 *
 * @module @sorrell/widget-demo/Script/AnchoredTargets
 *
 * @file      AnchoredTargets.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import type { Dimension, Entity } from "@minecraft/server";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";
import { WidgetTarget } from "../../BedformCanvas/Public/WidgetTarget.js";

/**
 * The narrow tiled comparison and the deliberately broad panel comparison.
 *
 * @category Model
 * @since 1.0.9
 */
export type Mode = "region" | "panel";

/**
 * Stable key, feet position and optional committed control ID for one stationary entity.
 *
 * @category Model
 * @since 1.0.9
 */
export interface Target {
    readonly Key: string;
    readonly Item?: number;
    readonly Items: ReadonlySet<number>;
    readonly Position: Vector;
    readonly Mode: Mode;
}

/**
 * A complete candidate set for one shared committed layout revision.
 *
 * @category Model
 * @since 1.0.9
 */
export interface Plan {
    readonly Layout: Layout.Result;
    readonly Items: ReadonlySet<number>;
    readonly Targets: ReadonlyArray<Target>;
}

/**
 * Reconciles a plan and exposes only ready actors belonging to that committed layout.
 *
 * @category Model
 * @since 1.0.9
 */
export interface Anchors {
    readonly Sync: (plan?: Plan) => void;
    readonly Covers: (layout: Layout.Result | undefined, item: number) => boolean;
    readonly Find: (layout: Layout.Result | undefined, entity: string) => Target | undefined;
}

/**
 * Offset of the box's front face behind the analytical plane in blocks.
 *
 * @category Constant
 * @since 1.0.9
 */
export const Inset = 0.01;

/**
 * Returns the Bedrock box corresponding to a comparison mode.
 *
 * @category Getter
 * @since 1.0.9
 */
export function Shape(mode: Mode): typeof WidgetTarget.Cell | typeof WidgetTarget.Panel
{
    return mode === "region" ? WidgetTarget.Cell : WidgetTarget.Panel;
}

/**
 * Covers an interval with fixed cells kept inside both edges. Interior cells can overlap.
 *
 * @category Geometry
 * @since 1.0.9
 */
function Centers(start: number, size: number, cell: number): ReadonlyArray<number>
{
    if (size < cell)
    {
        return [];
    }

    const count = Math.ceil(size / cell);
    const step = count === 1 ? 0 : (size - cell) / (count - 1);
    return Array.from({ length: count }, (_: unknown, index: number) => start + cell / 2 + index * step);
}

/**
 * Places cells inside each safe button or one box spanning the pair. Only the north-facing
 * prototype can use these world-axis-aligned boxes.
 *
 * @category Geometry
 * @since 1.0.9
 */
export function Build(layout: Layout.Result, ids: ReadonlySet<number>, mode: Mode): Plan | undefined
{
    const items = layout.Items.filter((item: Layout.Item) => ids.has(item.Id));
    const view = layout.Views.find((candidate: Layout.View) => candidate.Id === items[0]?.ViewId);
    if (!view || items.length !== 2 ||
        items.some((item: Layout.Item) => item.ViewId !== view.Id || item.Clip || item.Hidden))
    {
        return undefined;
    }

    const { x, y, z, w } = view.Transform.rotation;
    if (x !== 0 || Math.abs(y) !== 1 || z !== 0 || w !== 0)
    {
        return undefined;
    }

    const shape = Shape(mode);
    const scale = view.PixelsPerBlock;
    const W = shape.Width * scale;
    const H = shape.Height * scale;
    const position = (X: number, Y: number): Vector =>
        Layout.Project(view, { X,
            Y: Y + H / 2 }, -shape.Width / 2 - Inset);
    const targets: Array<Target> = [];
    if (mode === "panel")
    {
        const [ a, b ] = items.map((item: Layout.Item) => item.Bounds);
        const left = Math.min(a.X, b.X);
        const right = Math.max(a.X + a.Width, b.X + b.Width);
        const top = Math.min(a.Y, b.Y);
        const bottom = Math.max(a.Y + a.Height, b.Y + b.Height);
        if (right - left > W || bottom - top > H)
        {
            return undefined;
        }

        targets.push({ Items: ids,
            Key: "panel",
            Mode: mode,
            Position: position((left + right) / 2, (top + bottom) / 2) });
    }
    else
    {
        for (const item of items)
        {
            const box = item.Bounds;
            const xs = Centers(box.X, box.Width, W);
            const ys = Centers(box.Y, box.Height, H);
            const coverage = new Set([ item.Id ]);
            if (!xs.length || !ys.length || xs.length * ys.length > 32)
            {
                return undefined;
            }

            for (const [ i, X ] of xs.entries())
            {
                for (const [ j, Y ] of ys.entries())
                {
                    targets.push({ Item: item.Id,
                        Items: coverage,
                        Key: `${item.Id}/${i}/${j}`,
                        Mode: mode,
                        Position: position(X, Y) });
                }
            }
        }
    }

    return { Items: ids,
        Layout: layout,
        Targets: targets };
}

/**
 * Removes saved trial entities and reconciles stationary actors by identity and layout.
 *
 * @category Factory
 * @since 1.0.9
 */
export function Create(dimension: Pick<Dimension, "getEntities" | "spawnEntity">): Anchors
{
    for (const { Type } of Object.values(WidgetTarget))
    {
        for (const stale of dimension.getEntities({ type: Type }))
        {
            stale.remove();
        }
    }

    const actors = new Map<string, Entity>();
    let current: Plan | undefined;
    let previous: Plan | undefined;
    const ready = (layout: Layout.Result | undefined): boolean =>
        current !== undefined && current.Layout === layout &&
        current.Targets.every((target: Target) => actors.get(target.Key)?.isValid === true);
    return {
        Covers: (layout: Layout.Result | undefined, item: number): boolean =>
            ready(layout) && current?.Items.has(item) === true,
        Find: (layout: Layout.Result | undefined, entity: string): Target | undefined => ready(layout)
            ? current?.Targets.find((target: Target) => actors.get(target.Key)?.id === entity) : undefined,
        Sync: (plan?: Plan): void =>
        {
            if (plan === current && (plan === undefined ? actors.size === 0 : ready(plan.Layout)))
            {
                return;
            }

            current = undefined;
            const next = new Map(plan?.Targets.map((target: Target) => [ target.Key, target ]));
            for (const [ key, actor ] of actors)
            {
                const target = next.get(key);
                if (!actor.isValid || !target || actor.typeId !== Shape(target.Mode).Type)
                {
                    if (actor.isValid)
                    {
                        actor.remove();
                    }

                    actors.delete(key);
                }
            }

            const prior = new Map(previous?.Targets.map((target: Target) => [ target.Key, target.Position ]));
            for (const target of next.values())
            {
                const actor = actors.get(target.Key);
                if (!actor)
                {
                    actors.set(target.Key, dimension.spawnEntity(Shape(target.Mode).Type, target.Position));
                }
                else
                {
                    const a = prior.get(target.Key);
                    const b = target.Position;
                    if (!a || a.x !== b.x || a.y !== b.y || a.z !== b.z)
                    {
                        actor.teleport(b);
                    }
                }
            }

            previous = plan;
            current = plan;
        }
    };
}
