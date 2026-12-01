/**
 * Tests retained widget navigation using the spatial renderer and recording surfaces.
 *
 * @module bedform/Test/SpatialNavigation.test
 *
 * @file      SpatialNavigation.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable @typescript-eslint/typedef */

import * as Components from "../Source/Spatial/Components.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Navigation from "../Source/Spatial/Navigation.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import { Scene, Text } from "./SpatialRuntimeHarness.mjs";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Parameterless and parameterized routes for the test widget.
 *
 * @category Testing
 * @since 1.0.0
 */
interface Routes
{
    readonly Home: undefined;
    readonly Detail: number;
    readonly Missing: undefined;
}

const Stack = Navigation.CreateStack<Routes>();
const A: Renderer.Viewer = { id: "a",
    isValid: true };
const B: Renderer.Viewer = { id: "b",
    isValid: true };
const C: Renderer.Viewer = { id: "c",
    isValid: true };

/**
 * Finds a retained host node even when it has no layout item.
 *
 * @category Testing
 * @since 1.0.0
 */
function HasNode(nodes: ReadonlyArray<Renderer.SurfaceNode>, id: number): boolean
{
    return nodes.some((node) => node.Id === id || HasNode(node.Children, id));
}

/**
 * Starts a strict spatial renderer and records the audience surfaces.
 *
 * @category Testing
 * @since 1.0.0
 */
function Fixture(): readonly [Scene, Renderer.Runtime]
{
    const scene = new Scene();
    scene.Players = [ A, B, C ];
    return [ scene, scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } }) ];
}

