/**
 * Exercises graph geometry and editing through committed spatial widgets and pointer targets.
 *
 * @module bedform/Test/SpatialNodeEditor.test
 *
 * @file      SpatialNodeEditor.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as C from "../Source/Spatial/Components.js";
import * as Graph from "../Source/Spatial/NodeEditor.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import type { Activation, LocalPoint } from "../Source/Spatial/ComponentTypes.js";
import { Scene, Text } from "./SpatialRuntimeHarness.mjs";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import assert from "node:assert/strict";
import { createElement as h } from "../Source/Spatial/React/index.js";
import { test } from "node:test";

const A: Graph.NodeProps = { Id: "a",
    Position: { X: 10,
        Y: 12 },
    Title: "Input" };
const B: Graph.NodeProps = { Id: "b",
    Position: { X: 158,
        Y: 28 },
    Title: "Output" };
const Link: Graph.GraphEdgeProps = { Id: "a",
    Source: { Node: "a" },
    Target: { Node: "b" } };

/**
 * Renders the editor with a shifted origin and returns its current pointer controls.
 *
 * @category Testing
 * @since 1.0.0
 */
function Fixture()
{
    const scene = new Scene();
    const viewer = { id: "editor",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    const render = async (props: Graph.EditorProps): Promise<void> =>
    {
        const revision = root.Layout?.Revision ?? 0;
        root.Render(h(C.View, { Dimension: "test:world",
            Padding: 6 },
        h(Graph.Editor, props)));
        await scene.System.Until(() => (root.Layout?.Revision ?? 0) > revision || root.Disposed);
        assert.deepEqual(scene.Errors, []);
    };

    const dispatch = (key: string, point: LocalPoint, viewerId = "editor", aimed = point): boolean =>
    {
        const layout = root.Layout!;
        const regions = Pointer.Regions(layout, layout.Views[0]!.Id, point);
        const control = regions[0] && Pointer.ControlOf(layout, regions[0]);
        const callback = control?.Props[key] as ((event: Activation) => void) | undefined;
        if (!control || !callback)
        {
            return false;
        }

        const kind = key[2]!.toLowerCase() + key.slice(3) as Activation["Kind"];
        callback({ Kind: kind as Activation["Kind"],
            Point: aimed,
            TargetId: control.Id,
            ViewerId: viewerId });
        return true;
    };

    return { scene,
        runtime,
        root,
        render,
        dispatch };
}

test("named curves follow node position and size using the same committed port coordinates", async () =>
{
    const fixture = Fixture();
    try
    {
        await fixture.render({ Nodes: [ A, B ],
            Edges: [ Link ] });
        const geometry = () => fixture.root.Layout!.Items.filter((item) => item.Type === Kind.Edge)
            .flatMap((item) => (item.Props.Points as ReadonlyArray<LocalPoint>).map((point) =>
                [ point.X + item.Bounds.X, point.Y + item.Bounds.Y ]));
        assert.deepEqual(geometry().filter((_, i) => i === 0 || i === 3), [ [ 112, 42 ], [ 164, 58 ] ]);
        await fixture.scene.System.Until(() => Text(fixture.scene.Sessions[0]?.Frames.at(-1)) === "InputOutput");
        await fixture.render({ Nodes: [ { ...A,
            Width: 112 }, { ...B,
            Position: { X: 190,
                Y: 40 } } ],
        Edges: [ { ...Link,
            Route: "step" } ] });
        const step = geometry();
        assert.deepEqual([ step[0], step.at(-1) ], [ [ 128, 42 ], [ 196, 70 ] ]);
        for (let i = 0; i < step.length; i += 2)
        {
            assert.ok(step[i]![0] === step[i + 1]![0] || step[i]![1] === step[i + 1]![1]);
        }

        await fixture.render({ Nodes: [ A, { ...B,
            Visible: false } ],
        Edges: [ Link ] });
        assert.deepEqual(geometry(), []);
    }
    finally
    {
        await fixture.runtime.Dispose();
    }
});

test("Use resolves directed ports, isolates players, rejects duplicates and replaces an edge endpoint", async () =>
{
    const fixture = Fixture();
    try
    {
        const connected: Array<Graph.Connection> = [];
        const reconnected: Array<readonly [string, Graph.Connection]> = [];
        const third = { ...A,
            Id: "c",
            Position: { X: 158,
                Y: 92 } };
        const props: Graph.EditorProps = { Nodes: [ A, B, third ],
            OnConnect: (link) => { connected.push(link); },
            OnReconnect: (id, link) => { reconnected.push([ id, link ]); } };
        await fixture.render(props);
        const use = (x: number, y: number, viewer?: string): void =>
            assert.ok(fixture.dispatch("OnActivate", { X: x,
                Y: y }, viewer));
        use(164, 58, "one");
        use(164, 122, "two");
        use(112, 42, "one");
        use(112, 42, "two");
        const source = { Node: "a",
            Handle: "out" };
        assert.deepEqual(connected, [
            { Source: source,
                Target: { Node: "b",
                    Handle: "in" } },
            { Source: source,
                Target: { Node: "c",
                    Handle: "in" } }
        ]);

        await fixture.render({ ...props,
            Edges: [ { ...Link,
                Route: "straight" } ] });
        use(112, 42);
        use(164, 58);
        assert.equal(connected.length, 2);
        use(151, 54);
        use(164, 122);
        assert.deepEqual(reconnected, [ [ "a", { Source: source,
            Target: { Node: "c",
                Handle: "in" } } ] ]);
    }
    finally
    {
        await fixture.runtime.Dispose();
    }
});

test("dragging the node title and resize grip reports changes from each gesture's origin", async () =>
{
    const fixture = Fixture();
    try
    {
        const moved: Array<LocalPoint> = [];
        const sized: Array<Graph.Size> = [];
        await fixture.render({ Nodes: [ { ...A,
            OnMove: (point) => { moved.push(point); },
            OnResize: (size) => { sized.push(size); } } ] });
        const title = { X: 27,
            Y: 25 };
        assert.ok(fixture.dispatch("OnUseStart", title));
        assert.ok(fixture.dispatch("OnUseMove", title, "editor", { X: 30,
            Y: 29 }));
        assert.ok(fixture.dispatch("OnUseMove", title, "editor", { X: 33,
            Y: 33 }));
        assert.ok(fixture.dispatch("OnCancel", title));
        assert.ok(fixture.dispatch("OnUseMove", title, "editor", { X: 36,
            Y: 37 }));
        assert.deepEqual(moved, [ { X: 13,
            Y: 16 }, { X: 16,
            Y: 20 } ]);
        const grip = { X: 106,
            Y: 60 };
        assert.ok(fixture.dispatch("OnUseStart", grip));
        assert.ok(fixture.dispatch("OnUseMove", grip, "editor", { X: 13,
            Y: 20 }));
        assert.deepEqual(sized, [ { Width: 40,
            Height: 30 } ]);
    }
    finally
    {
        await fixture.runtime.Dispose();
    }
});
