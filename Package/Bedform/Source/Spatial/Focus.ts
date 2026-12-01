/**
 * Client-local focus geometry for spatial widgets. A resource pack can test each viewer's camera ray
 * against a control's committed rectangle every frame, so hover appears between server ticks. This
 * module decides when that rectangle has a single owner and describes it relative to a visual actor.
 *
 * @module bedform/Spatial/Focus
 *
 * @file      Focus.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "./Layout.js";
import { Interactive, Painted, Defaults as PointerDefaults } from "./Pointer.js";
import type { Vector } from "./ComponentTypes.js";

/**
 * The part of a control that a client tests: its committed bounds, or a ScrollView's scrollbar track.
 *
 * @category Model
 * @since 1.0.0
 */
export type Part = "Body" | "Track";

/**
 * A committed rectangle in blocks, relative to the actor that tests it. OffsetX and OffsetY locate
 * the rectangle's center in world X and Y. Depth is how far the actor sits north of the hit plane,
 * and Reach is the farthest hit distance.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Region {
    readonly Width: number;
    readonly Height: number;
    readonly OffsetX: number;
    readonly OffsetY: number;
    readonly Depth: number;
    readonly Reach: number;
}

/**
 * The largest rectangle side, offset and depth, in blocks, that a client-synced property can carry.
 *
 * @category Constant
 * @since 1.0.0
 */
export const MaximumExtent = 32.5 as const;

/**
 * Checks that a View faces north, the orientation the client focus test supports. Its front is
 * world -Z, so a viewer looking south sees it.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function NorthFacing(view: Layout.View): boolean
{
    const { w, x, y, z } = view.Transform.rotation;
    return x === 0 && Math.abs(y) === 1 && z === 0 && w === 0;
}

/**
 * Returns the tested rectangle of a control part, or undefined when the part has no area.
 *
 * @category Getter
 * @since 1.0.0
 */
export function BoxOf(control: Layout.Item, part: Part = "Body"): Layout.Box | undefined
{
    const box = part === "Track" ? control.Track : control.Bounds;
    return box && box.Width > 0 && box.Height > 0 ? box : undefined;
}

/**
 * Checks for a positive-area intersection. Rectangles that only share an edge do not overlap.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Overlaps(a: Layout.Box, b: Layout.Box): boolean
{
    return a.X < b.X + b.Width && b.X < a.X + a.Width && a.Y < b.Y + b.Height && b.Y < a.Y + a.Height;
}

/**
 * Checks that a rectangle lies wholly inside another.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Contains(outer: Layout.Box, inner: Layout.Box): boolean
{
    return inner.X >= outer.X && inner.Y >= outer.Y && inner.X + inner.Width <= outer.X + outer.Width &&
        inner.Y + inner.Height <= outer.Y + outer.Height;
}

/**
 * Returns the visible part of an item's bounds after its ScrollView clip, if any area remains.
 *
 * @category Getter
 * @since 1.0.0
 */
function Visible(item: Layout.Item): Layout.Box | undefined
{
    const box = item.Bounds;
    if (!item.Clip)
    {
        return box;
    }

    const X = Math.max(box.X, item.Clip.X);
    const Y = Math.max(box.Y, item.Clip.Y);
    const Width = Math.min(box.X + box.Width, item.Clip.X + item.Clip.Width) - X;
    const Height = Math.min(box.Y + box.Height, item.Clip.Y + item.Clip.Height) - Y;
    return Width > 0 && Height > 0 ? { Height,
        Width,
        X,
        Y } : undefined;
}

/**
 * Checks whether the pointer routes an item's hits to a control: the item descends from the control
 * and neither it nor any item between them is interactive. Pointer.ControlOf resolves those hits to
 * the control, so such an item never takes hover from it.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Owned(byId: ReadonlyMap<number, Layout.Item>, item: Layout.Item, control: number): boolean
{
    for (let current: Layout.Item | undefined = item; current && current.Id !== control;)
    {
        if (Interactive(current) || current.ParentId === undefined)
        {
            return false;
        }

        if (current.ParentId === control)
        {
            return true;
        }

        current = byId.get(current.ParentId);
    }

    return false;
}

/**
 * Checks whether an item descends from an ancestor.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Descends(byId: ReadonlyMap<number, Layout.Item>, item: Layout.Item, ancestor: number): boolean
{
    for (let parent = item.ParentId; parent !== undefined; parent = byId.get(parent)?.ParentId)
    {
        if (parent === ancestor)
        {
            return true;
        }
    }

    return false;
}

/**
 * Removes a scrollbar track from a rectangle. A track along one full edge leaves a smaller rectangle;
 * any other overlap leaves a shape that one rectangle cannot describe.
 *
 * @category Transforming
 * @since 1.0.0
 */