test("pages retain state, pause effects and leave layout and hits while covered", async (context) =>
{
    const [ scene, runtime ] = Fixture();
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Player: A });
    let controls!: Navigation.Controls<Routes>;
    let update!: React.Dispatch<React.SetStateAction<number>>;
    let shellMounts = 0;
    let created = 0;
    const live = new Map<number, string>();
    const Body = (): React.ReactElement =>
    {
        const route = Stack.useRoute();
        const [ count, setCount ] = React.useState(0);
        const [ identity ] = React.useState(() => ++created);
        React.useLayoutEffect(() =>
        {
            update = setCount;
        }, [ setCount ]);
        React.useEffect(() =>
        {
            live.set(identity, route.Name);
            return () =>
            {
                live.delete(identity);
            };
        }, [ identity, route.Name ]);
        return React.createElement(Components.Button, {
            Height: route.Name === "Home" ? 90 : 20,
            OnActivate: () => setCount((value) => value + 1),
            Width: route.Name === "Home" ? 100 : 40
        }, React.createElement(Components.Text, null, `${route.Name}:${route.Params}:${count}`));
    };

    const Shell = (): React.ReactElement =>
    {
        const navigation = Stack.useNavigation();
        React.useLayoutEffect(() =>
        {
            controls = navigation;
        }, [ navigation ]);
        React.useEffect(() =>
        {
            shellMounts++;
        }, []);
        return React.createElement(Components.Column, null,
            React.createElement(Components.Divider, { Height: 10,
                Width: 15 }),
            React.createElement(Navigation.Outlet));
    };

    const element = (InitialRoute: Navigation.Destination<Routes>): React.ReactElement =>
        React.createElement(Stack.Session, {
            Dimension: "test:navigation",
            InitialRoute,
            Shell: React.createElement(Shell),
            Transition: false,
            X: 5
        },
        React.createElement(Stack.Page, { Name: "Home" }, React.createElement(Body)),
        React.createElement(Stack.Page, { Name: "Detail" }, React.createElement(Body)));
    const frame = () => scene.Sessions[0]?.Frames.at(-1);
    const checkpoint = (label: string, identity: number, route: string) =>
        scene.System.Until(() => Text(frame()) === label && live.size === 1 && live.get(identity) === route);
    const button = () => root.Layout!.Items.find((item) => item.Props.OnActivate)!;
    root.Render(element({ Name: "Home" }));
    await checkpoint("Home:undefined:0", 1, "Home");
    assert.equal(controls.canGoBack, false);
    controls.goBack();
    await scene.System.Step();
    const homeId = button().Id;
    const view = root.Layout!.Views[0]!;
    assert.equal(view.Dimension, "test:navigation");
    assert.equal(view.Bounds.X, 5);
    assert.equal(view.Bounds.Width, 100);
    update(7);
    await checkpoint("Home:undefined:7", 1, "Home");

    assert.throws(() => controls.navigate("Missing"), /Unknown navigation page "Missing".*direct Page/u);
    controls.navigate("Detail", 1);
    await checkpoint("Detail:1:0", 2, "Detail");
    assert.equal(controls.canGoBack, true);
    assert.equal(root.Layout!.Views[0]!.Id, view.Id);
    assert.equal(root.Layout!.Views[0]!.Bounds.Width, 40);
    assert.equal(root.Layout!.Views[0]!.Bounds.Height, 30);
    assert.ok(!root.Layout!.Items.some((item) => item.Id === homeId));
    assert.ok(HasNode(frame()!.Nodes, homeId));
    assert.equal(Layout.HitTest(root.Layout!, view.Id, { X: 50,
        Y: 70 }).length, 0);

    update(5);
    await checkpoint("Detail:1:5", 2, "Detail");
    const detailId = button().Id;
    controls.navigate("Detail", 2);
    await checkpoint("Detail:2:5", 2, "Detail");
    assert.equal(button().Id, detailId);
    controls.push("Detail", 3);
    await checkpoint("Detail:3:0", 3, "Detail");
    const pushedId = button().Id;
    assert.notEqual(pushedId, detailId);
    controls.replace("Detail", 4);
    await checkpoint("Detail:4:0", 4, "Detail");
    assert.ok(!HasNode(frame()!.Nodes, pushedId));
    const replacedId = button().Id;
    controls.goBack();
    await checkpoint("Detail:2:5", 2, "Detail");
    assert.ok(!HasNode(frame()!.Nodes, replacedId));
    assert.equal(button().Id, detailId);
    controls.goBack();
    await checkpoint("Home:undefined:7", 1, "Home");
    assert.equal(button().Id, homeId);
    assert.equal(controls.canGoBack, false);

    const revision = frame()!.Revision;
    root.Render(element({ Name: "Detail",
        Params: 99 }));
    await scene.System.Until(() => frame()!.Revision > revision);
    assert.equal(Text(frame()), "Home:undefined:7");
    assert.equal(shellMounts, 1);
    assert.ok(scene.Sessions[0]!.Frames.every((entry) => entry.Layout?.Items.every((item) => !item.Motion)));
    assert.deepEqual(scene.Errors, []);
    await root.Unmount();
    assert.equal(live.size, 0);
});

test("shared history survives audience changes and private sessions stay independent", async (context) =>
{
    const [ scene, runtime ] = Fixture();
    context.after(() => runtime.Dispose());
    let audience = [ A, B ];
    const shared = Renderer.CreateRoot(runtime, { Audience: () => audience,
        Shared: true });
    const privateA = Renderer.CreateRoot(runtime, { Player: A });
    const privateB = Renderer.CreateRoot(runtime, { Player: B });
    const controls = new Map<string, Navigation.Controls<Routes>>();
    const Body = ({ Widget }: { readonly Widget: string }): React.ReactElement =>
    {
        const navigation = Stack.useNavigation();
        const route = Stack.useRoute();
        React.useLayoutEffect(() =>
        {
            controls.set(Widget, navigation);
        }, [ Widget, navigation ]);
        return React.createElement(Components.Text, null, `${Widget}:${route.Name}:${route.Params}`);
    };

    const mount = (root: Renderer.Root, Widget: string, InitialRoute: Navigation.Destination<Routes>) =>
        root.Render(React.createElement(Stack.Session, {
            Dimension: "test:navigation",
            InitialRoute,
            Transition: false
        },
        React.createElement(Stack.Page, { Name: "Home" }, React.createElement(Body, { Widget })),
        React.createElement(Stack.Page, { Name: "Detail" }, React.createElement(Body, { Widget }))));
    const presented = () => [ ...scene.Live ].map((surface) =>
        `${surface.Context.Viewer.id}:${Text(surface.Frames.at(-1))}`).sort();
    mount(shared, "shared", { Name: "Home" });
    mount(privateA, "private-a", { Name: "Home" });
    mount(privateB, "private-b", { Name: "Detail",
        Params: 4 });
    await scene.System.Until(() => presented().includes("b:private-b:Detail:4") &&
        presented().includes("a:private-a:Home:undefined") &&
        presented().includes("b:shared:Home:undefined"));
    controls.get("shared")!.push("Detail", 2);
    controls.get("private-a")!.push("Detail", 9);
    await scene.System.Until(() => presented().includes("b:shared:Detail:2") &&
        presented().includes("a:private-a:Detail:9"));
    assert.deepEqual(presented(), [
        "a:private-a:Detail:9", "a:shared:Detail:2", "b:private-b:Detail:4", "b:shared:Detail:2"
    ]);
    audience = [];
    await scene.System.Until(() => scene.Live.size === 2);
    audience = [ C ];
    await scene.System.Until(() => presented().includes("c:shared:Detail:2"));
    controls.get("shared")!.goBack();
    await scene.System.Until(() => presented().includes("c:shared:Home:undefined"));
    assert.deepEqual(presented(), [
        "a:private-a:Detail:9", "b:private-b:Detail:4", "c:shared:Home:undefined"
    ]);
    assert.deepEqual(scene.Errors, []);
});

