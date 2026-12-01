/**
 * Qualifies spatial text fields: Input and TextArea composition and editing displays, single-line and
 * row-limited text overflow, modal editor routing through the interaction router, and the default
 * native form editor.
 *
 * @module bedform/Test/SpatialTextField.test
 *
 * @file      SpatialTextField.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures keep props in reading order and infer callback types from public contracts. */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as C from "../Source/Spatial/Components.js";
import * as Interaction from "../Source/Spatial/Interaction.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import * as TextEditor from "../Source/Spatial/TextEditor.js";
import type { Activation, EditOutcome } from "../Source/Spatial/ComponentTypes.js";
import { InternalProp, Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import type { Node } from "../Source/Spatial/Internal/Surface.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

let Next = 0;
const World = "test:world";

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
 * Creates a Text node with one scalar child.
 *
 * @category Testing
 * @since 1.0.0
 */
function T(value: string, props: Record<string, unknown> = {}): Node
{
    return N(Kind.Text, props, [ { Id: ++Next,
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
function V(children: Array<Node>): Node
{
    return N(Kind.View, { Dimension: World,
        Transform: { position: { x: 0,
            y: 10,
            z: 0 },
        rotation: { x: 0,
            y: 0,
            z: 0,
            w: 1 } } }, children);
}

/**
 * Builds a ray that reaches a View's local point from its visible side.
 *
 * @category Testing
 * @since 1.0.0
 */
function Aim(view: Layout.View, point: Layout.Point): Pointer.Ray
{
    const target = Layout.Project(view, point);
    const base = Layout.Project(view, { X: 0,
        Y: 0 });
    const tip = Layout.Project(view, { X: 0,
        Y: 0 }, 1);
    const origin = {
        x: target.x + (tip.x - base.x) * 2,
        y: target.y + (tip.y - base.y) * 2,
        z: target.z + (tip.z - base.z) * 2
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
 * A player fake whose view ray a test sets directly.
 *
 * @category Testing
 * @since 1.0.0
 */
class Player implements Interaction.Player
{
    readonly isValid = true;
    readonly dimension = { id: World };
    Held: string | undefined;
    constructor(readonly id: string, public Ray: Pointer.Ray)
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
 * A committed layout source over host nodes.
 *
 * @category Testing
 * @since 1.0.0
 */
class Source implements Pointer.Source
{
    Layout: Layout.Result | undefined;
    constructor(readonly Nodes: Array<Node>, public Audience: Array<string>)
    {
        this.Layout = Layout.Compute(Nodes);
    }

    Recompute()
    {
        this.Layout = Layout.Compute(this.Nodes, (this.Layout?.Revision ?? 0) + 1);
    }

    Item(node: Node): Layout.Item
    {
        return this.Layout!.Items.find((item) => item.Id === node.Id)!;
    }

    At(node: Node): Pointer.Ray
    {
        const box = this.Item(node).Bounds;
        return Aim(this.Layout!.Views[0]!, { X: box.X + box.Width / 2,
            Y: box.Y + box.Height / 2 });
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
    readonly beforeEvents = { playerInteractWithEntity: new Signal<Interaction.InteractEvent>() };
    readonly afterEvents = {
        itemStartUse: new Signal<Interaction.ItemUseEvent>(),
        itemReleaseUse: new Signal<Interaction.ItemUseEvent>(),
        itemStopUse: new Signal<Interaction.ItemUseEvent>(),
        itemCompleteUse: new Signal<Interaction.ItemUseEvent>(),
        playerLeave: new Signal<Interaction.LeaveEvent>(),
        playerDimensionChange: new Signal<Interaction.DimensionEvent>()
    };

    readonly getAllPlayers = () => this.Players;
}

/**
 * One request received by the recording editor, with controls to settle it.
 *
 * @category Testing
 * @since 1.0.0
 */
interface Opened extends TextEditor.Request {
    readonly Settle: (result: TextEditor.Result) => void;
    Closed: boolean;
}

/**
 * Creates an editor that records requests and settles only when a test or Close does.
 *
 * @category Testing
 * @since 1.0.0
 */
function RecordingEditor()
{
    const opened: Array<Opened> = [];
    const editor: TextEditor.Editor = (request) =>
    {
        let settle!: (result: TextEditor.Result) => void;
        const result = new Promise<TextEditor.Result>((resolve) =>
        {
            settle = resolve;
        });
        const entry: Opened = { ...request,
            Settle: settle,
            Closed: false };
        opened.push(entry);
        return { Result: result,
            Close: () =>
            {
                entry.Closed = true;
                settle({ Outcome: "cancel",
                    Value: request.Value });
            } };
    };

    return { Opened: opened,
        Editor: editor };
}

/**
 * Records text field callbacks in order.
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
            OnFocus: named("focus"),
            OnInput: named("input"),
            OnChange: named("change"),
            OnBlur: named("blur")
        } };
}

/**
 * Starts a manually stepped tracker and router over one source.
 *
 * @category Testing
 * @since 1.0.0
 */
function Setup(source: Source, options: Partial<Interaction.Configuration> = {})
{
    const native = new Native();
    const errors: Array<Error> = [];
    const runs: Array<() => void> = [];
    const tracker = Pointer.Start({
        World: native,
        System: { runInterval: () => 1,
            clearRun: () => undefined },
        Sources: () => [ source ],
        Draw: () => undefined,
        Occlusion: false,
        HeldItem: (player) => (player as Player).Held,
        OnError: (error) => errors.push(error)
    });
    const router = Interaction.Start({
        World: native,
        System: { run: (callback) => runs.push(callback),
            clearRun: () => undefined },
        Pointer: tracker,
        Proxies: false,
        Sweep: [],
        HeldItem: (player) => (player as Player).Held,
        OnError: (error) => errors.push(error),
        ...options
    });
    return { Native: native,
        Tracker: tracker,
        Router: router,
        Errors: errors,
        Join: (id: string, ray: Pointer.Ray) =>
        {
            const player = new Player(id, ray);
            native.Players.push(player);
            tracker.Update();
            return player;
        },
        Step: () => tracker.Update(),
        Dispose: () =>
        {
            router.Dispose();
            tracker.Dispose();
        } };
}

/**
 * Lets settled editor promises deliver their callbacks.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Flush(): Promise<void>
{
    await new Promise<void>((resolve) => setImmediate(resolve));
}

test("using an Input opens one editor and routes focus, drafts, confirmation and blur", async () =>
{
    const spy = Spy();
    const recording = RecordingEditor();
    const input = N(Kind.Input, { Width: 100,
        Height: 20,
        Value: "hi",
        Placeholder: "Name",
        EditorTitle: "Rename",
        MaxLength: 8,
        ...spy.Props });
    const source = new Source([ V([ input ]) ], [ "p" ]);
    const run = Setup(source, { TextEditor: recording.Editor });
    const p = run.Join("p", source.At(input));
    assert.equal(run.Router.Activate(p), true);
    assert.deepEqual(spy.Names(), [ "activate", "focus" ]);
    assert.equal(recording.Opened.length, 1);
    const request = recording.Opened[0]!;
    assert.equal(request.Player, p);
    assert.equal(request.Value, "hi");
    assert.equal(request.Title, "Rename");
    assert.equal(request.Label, "Name", "the placeholder labels the text box without EditorLabel");
    assert.equal(request.Multiline, false);
    assert.equal(request.MaxLength, 8);
    assert.equal(run.Router.Editing("p")?.TargetId, input.Id);

    assert.equal(run.Router.Activate(p), true);
    assert.equal(recording.Opened.length, 1, "a player has at most one editor open");

    request.OnInput("hey");
    assert.deepEqual(spy.Calls.at(-1), { Name: "input",
        Event: spy.Calls[1]!.Event,
        Value: "hey" });
    request.Settle({ Outcome: "confirm",
        Value: "hey!" });
    await Flush();
    assert.deepEqual(spy.Names().slice(-2), [ "change", "blur" ]);
    assert.equal(spy.Calls.at(-2)!.Value, "hey!");
    assert.equal(spy.Calls.at(-1)!.Value, "confirm" satisfies EditOutcome);
    assert.equal(run.Router.Editing("p"), undefined);
    request.OnInput("late");
    assert.notEqual(spy.Names().at(-1), "input", "a closed editor's drafts are ignored");
    assert.deepEqual(run.Errors, []);
    run.Dispose();
});

test("editors close when their field is disabled, their player leaves or the router stops", async () =>
{
    const spy = Spy();
    const recording = RecordingEditor();
    const area = N(Kind.TextArea, { Width: 100,
        Height: 40,
        Value: "",
        ...spy.Props });
    const source = new Source([ V([ area ]) ], [ "p", "q" ]);
    const run = Setup(source, { TextEditor: recording.Editor });
    const p = run.Join("p", source.At(area));
    run.Router.Activate(p);
    assert.equal(recording.Opened[0]!.Multiline, true);
    assert.equal(recording.Opened[0]!.Title, TextEditor.DefaultText.Title);
    assert.equal(recording.Opened[0]!.Label, TextEditor.DefaultText.Label);

    (area as { Props: Record<string, unknown> }).Props = { ...area.Props,
        Disabled: true };
    source.Recompute();
    run.Step();
    await Flush();
    assert.equal(recording.Opened[0]!.Closed, true);
    assert.deepEqual(spy.Names(), [ "activate", "focus", "blur" ]);
    assert.equal(spy.Calls.at(-1)!.Value, "removed");

    (area as { Props: Record<string, unknown> }).Props = { ...area.Props,
        Disabled: false };
    source.Recompute();
    run.Step();
    const q = run.Join("q", source.At(area));
    run.Router.Activate(p);
    run.Router.Activate(q);
    assert.equal(recording.Opened.length, 3, "each player opens an editor of their own");
    run.Native.Players = run.Native.Players.filter((player) => player !== p);
    run.Native.afterEvents.playerLeave.Fire({ playerId: "p" });
    assert.equal(spy.Calls.at(-1)!.Value, "disconnect");
    assert.equal(spy.Calls.at(-1)!.Event.ViewerId, "p");
    run.Router.Dispose();
    assert.equal(spy.Calls.at(-1)!.Value, "disposed");
    assert.equal(spy.Calls.at(-1)!.Event.ViewerId, "q");
    await Flush();
    assert.equal(spy.Names().filter((name) => name === "blur").length, 3, "each editor ends once");
    assert.deepEqual(run.Errors, []);
    run.Tracker.Dispose();
});

test("moving a text field suspends drafts and closes its modal editor", async () =>
{
    const spy = Spy();
    const recording = RecordingEditor();
    const input = N(Kind.Input, { Width: 100,
        Height: 20,
        Value: "hi",
        ...spy.Props });
    const page = N(Kind.NavigationPage, {}, [ input ]);
    const source = new Source([ V([ N(Kind.NavigationOutlet, {}, [ page ]) ]) ], [ "p" ]);
    const run = Setup(source, { TextEditor: recording.Editor });
    try
    {
        const player = run.Join("p", source.At(input));
        assert.equal(run.Router.Activate(player), true);
        (page as { Props: Record<string, unknown> }).Props = {
            [InternalProp.PageMotion]: { Phase: "incoming",
                Timing: { Duration: 5,
                    Offset: 0 } }
        };
        source.Recompute();
        recording.Opened[0]!.OnInput("late");
        assert.deepEqual(spy.Names(), [ "activate", "focus" ]);
        run.Step();
        await Flush();
        assert.equal(recording.Opened[0]!.Closed, true);
        assert.equal(run.Router.Editing("p"), undefined);
        assert.equal(run.Router.Activate(player), false);
        assert.deepEqual(spy.Names(), [ "activate", "focus", "blur" ]);
        assert.equal(spy.Calls.at(-1)!.Value, "removed");
        assert.deepEqual(run.Errors, []);
    }
    finally
    {
        run.Dispose();
    }
});

test("text fields without a configured editor report one error and still activate", () =>
{
    const spy = Spy();
    const input = N(Kind.Input, { Width: 100,
        Height: 20,
        Value: "",
        ...spy.Props });
    const source = new Source([ V([ input ]) ], [ "p" ]);
    const run = Setup(source);
    const p = run.Join("p", source.At(input));
    run.Router.Activate(p);
    run.Router.Activate(p);
    assert.deepEqual(spy.Names(), [ "activate", "activate" ]);
    assert.equal(run.Errors.length, 1);
    assert.match(run.Errors[0]!.message, /TextEditor/u);
    run.Dispose();
});

test("single-line text keeps its head, or the longest fitting tail of a live draft", () =>
{
    const value = "abcdefghijklmnopqrstuvwxyz";
    const head = T(value, { [InternalProp.MaxLines]: 1,
        [InternalProp.Keep]: "start" });
    const tail = T(value, { [InternalProp.MaxLines]: 1,
        [InternalProp.Keep]: "end" });
    const rows = T(`${value} ${value}`, { [InternalProp.MaxLines]: 2,
        [InternalProp.Keep]: "end" });
    const layout = Layout.Compute([ V([ N(Kind.Column, { Width: 30,
        Align: "stretch" }, [ head, tail, rows ]) ]) ]);
    const lines = (node: Node) => layout.Items.find((item) => item.Id === node.Id)!.Text!.Lines;
    const [ first ] = lines(head);
    assert.equal(lines(head).length, 1);
    assert.equal(first!.Start, 0);
    assert.ok(first!.Width <= 30 && first!.Length < value.length);
    const [ last ] = lines(tail);
    assert.equal(lines(tail).length, 1);
    assert.ok(last!.Start > 0 && last!.Width <= 30);
    assert.equal(last!.Start + last!.Length, value.length, "the tail ends with the text");
    assert.ok(last!.Length >= first!.Length - 1, "the tail fills the line");
    const kept = lines(rows);
    assert.equal(kept.length, 2);
    assert.equal(kept[0]!.Y, 0, "kept rows start at the top of the field");
    assert.equal(kept[1]!.Start + kept[1]!.Length, value.length * 2 + 1);
    const item = layout.Items.find((entry) => entry.Id === rows.Id)!;
    assert.equal(item.Bounds.Height, kept[1]!.Y + kept[1]!.Height);
});

/**
 * Renders a field in a themed View against the shared renderer.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Fixture(element: React.ReactNode)
{
    const scene = new Scene();
    const viewer = { id: "viewer",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    root.Render(React.createElement(C.ThemeProvider, { theme: "dark" },
        React.createElement(C.View, { Dimension: World,
            Width: 200 }, element)));
    await scene.System.Until(() => !!root.Layout || root.Disposed || scene.Errors.length > 0);
    const parts = () =>
    {
        const items = root.Layout!.Items;
        const host = items.find((item) => item.Type === Kind.Input || item.Type === Kind.TextArea)!;
        const surface = items.find((item) => item.ParentId === host.Id)!;
        const text = items.find((item) => item.ParentId === surface.Id)!;
        return { Host: host,
            Surface: surface,
            Text: text.Text!.Value,
            Color: text.Props.Color };
    };

    /* Calls a routed host callback and waits for the next committed layout. */
    const route = async (key: string, ...values: Array<unknown>) =>
    {
        const previous = root.Layout!.Revision;
        const host = parts().Host;
        const event = { Kind: "activate",
            TargetId: host.Id,
            ViewerId: "viewer" };
        (host.Props[key] as (...values: Array<unknown>) => void)(...values, event);
        await scene.System.Until(() => root.Layout!.Revision > previous);
    };

    return { Scene: scene,
        Runtime: runtime,
        Parts: parts,
        Route: route };
}

test("an Input draws its value, placeholder and live draft with a caret", async () =>
{
    const changes: Array<string> = [];
    const fixture = await Fixture(React.createElement(C.Input, { Value: "",
        Placeholder: "Name",
        OnChange: (value) => changes.push(value) }));
    const tokens = C.Theme.Dark.Field;
    let parts = fixture.Parts();
    assert.equal(parts.Host.Bounds.Width, C.TextFieldSize.Input.Width);
    assert.equal(parts.Host.Bounds.Height, C.TextFieldSize.Input.Height);
    assert.equal(parts.Text, "Name");
    assert.equal(parts.Color, tokens.Placeholder);
    assert.equal(parts.Host.Props.BackgroundColor, tokens.Border);
    assert.equal(parts.Surface.Props.BackgroundColor, tokens.Surface);

    await fixture.Route("OnFocus");
    parts = fixture.Parts();
    assert.equal(parts.Text, C.Caret, "an empty live draft shows only the caret");
    assert.equal(parts.Host.Props.BackgroundColor, tokens.ActiveBorder);
    await fixture.Route("OnInput", "Alex§l\u0000\nB");
    assert.equal(fixture.Parts().Text, `Alex B${C.Caret}`, "drafts render literally on one line");
    (fixture.Parts().Host.Props.OnChange as (value: string, event: unknown) => void)("Alex", {});
    assert.deepEqual(changes, [ "Alex" ]);
    await fixture.Route("OnBlur", "confirm");
    parts = fixture.Parts();
    assert.equal(parts.Text, "Name", "the committed Value is shown again after the editor closes");
    assert.equal(parts.Host.Props.BackgroundColor, tokens.Border);
    assert.deepEqual(fixture.Scene.Errors, []);
    await fixture.Runtime.Dispose();
});

test("unchanged and concealed fields hide drafts, and concealed differs from disabled", async () =>
{
    const tokens = C.Theme.Dark.Field;
    const unchanged = await Fixture(React.createElement(C.Input, { Value: "secret",
        EditingDisplay: "unchanged" }));
    await unchanged.Route("OnFocus");
    await unchanged.Route("OnInput", "typed");
    let parts = unchanged.Parts();
    assert.equal(parts.Text, "secret");
    assert.equal(parts.Host.Props.BackgroundColor, tokens.Border, "the field's look does not change");
    await unchanged.Runtime.Dispose();

    const concealed = await Fixture(React.createElement(C.TextArea, { Value: "secret",
        EditingDisplay: "concealed" }));
    parts = concealed.Parts();
    assert.equal(parts.Host.Bounds.Height, 2 * (tokens.BorderWidth + tokens.Padding / 2) + 4 * 10);
    assert.equal(parts.Host.Bounds.Width, C.TextFieldSize.TextArea.Width);
    await concealed.Route("OnFocus");
    await concealed.Route("OnInput", "typed");
    parts = concealed.Parts();
    assert.equal(parts.Text, C.ConcealedText);
    assert.equal(parts.Color, tokens.PendingForeground);
    assert.equal(parts.Surface.Props.BackgroundColor, tokens.PendingSurface);
    assert.equal(parts.Host.Props.BackgroundColor, tokens.ActiveBorder);
    await concealed.Runtime.Dispose();

    const disabled = await Fixture(React.createElement(C.TextArea, { Value: "secret",
        Disabled: true }));
    parts = disabled.Parts();
    assert.equal(parts.Text, "secret");
    assert.equal(parts.Color, tokens.DisabledForeground);
    assert.equal(parts.Surface.Props.BackgroundColor, tokens.DisabledSurface);
    assert.equal(parts.Host.Props.BackgroundColor, tokens.DisabledBorder);
    assert.notEqual(tokens.DisabledSurface, tokens.PendingSurface);
    assert.notEqual(tokens.DisabledBorder, tokens.ActiveBorder);
    await disabled.Runtime.Dispose();
});

test("text fields reject children and invalid editor props", async () =>
{
    for (const [ element, message ] of [
        [
            React.createElement(C.Input, { Value: "x" }, React.createElement(C.Text, null, "no")),
            /children/u
        ],
        [ React.createElement(C.Input, { Value: 3 as unknown as string }), /string Value/u ],
        [ React.createElement(C.TextArea, { Value: "",
            Rows: 0 }), /Rows/u ],
        [ React.createElement(C.Input, { Value: "",
            MaxLength: 1.5 }), /MaxLength/u ],
        [ React.createElement(C.Input, { Value: "",
            EditingDisplay: "hidden" as unknown as C.EditingDisplay }), /EditingDisplay/u ]
    ] as const)
    {
        const fixture = await Fixture(element);
        await fixture.Scene.System.Until(() => fixture.Scene.Errors.length > 0);
        const cause = fixture.Scene.Errors[0]!.Cause;
        assert.match(cause instanceof Error ? cause.message : String(cause), message);
        await fixture.Runtime.Dispose();
    }
});

/**
 * A native observable string fake.
 *
 * @category Testing
 * @since 1.0.0
 */
class Observable implements TextEditor.ObservableString
{
    readonly Listeners = new Set<(data: string) => void>();
    constructor(public Data: string, readonly Options: TextEditor.ServerUI.ObservableOptions)
    {
    }

    getData()
    {
        return this.Data;
    }

    setData(data: string)
    {
        if (data !== this.Data)
        {
            this.Data = data;
            for (const listener of [ ...this.Listeners ])
            {
                listener(data);
            }
        }
    }

    subscribe(callback: (data: string) => void)
    {
        this.Listeners.add(callback);
        return callback;
    }

    unsubscribe(callback: (data: string) => void)
    {
        return this.Listeners.delete(callback);
    }
}

/**
 * A native CustomForm fake that records its controls and resolves show when closed.
 *
 * @category Testing
 * @since 1.0.0
 */
class Form implements TextEditor.Form
{
    static Last: Form | undefined;
    static Throws = false;
    readonly Controls: Array<{ Kind: string;
        Label: string;
        Value: unknown; }> = [];

    Showing = false;
    Resolve: ((reason: string) => void) | undefined;
    constructor(readonly Player: unknown, readonly Title: string)
    {
        Form.Last = this;
    }

    textField(label: string, text: never)
    {
        this.Controls.push({ Kind: "text",
            Label: label,
            Value: text });
    }

    button(label: string, onClick: () => void)
    {
        this.Controls.push({ Kind: "button",
            Label: label,
            Value: onClick });
    }

    show()
    {
        if (Form.Throws)
        {
            throw new Error("busy engine");
        }

        this.Showing = true;
        return new Promise<string>((resolve) =>
        {
            this.Resolve = resolve;
        });
    }

    close()
    {
        if (!this.Showing)
        {
            throw new Error("not shown");
        }

        this.Showing = false;
        this.Resolve!("ServerClosed");
    }

    isShowing()
    {
        return this.Showing;
    }

    Click(label: string)
    {
        (this.Controls.find((control) => control.Label === label)!.Value as () => void)();
    }

    get Text(): Observable
    {
        return this.Controls[0]!.Value as Observable;
    }
}

test("the default editor shows a text box with Confirm and Cancel and limits drafts", async () =>
{
    const editor = TextEditor.Create({ CustomForm: Form,
        ObservableString: Observable });
    const inputs: Array<string> = [];
    const player = { id: "p" };
    const open = (value = "abc") => editor({ Player: player,
        Value: value,
        Multiline: false,
        Title: "Rename",
        Label: "Name",
        MaxLength: 5,
        OnInput: (draft) => inputs.push(draft) });

    const confirmed = open();
    const form = Form.Last!;
    assert.equal(form.Player, player);
    assert.equal(form.Title, "Rename");
    assert.deepEqual(form.Controls.map((control) => [ control.Kind, control.Label ]),
        [ [ "text", "Name" ], [ "button", "Confirm" ], [ "button", "Cancel" ] ]);
    assert.equal(form.Text.Options.clientWritable, true);
    form.Text.setData("abcd");
    form.Text.setData("abcdefg");
    assert.deepEqual(inputs, [ "abcd", "abcde" ], "overlong drafts are written back truncated");
    assert.equal(form.Text.getData(), "abcde");
    form.Click("Confirm");
    assert.deepEqual(await confirmed.Result, { Outcome: "confirm",
        Value: "abcde" });
    assert.equal(form.Text.Listeners.size, 0);

    const cancelled = open();
    Form.Last!.Text.setData("zz");
    Form.Last!.Click("Cancel");
    assert.deepEqual(await cancelled.Result, { Outcome: "cancel",
        Value: "abc" });

    const dismissed = open("abcdefgh");
    assert.equal(Form.Last!.Text.getData(), "abcde", "the initial value is limited too");
    Form.Last!.Resolve!("ClientClosed");
    assert.equal((await dismissed.Result).Outcome, "cancel");

    const busy = open();
    Form.Last!.Resolve!("UserBusy");
    assert.equal((await busy.Result).Outcome, "busy");

    const closed = open();
    closed.Close();
    closed.Close();
    assert.equal((await closed.Result).Outcome, "cancel");

    Form.Throws = true;
    try
    {
        const failed = await open().Result;
        assert.equal(failed.Outcome, "error");
        assert.match(String(failed.Error), /busy engine/u);
    }
    finally
    {
        Form.Throws = false;
    }

    assert.equal(TextEditor.Limit("ab😀", 3), "ab", "surrogate pairs are never split");
    assert.throws(() => TextEditor.Create({} as TextEditor.ServerUI), TypeError);
    assert.throws(() => TextEditor.Create({ CustomForm: Form,
        ObservableString: Observable }, { Confirm: "" }),
    TypeError);
});