function Trim(box: Layout.Box, track: Layout.Box): Layout.Box | undefined
{
    const right = box.X + box.Width;
    const bottom = box.Y + box.Height;
    const spansY = track.Y <= box.Y && track.Y + track.Height >= bottom;
    const spansX = track.X <= box.X && track.X + track.Width >= right;
    const trimmed = spansY && track.X + track.Width >= right && track.X > box.X
        ? { ...box,
            Width: track.X - box.X }
        : spansY && track.X <= box.X && track.X + track.Width < right
            ? { ...box,
                Width: right - track.X - track.Width,
                X: track.X + track.Width }
            : spansX && track.Y + track.Height >= bottom && track.Y > box.Y
                ? { ...box,
                    Height: track.Y - box.Y }
                : spansX && track.Y <= box.Y && track.Y + track.Height < bottom
                    ? { ...box,
                        Height: bottom - track.Y - track.Height,
                        Y: track.Y + track.Height }
                    : undefined;
    return trimmed && Object.freeze(trimmed);
}

/**
 * Returns the rectangle where a client can resolve hover on a control part from its camera alone, or
 * undefined when no single rectangle has one owner. The part must be wholly visible within its clip
 * and free of access, required-item and pointer policy, which depend on the viewer. A scrollbar track
 * along one edge is removed from the rectangle, because the track wins there. No later painted item
 * may overlap the rest, except the control's own content inside it: Text labels, Images and other
 * descendants whose hits the pointer routes to the control because nothing interactive lies
 * between them. A track is drawn
 * over its ScrollView's descendants, so those never contest it. World occlusion is separate: see
 * Samples.
 *
 * @category Getter
 * @since 1.0.0
 */
export function HitBox(items: ReadonlyArray<Layout.Item>, control: Layout.Item,
    part: Part = "Body"): Layout.Box | undefined
{
    const whole = BoxOf(control, part);
    let box = whole;
    if (!whole || !Layout.InputAvailable(control) || control.Clip && !Contains(control.Clip, whole) ||
        control.Access.length || control.RequiredItems.length || control.Pointer.Enabled === false ||
        (control.Pointer.MaxDistance ?? Infinity) <= 0)
    {
        return undefined;
    }

    const byId = new Map(items.map((item: Layout.Item) => [ item.Id, item ] as const));
    const contenders = items.filter((other: Layout.Item) => other.Id !== control.Id &&
        other.ViewId === control.ViewId && Layout.InputAvailable(other) &&
        !(part === "Track" && Descends(byId, other, control.Id)));
    for (const other of contenders)
    {
        if (box && other.Track && Overlaps(box, other.Track))
        {
            box = Trim(box, other.Track);
        }
    }

    if (!box)
    {
        return undefined;
    }

    for (const other of contenders)
    {
        const above = other.Layer > control.Layer ||
            other.Layer === control.Layer && other.Order > control.Order;
        const visible = Visible(other);
        if (!above || !visible || !Painted(other))
        {
            continue;
        }

        const descendant = Descends(byId, other, control.Id);
        const content = descendant && Owned(byId, other, control.Id) && Contains(whole, visible);
        if (!content && (descendant || Overlaps(box, visible)))
        {
            return undefined;
        }
    }

    return box;
}

/**
 * Checks whether a control part has a single-owner hover rectangle. See HitBox.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function Isolated(items: ReadonlyArray<Layout.Item>, control: Layout.Item,
    part: Part = "Body"): boolean
{
    return HitBox(items, control, part) !== undefined;
}

/**
 * Returns a control's hover reach: the pointer range, limited by the control's MaxDistance.
 *
 * @category Getter
 * @since 1.0.0
 */
export function ReachOf(control: Layout.Item, range: number = PointerDefaults.Range): number
{
    return Math.min(range, control.Pointer.MaxDistance ?? Infinity);
}

/**
 * Describes a committed rectangle relative to an actor in front of a north-facing View. Returns
 * undefined for other orientations, an actor on or behind the hit plane, or values beyond
 * MaximumExtent.
 *
 * @category Converting
 * @since 1.0.0
 */
export function RegionOf(view: Layout.View, box: Layout.Box, anchor: Vector,
    reach: number): Region | undefined
{
    if (!NorthFacing(view) || !(reach > 0))
    {
        return undefined;
    }

    const center = Layout.Project(view, { X: box.X + box.Width / 2,
        Y: box.Y + box.Height / 2 });
    const region = { Depth: center.z - anchor.z,
        Height: box.Height / view.PixelsPerBlock,
        OffsetX: center.x - anchor.x,
        OffsetY: center.y - anchor.y,
        Reach: reach,
        Width: box.Width / view.PixelsPerBlock };
    return region.Depth > 0 && region.Depth <= MaximumExtent && region.Width <= MaximumExtent &&
        region.Height <= MaximumExtent && Math.abs(region.OffsetX) <= MaximumExtent &&
        Math.abs(region.OffsetY) <= MaximumExtent ? region : undefined;
}

/**
 * Returns world points on a rectangle to test for world occlusion from a viewer's eye: its center
 * and four corners pulled a tenth of the way inward. Client hover cannot see blocks, so a host
 * should resolve hover itself while any viewer in reach has a blocked line to one of these points.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Samples(view: Layout.View, box: Layout.Box): ReadonlyArray<Vector>
{
    const inset = (start: number, length: number, at: number): number => start + length * (0.1 + 0.8 * at);
    return [ [ 0.5, 0.5 ], [ 0, 0 ], [ 1, 0 ], [ 0, 1 ], [ 1, 1 ] ].map(([ u, v ]: Array<number>) =>
        Layout.Project(view, { X: inset(box.X, box.Width, u),
            Y: inset(box.Y, box.Height, v) }));
}