test("invalid declarations report the offending page or shell contract", async (context) =>
{
    const [ scene, runtime ] = Fixture();
    context.after(() => runtime.Dispose());
    const page = React.createElement(Stack.Page, { Name: "Home" });
    const outlet = React.createElement(Navigation.Outlet);
    const session = (
        options: Partial<Navigation.SessionProps<Routes>>,
        ...pages: ReadonlyArray<React.ReactNode>
    ) =>
        React.createElement(Stack.Session, { Dimension: "test:navigation",
            InitialRoute: { Name: "Home" },
            ...options }, ...pages);
    const cases = [
        [ session({}, page, page), /Duplicate navigation page "Home"/u ],
        [ session({ InitialRoute: { Name: "Missing" } }, page), /Unknown navigation page "Missing"/u ],
        [ session({ Transition: { Duration: 0 } }, page), /positive whole Duration/u ],
        [ session({}, React.createElement(React.Fragment, null, page)), /must be direct Pages/u ],
        [
            session({ Shell: React.createElement(Components.Panel) }, page),
            /exactly one Navigation\.Outlet/u
        ],
        [ session({ Shell: React.createElement(React.Fragment, null, outlet, outlet) }, page),
            /exactly one Navigation\.Outlet/u ],
        [ outlet, /inside a Navigation Session's Shell/u ]
    ] as const;
    for (const [ element, message ] of cases)
    {
        const root = Renderer.CreateRoot(runtime, { Player: A });
        const before = scene.Errors.length;
        root.Render(element);
        await scene.System.Until(() => scene.Errors.length > before);
        assert.match(String(scene.Errors[before]!.Cause), message);
        await root.Unmount();
    }
});

/**
 * A widget with unequal page sizes and one stationary, interactive shell control.
 *
 * @category Testing
 * @since 1.0.0
 */
function Animated(transition?: Navigation.SessionProps<Routes>["Transition"], ready?: Promise<void>)
{
    const [ scene, runtime ] = Fixture();
    const root = Renderer.CreateRoot(runtime, { Player: A,
        StrictMode: true });
    const active = new Set<string>();
    let controls!: Navigation.Controls<Routes>;
    const Body = (): React.ReactElement =>
    {
        const route = Stack.useRoute();
        const home = route.Name === "Home";
        if (!home && ready)
        {
            React.use(ready);
        }

        const label = home ? "home" : `detail:${route.Params}`;
        React.useEffect(() =>
        {
            active.add(label);
            return () =>
            {
                active.delete(label);
            };
        }, [ label ]);
        return React.createElement(Components.Button, {
            Height: home ? 90 : 20,
            OnActivate: () => undefined,
            Width: home ? 100 : 40
        }, React.createElement(Components.Text, null, label));
    };

    const Shell = (): React.ReactElement =>
    {
        const navigation = Stack.useNavigation();
        React.useLayoutEffect(() =>
        {
            controls = navigation;
        }, [ navigation ]);
        return React.createElement(Components.Column, { Gap: 2 },
            React.createElement(Components.Button, { Height: 10,
                OnActivate: () => undefined,
                Width: 25 }),
            React.createElement(Navigation.Outlet));
    };

    const element = React.createElement(Stack.Session, {
        Dimension: "test:navigation",
        InitialRoute: { Name: "Home" },
        Shell: React.createElement(Shell),
        Transition: transition,
        X: 3
    },
    React.createElement(Stack.Page, { Name: "Home" }, React.createElement(Body)),
    React.createElement(Stack.Page, { Name: "Detail" }, React.createElement(Body)));
    root.Render(ready ? React.createElement(React.Suspense, { fallback: null }, element) : element);
    const buttons = (layout: Layout.Result | undefined = root.Layout) =>
        layout?.Items.filter((item) => item.Type === Kind.Button) ?? [];
    const phase = (name: Layout.Motion["Phase"], layout?: Layout.Result) =>
        buttons(layout).find((item) => item.Motion?.Phase === name);
    const frames = () => scene.Sessions[0]!.Frames;
    return { Active: active,
        Buttons: buttons,
        Controls: () => controls,
        Frames: frames,
        Phase: phase,
        Root: root,
        Runtime: runtime,
        Scene: scene };
}

test("default motion publishes all five eased ticks and a shared clip while the shell stays interactive",
    async (context) =>
    {
        const test = Animated();
        context.after(() => test.Runtime.Dispose());
        const { Scene: scene, Root: root } = test;
        await scene.System.Until(() => test.Active.has("home") && scene.Sessions[0]?.Frames.length > 0);
        const [ header, home ] = test.Buttons();
        assert.ok(header && home && !header.Motion && !home.Motion);
        const framesBefore = test.Frames().length;
        const navigation = test.Controls();
        navigation.navigate("Detail", 1);
        navigation.replace("Detail", 99);
        navigation.goBack();
        await scene.System.Until(() => test.Frames().slice(framesBefore).some((frame) =>
            test.Phase("incoming", frame.Layout)?.Motion?.Progress === 0));
        assert.deepEqual([ ...test.Active ].sort(), [ "detail:1", "home" ]);
        navigation.replace("Detail", 99);
        await scene.System.Until(() => !test.Active.has("home") && !test.Phase("incoming"));
        const samples = new Map<number, Renderer.SurfaceFrame>();
        for (const frame of test.Frames().slice(framesBefore))
        {
            const progress = test.Phase("incoming", frame.Layout)?.Motion?.Progress;
            if (progress !== undefined)
            {
                samples.set(progress, frame);
            }
        }

        assert.deepEqual([ ...samples.keys() ], [ 0, 0.2, 0.4, 0.6, 0.8, 1 ]);
        const clip = { Height: 20,
            Width: 40,
            X: 3,
            Y: 12 };
        for (const [ progress, frame ] of samples)
        {
            const layout = frame.Layout!;
            const incoming = test.Phase("incoming", layout)!;
            const outgoing = test.Phase("outgoing", layout)!;
            const eased = progress ** 2 * (3 - 2 * progress);
            assert.ok(Math.abs(incoming.Motion!.Opacity - eased) < 1e-12);
            assert.ok(Math.abs(outgoing.Motion!.Opacity - (1 - eased)) < 1e-12);
            assert.ok(Math.abs(incoming.Bounds.X - (3 + 12 * (1 - eased))) < 1e-12);
            assert.ok(Math.abs(outgoing.Bounds.X - (3 + 12 * eased)) < 1e-12);
            assert.deepEqual(incoming.Clip, clip);
            assert.deepEqual(outgoing.Clip, clip);
            assert.equal(outgoing.Id, home.Id);
            assert.equal(outgoing.Bounds.Width, 100);
            assert.equal(layout.Views[0]!.Bounds.Width, 40);
            assert.equal(layout.Views[0]!.Bounds.Height, 32);
            assert.deepEqual(test.Buttons(layout)[0]!.Bounds, header.Bounds);
            assert.deepEqual(Layout.HitTest(layout, header.ViewId, { X: 4,
                Y: 13 }).filter((item) => item.Type === header.Type), []);
            assert.equal(Layout.HitTest(layout, header.ViewId, { X: 4,
                Y: 1 })[0]?.Id, header.Id);
        }

        assert.equal(test.Controls().canGoBack, true);
        assert.equal(Text(test.Frames().at(-1)), "detail:1");
        assert.equal(test.Buttons()[1]!.Motion, undefined);
        const settled = test.Frames().length;
        test.Controls().navigate("Detail", 3);
        await scene.System.Until(() => Text(test.Frames().at(-1)) === "detail:3" &&
            test.Active.has("detail:3"));
        assert.ok(test.Frames().slice(settled).every((frame) => !test.Phase("outgoing", frame.Layout)));
        test.Controls().goBack();
        await scene.System.Until(() => test.Phase("incoming") !== undefined);
        assert.equal(test.Phase("incoming")!.Id, home.Id);
        await scene.System.Until(() => !test.Phase("incoming") && test.Active.has("home"));
        assert.equal(test.Controls().canGoBack, false);
        assert.equal(root.Disposed, false);
        assert.deepEqual(scene.Errors, []);
    });

test("custom timing applies to replace and disposing mid-motion clears both pages and the surface",
    async (context) =>
    {
        const test = Animated({ Duration: 2,
            Offset: -6 });
        context.after(() => test.Runtime.Dispose());
        const { Scene: scene, Root: root } = test;
        await scene.System.Until(() => test.Active.has("home") && scene.Sessions[0]?.Frames.length > 0);
        test.Controls().replace("Detail", 2);
        await scene.System.Until(() => test.Phase("incoming")?.Motion?.Progress === 0);
        assert.equal(test.Phase("incoming")!.Motion?.OffsetX, -6);
        assert.equal(test.Controls().canGoBack, false);
        await scene.System.Until(() => test.Phase("incoming")?.Motion?.Progress === 0.5);
        assert.equal(test.Phase("incoming")!.Motion?.Opacity, 0.5);
        assert.equal(test.Phase("outgoing")!.Motion?.OffsetX, -3);
        assert.deepEqual([ ...test.Active ].sort(), [ "detail:2", "home" ]);
        const outgoingId = test.Phase("outgoing")!.Id;
        await scene.System.Until(() => !test.Phase("incoming") && !test.Active.has("home"));
        assert.ok(!HasNode(test.Frames().at(-1)!.Nodes, outgoingId));
        test.Controls().replace("Home");
        await scene.System.Until(() => test.Phase("incoming")?.Motion?.Progress === 0.5);
        const frames = test.Frames().length;
        await root.Unmount();
        for (let tick = 0; tick < 4; tick++)
        {
            await scene.System.Step();
        }

        assert.equal(test.Active.size, 0);
        assert.equal(scene.Live.size, 0);
        assert.equal(test.Frames().length, frames);
        assert.deepEqual(scene.Errors, []);
    });

test("the clock starts at zero after a suspended destination commits", async (context) =>
{
    let resolve!: () => void;
    const ready = new Promise<void>((settle) =>
    {
        resolve = settle;
    });
    const test = Animated(undefined, ready);
    context.after(() => test.Runtime.Dispose());
    const { Scene: scene } = test;
    await scene.System.Until(() => test.Active.has("home") && scene.Sessions[0]?.Frames.length > 0);
    test.Controls().push("Detail", 7);
    for (let tick = 0; tick < 8; tick++)
    {
        await scene.System.Step();
    }

    assert.equal(Text(test.Frames().at(-1)), "home");
    assert.ok(test.Frames().every((frame) => !test.Phase("incoming", frame.Layout)));
    resolve();
    await scene.System.Until(() => test.Phase("incoming") !== undefined);
    assert.equal(test.Phase("incoming")!.Motion!.Progress, 0);
    await scene.System.Until(() => !test.Phase("incoming") && test.Active.has("detail:7"));
    assert.deepEqual(scene.Errors, []);
});
