/**
 * Limits client camera focus to the unobstructed near-spawn practice lane.
 *
 * @module @sorrell/widget-demo/Script/CameraFocus
 *
 * @file      CameraFocus.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import { Floor, PixelsPerBlock, Practice } from "./Scene.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";

const Min = { x: Math.floor(Practice.X - Practice.Width / (2 * PixelsPerBlock)),
    y: Floor,
    z: Practice.Z - 3.5 };
const Max = { x: 2,
    y: Floor + 4,
    z: Practice.Z };

/**
 * Checks that a viewer's eye is in the crosshair trial area and in front of its shared plane.
 *
 * @category Predicate
 * @since 1.0.8
 */
export function InLane(eye: Vector): boolean
{
    return eye.x >= Min.x && eye.x < Max.x && eye.y >= Min.y && eye.y < Max.y &&
        eye.z >= Min.z && eye.z <= Practice.Z - 0.5;
}

/**
 * Checks every block cell intersecting the trial volume. Unknown and non-air cells require fallback.
 *
 * @category Predicate
 * @since 1.0.8
 */
export function Clear(isAir: (cell: Vector) => boolean, depth: number = 0): boolean
{
    for (let z = Min.z; z <= Math.floor(Max.z + depth); z++)
    {
        for (let y = Min.y; y <= Math.floor(Max.y); y++)
        {
            for (let x = Min.x; x <= Math.floor(Max.x); x++)
            {
                if (!isAir({ x,
                    y,
                    z }))
                {
                    return false;
                }
            }
        }
    }

    return true;
}

/**
 * Conservatively includes touching rectangles when checking for ambiguous focus ownership.
 *
 * @category Predicate
 * @since 1.0.8
 */
function Touches(a: Layout.Box, b: Layout.Box): boolean
{
    return a.X <= b.X + b.Width && b.X <= a.X + a.Width &&
        a.Y <= b.Y + b.Height && b.Y <= a.Y + a.Height;
}

/**
 * Converts both axes of a local rectangle to the four world corners.
 *
 * @category Converting
 * @since 1.0.8
 */
function Corners(view: Layout.View, box: Layout.Box): ReadonlyArray<Vector>
{
    return [ box.X, box.X + box.Width ].flatMap((X: number) => [ box.Y, box.Y + box.Height ]
        .map((Y: number) => Layout.Project(view, { X,
            Y })));
}

/**
 * Checks whether another committed surface could cross the trial volume.
 *
 * @category Predicate
 * @since 1.0.8
 */
function CrossesLane(view: Layout.View): boolean
{
    const points = Corners(view, view.Extent);
    return ([ "x", "y", "z" ] as const).every((axis: keyof Vector) =>
        !points.every((point: Vector) => point[axis] < Min[axis]) &&
        !points.every((point: Vector) => point[axis] > Max[axis]));
}

/**
 * Checks that a control's committed rectangle has a single unambiguous owner, so a client can
 * resolve its hover from the camera alone. The control must be unclipped and free of access, item
 * and pointer policy. No scrollbar track and no later painted item may touch it, except the
 * control's own unclipped, non-interactive labels inside its bounds. Other items share the
 * control's View.
 *
 * @category Predicate
 * @since 1.0.14
 */
export function Isolated(items: ReadonlyArray<Layout.Item>, control: Layout.Item): boolean
{
    const box = control.Bounds;
    if (control.Clip || control.Access.length || control.RequiredItems.length ||
        control.Pointer.Enabled === false || (control.Pointer.MaxDistance ?? Infinity) < 0.0001 ||
        box.Width <= 0 || box.Height <= 0)
    {
        return false;
    }

    for (const other of items)
    {
        if (other.Id === control.Id || other.ViewId !== control.ViewId || other.Hidden)
        {
            continue;
        }

        if (other.Track && Touches(box, other.Track))
        {
            return false;
        }

        const above = other.Layer > control.Layer ||
            other.Layer === control.Layer && other.Order > control.Order;
        if (!above || !Pointer.Painted(other))
        {
            continue;
        }

        const ownLabel = other.ParentId === control.Id && other.Type === Kind.Text &&
            !Pointer.Interactive(other) && !other.Clip &&
            other.Bounds.X >= box.X && other.Bounds.Y >= box.Y &&
            other.Bounds.X + other.Bounds.Width <= box.X + box.Width &&
            other.Bounds.Y + other.Bounds.Height <= box.Y + box.Height;
        if (!ownLabel && (other.ParentId === control.Id || Touches(box, other.Bounds)))
        {
            return false;
        }
    }

    return true;
}

/**
 * Returns the two safe practice controls when their committed regions are disjoint and unobscured
 * by other painted layout. Policy-controlled, clipped or otherwise ambiguous layouts use particles.
 *
 * @category Filtering
 * @since 1.0.8
 */
export function Pair(shared: Pointer.Source, sources: Iterable<Pointer.Source>,
    dimension: string): ReadonlySet<number> | undefined
{
    const layout = shared.Layout;
    const view = layout?.Views.find((candidate: Layout.View) => candidate.Dimension === dimension &&
        candidate.Transform.position.z === Practice.Z);
    if (!layout || !view)
    {
        return undefined;
    }

    const { x, y, z, w } = view.Transform.rotation;
    if (x !== 0 || Math.abs(y) !== 1 || z !== 0 || w !== 0 ||
        [ ...sources ].some((source: Pointer.Source) => source.Layout?.Views.some((other: Layout.View) =>
            (source !== shared || other.Id !== view.Id) &&
            other.Dimension === dimension && CrossesLane(other))))
    {
        return undefined;
    }

    const items = layout.Items.filter((item: Layout.Item) => item.ViewId === view.Id && !item.Hidden);
    const buttons = items.filter((item: Layout.Item) => item.Type === Kind.Button);
    if (buttons.length !== 2 || Touches(buttons[0].Bounds, buttons[1].Bounds))
    {
        return undefined;
    }

    for (const button of buttons)
    {
        if (button.Props.Disabled === true || !Isolated(items, button) ||
            !Corners(view, button.Bounds).every((point: Vector) =>
                point.x >= Min.x && point.x <= Max.x && point.y >= Min.y && point.y <= Max.y))
        {
            return undefined;
        }
    }

    return new Set(buttons.map((button: Layout.Item) => button.Id));
}
