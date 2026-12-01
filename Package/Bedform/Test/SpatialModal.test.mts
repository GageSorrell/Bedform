/**
 * Exercises imperative modal visibility, modal input routing and dimming in navigation sessions.
 *
 * @module bedform/Test/SpatialModal.test
 *
 * @file      SpatialModal.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable @typescript-eslint/typedef */

import * as Components from "../Source/Spatial/Components.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Navigation from "../Source/Spatial/Navigation.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

test("a route modal is centered, isolates input and fades its backdrop in both directions", async (context) =>
{
    const scene = new Scene();
    const viewer = { id: "viewer",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    const modal = React.createRef<Components.ModalHandle>();
    const Stack = Navigation.CreateStack<Record<"Home" | "Next", undefined>>();
    let actionCalls = 0;
    const body = (): React.ReactElement =>
    {
        const navigation = Stack.useNavigation();
        return React.createElement(Components.FramedPanel, { Height: 150,
            Width: 205,
            X: 10,
            Y: 20 },
        React.createElement(Components.Button, { OnActivate: () => modal.current!.Open() },
            React.createElement(Components.Text, null, "Launch")),
        React.createElement(Components.Column, { Height: 4 },
            React.createElement(Components.Modal, { Action: { Icon: Components.TabIcon.Close,
                Label: "Next",
                OnActivate: (): void =>
                {
                    actionCalls++;
                    navigation.push("Next");
                } },
            Title: "Confirm",
            ref: modal }, React.createElement(Components.Text, null, "Review this change."))));
    };

    root.Render(React.createElement(Stack.Session, { Dimension: "test:modal",
        InitialRoute: { Name: "Home" },
        Transition: false },
    React.createElement(Stack.Page, { Name: "Home" }, React.createElement(body)),
    React.createElement(Stack.Page, { Name: "Next" }, React.createElement(Components.Text, null, "Done"))));

    const items = () => root.Layout?.Items ?? [];
    const label = (value: string) => items().find((item) => item.Text?.Value === value);

    const control = (value: string) =>
    {
        const item = label(value)!;
        const point = { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 };
        const region = Pointer.Regions(root.Layout!, item.ViewId, point)[0]!;
        return Pointer.ControlOf(root.Layout!, region);
    };

    const click = (value: string): void =>
    {
        const target = control(value);
        assert.ok(target);
        (target.Props.OnActivate as (event: Components.Activation) => void)({
            Kind: "activate",
            TargetId: target.Id,
            ViewerId: viewer.id
        });
    };

    const backdrop = () => items().find((item) => item.ModalBackdrop);
    const alpha = () => (backdrop()?.Props.BackgroundColor as { alpha: number } | undefined)?.alpha ?? 0;
    await scene.System.Until(() => !!modal.current && !!label("Launch"));
    assert.equal(backdrop(), undefined);
    assert.equal(label("Close"), undefined);
    const before = root.Layout!.Views[0]!.Bounds;
    const parent = items().find((item) => item.Type === "bedform:FramedPanel")!;

    click("Launch");
    await scene.System.Until(() => !!label("Close"));
    const frame = items().find((item) => item.Type === parent.Type && item.Id !== parent.Id)!;
    assert.deepEqual(root.Layout!.Views[0]!.Bounds, before);
    assert.equal(frame.Bounds.Width, 128);
    assert.equal(frame.Bounds.X + frame.Bounds.Width / 2, parent.Bounds.X + parent.Bounds.Width / 2);
    assert.equal(frame.Bounds.Y + frame.Bounds.Height / 2, parent.Bounds.Y + parent.Bounds.Height / 2);
    assert.ok(frame.Depth > backdrop()!.Depth && backdrop()!.Depth > parent.Depth);
    assert.equal(control("Launch"), undefined);
    assert.equal(control("Close")!.Bounds.Y, control("Next")!.Bounds.Y);
    assert.equal(items().filter((item) => item.Type === "bedform:Image").length, 1);
    assert.ok(label("Confirm") && label("Review this change."));

    await scene.System.Until(() => alpha() === 0.3);
    await scene.System.Step();
    assert.equal(alpha(), 0.6 * (1 - 2 ** -2.5 / 2));
    await scene.System.Until(() => alpha() === 0.6);
    click("Close");
    await scene.System.Until(() => !label("Close") && alpha() === 0.3);
    assert.ok(control("Launch"));
    modal.current!.Open();
    await scene.System.Until(() => !!label("Close"));
    assert.ok(alpha() > 0 && alpha() < 0.6);
    modal.current!.Close();
    await scene.System.Until(() => !backdrop());
    assert.ok(control("Launch"));

    click("Launch");
    await scene.System.Until(() => !!label("Next") && alpha() === 0.6);
    click("Next");
    await scene.System.Until(() => !!label("Done") && !backdrop());
    assert.equal(actionCalls, 1);
    assert.equal(label("Close"), undefined);
    assert.equal(modal.current, null);
    assert.ok(items().every(Layout.InputAvailable));
    assert.deepEqual(scene.Errors, []);
});

test("a modal with no title, body or action only displays Close and uses the View center", async (context) =>
{
    const scene = new Scene();
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Audience: () => [],
        Shared: true });
    const ref = React.createRef<Components.ModalHandle>();
    const render = (Width: number): void => root.Render(React.createElement(Components.View, {
        Dimension: "test:modal",
        Height: 100,
        Width
    }, React.createElement(Components.Modal, { ref })));
    render(200);
    await scene.System.Until(() => !!ref.current && !!root.Layout);
    assert.equal(root.Layout!.Items.length, 1);

    ref.current!.Open();
    await scene.System.Until(() => root.Layout!.Views[0]!.ModalOpen === true);
    const modalFrame = () => root.Layout!.Items.find((item) => item.Type === "bedform:FramedPanel")!;
    assert.deepEqual(modalFrame().Bounds, { Height: 34,
        Width: 128,
        X: 36,
        Y: 33 });
    assert.deepEqual(root.Layout!.Items.flatMap((item) => item.Text?.Value ?? []), [ "Close" ]);

    render(240);
    await scene.System.Until(() => root.Layout!.Views[0]!.Bounds.Width === 240);
    assert.equal(modalFrame().Bounds.X, 56);
    assert.deepEqual(scene.Errors, []);
});
