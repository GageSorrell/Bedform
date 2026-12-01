/**
 * Qualifies client-local focus geometry: single-owner hit rectangles, scrollbar track trimming,
 * labels, policies and clipping, actor-relative regions and occlusion sample points.
 *
 * @module bedform/Test/SpatialFocus.test
 *
 * @file      SpatialFocus.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Layout fixtures keep their node fields in reading order and infer types from public contracts. */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as Focus from "../Source/Spatial/Focus.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import type { Node } from "../Source/Spatial/Internal/Surface.js";
import assert from "node:assert/strict";
import { test } from "node:test";

let Next = 0;
const North = { w: 0,
    x: 0,
    y: 1,
    z: 0 };

/**
 * Builds a committed host node with a fresh identity.
 *
 * @category Testing
 * @since 1.0.0
 */
function N(Type: string, Props: Record<string, unknown> = {}, ...Children: Array<Node>): Node
{
    return { Id: ++Next,
        Type,
        Props,
        Children,
        Hidden: false };
}

/**
 * Lays out one north-facing View at 20 pixels per block around the given children.
 *
 * @category Testing
 * @since 1.0.0
 */
function Compute(...children: Array<Node>): Layout.Result
{
    return Layout.Compute([ N(Kind.View, { Dimension: "test:world",
        PixelsPerBlock: 20,
        Transform: { position: { x: 4,
            y: 3,
            z: 6 },
        rotation: North },
        Width: 60 }, N(Kind.Column, { Gap: 4 }, ...children)) ]);
}

/**
 * Finds the committed item for a node.
 *
 * @category Testing
 * @since 1.0.0
 */
function Of(layout: Layout.Result, node: Node): Layout.Item
{
    return layout.Items.find((item) => item.Id === node.Id)!;
}

test("separate controls own their bounds, including their own labels", () =>
{
    const label = N(Kind.Text);
    const first = N(Kind.Button, { Height: 12,
        Width: 40 }, label);
    const second = N(Kind.Toggle, { Checked: false,
        Height: 16,
        Width: 30 });
    const layout = Compute(first, second);
    assert.deepEqual(Focus.HitBox(layout.Items, Of(layout, first)), Of(layout, first).Bounds);
    assert.ok(Focus.Isolated(layout.Items, Of(layout, second)));
    assert.equal(Focus.HitBox(layout.Items, Of(layout, first), "Track"), undefined);
});

test("a control owns its icon content, but not a nested interactive descendant", () =>
{
    const icon = N(Kind.Image, { Height: 8,
        Width: 8 });
    const tab = N(Kind.Button, { Height: 16,
        Width: 18 }, icon);
    const inner = N(Kind.Button, { Height: 8,
        Width: 20 });
    const outer = N(Kind.Panel, { Height: 16,
        Width: 40,
        OnActivate: () => undefined }, inner);
    const layout = Compute(tab, outer);
    assert.deepEqual(Focus.HitBox(layout.Items, Of(layout, tab)), Of(layout, tab).Bounds);
    const region = Pointer.Regions(layout, Of(layout, icon).ViewId, { X: Of(layout, icon).Bounds.X + 1,
        Y: Of(layout, icon).Bounds.Y + 1 })[0];
    assert.equal(Pointer.ControlOf(layout, region!)?.Id, tab.Id, "the pointer routes icon hits to it");
    assert.equal(Focus.HitBox(layout.Items, Of(layout, outer)), undefined);
});

test("policies, partial clips and overlapping painted items keep hover on the server", () =>
{
    const button = N(Kind.Button, { Height: 12,
        Width: 40 });
    const layout = Compute(button);
    const item = Of(layout, button);
    const swap = (change: Partial<Layout.Item>, extra: Array<Layout.Item> = []) =>
    {
        const changed = { ...item,
            ...change };
        return Focus.HitBox([ ...layout.Items.map((other) => other.Id === item.Id ? changed : other),
            ...extra ], changed);
    };

    assert.equal(swap({ RequiredItems: [ "minecraft:stick" ] }), undefined);
    assert.equal(swap({ Pointer: { ...item.Pointer,
        Enabled: false } }), undefined);
    assert.equal(swap({ Clip: { ...item.Bounds,
        Width: item.Bounds.Width / 2 } }), undefined);
    assert.deepEqual(swap({ Clip: { ...item.Bounds,
        X: item.Bounds.X - 1,
        Width: item.Bounds.Width + 2 } }), item.Bounds);
    const cover = { ...item,
        Id: -1,
        ParentId: undefined,
        Order: item.Order + 1,
        Type: Kind.Text,
        Bounds: { ...item.Bounds,
            X: item.Bounds.X + item.Bounds.Width - 1 } };
    assert.equal(swap({}, [ cover ]), undefined);
    assert.deepEqual(swap({}, [ { ...cover,
        Bounds: { ...cover.Bounds,
            X: item.Bounds.X + item.Bounds.Width } } ]), item.Bounds, "an item sharing only an edge");
    assert.deepEqual(swap({}, [ { ...cover,
        Order: item.Order - 1 } ]), item.Bounds, "an item beneath the control");
});

test("rows lose the scrollbar strip, and the track wins over the ScrollView's own rows", () =>
{
    const rows = [ 1, 2, 3, 4 ].map(() => N(Kind.Button, { Height: 12,
        Width: 50 }, N(Kind.Text)));
    const scroll = N(Kind.ScrollView, { Height: 30,
        Width: 50 }, N(Kind.Column, { Gap: 2 }, ...rows));
    const layout = Compute(scroll);
    const view = Of(layout, scroll);
    const track = view.Track!;
    assert.ok(track);
    assert.deepEqual(Focus.HitBox(layout.Items, view, "Track"), track);
    const row = Of(layout, rows[0]);
    const box = Focus.HitBox(layout.Items, row)!;
    assert.deepEqual(box, { ...row.Bounds,
        Width: track.X - row.Bounds.X });
    assert.equal(Focus.HitBox(layout.Items, Of(layout, rows[3])), undefined, "partially clipped row");
    const probe = (X: number) => Pointer.ControlOf(layout, Pointer.Regions(layout, view.ViewId, { X,
        Y: row.Bounds.Y + 1 })[0])?.Id;
    assert.equal(probe(box.X + box.Width - 0.01), row.Id);
    assert.equal(probe(box.X + box.Width + 0.01), view.Id);
});

test("regions locate a rectangle relative to an actor in front of a north-facing View", () =>
{
    const button = N(Kind.Button, { Height: 12,
        Width: 40 });
    const layout = Compute(button);
    const view = layout.Views[0];
    const item = Of(layout, button);
    const anchor = Layout.Project(view, { X: item.Bounds.X + 3,
        Y: item.Bounds.Y + 2 }, 0.05);
    const region = Focus.RegionOf(view, item.Bounds, anchor, Focus.ReachOf(item))!;
    const center = Layout.Project(view, { X: item.Bounds.X + item.Bounds.Width / 2,
        Y: item.Bounds.Y + item.Bounds.Height / 2 });
    assert.ok(Math.abs(region.Depth - 0.05) < 1e-9);
    assert.ok(Math.abs(region.OffsetX - (center.x - anchor.x)) < 1e-9);
    assert.ok(Math.abs(region.OffsetY - (center.y - anchor.y)) < 1e-9);
    assert.ok(region.OffsetX !== 0 && region.OffsetY !== 0);
    assert.equal(region.Width, item.Bounds.Width / 20);
    assert.equal(region.Reach, Pointer.Defaults.Range);
    assert.equal(Focus.ReachOf({ ...item,
        Pointer: { ...item.Pointer,
            MaxDistance: 5 } }), 5);
    assert.equal(Focus.RegionOf(view, item.Bounds, { ...anchor,
        z: center.z + 0.1 }, 3), undefined, "an actor behind the plane");
    const turned = { ...view,
        Transform: { ...view.Transform,
            rotation: { w: 1,
                x: 0,
                y: 0,
                z: 0 } } };
    assert.equal(Focus.NorthFacing(turned), false);
    assert.equal(Focus.RegionOf(turned, item.Bounds, anchor, 3), undefined);
});

test("occlusion samples cover the center and inset corners on the hit plane", () =>
{
    const button = N(Kind.Button, { Height: 12,
        Width: 40 });
    const layout = Compute(button);
    const view = layout.Views[0];
    const item = Of(layout, button);
    const points = Focus.Samples(view, item.Bounds);
    assert.equal(points.length, 5);
    const center = Layout.Project(view, { X: item.Bounds.X + item.Bounds.Width / 2,
        Y: item.Bounds.Y + item.Bounds.Height / 2 });
    assert.ok(Math.abs(points[0].x - center.x) < 1e-9 && Math.abs(points[0].y - center.y) < 1e-9);
    assert.ok(points.every((point) => Math.abs(point.z - view.Transform.position.z) < 1e-9));
    const xs = points.map((point) => point.x);
    assert.ok(Math.max(...xs) - Math.min(...xs) < item.Bounds.Width / 20);
});
