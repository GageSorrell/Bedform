/**
 * Mounts the framed phone input prompts in a spatial View: the link QR image, the code, owner-only
 * Approve and Reject, Close, the end reason, and ending the session when the last prompt unmounts.
 *
 * @module bedform/Test/PhoneInputPrompt.test
 *
 * @file      PhoneInputPrompt.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures keep protocol fields in wire order and infer callback types from the contracts. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as Components from "../Source/Spatial/Components.js";
import * as PhoneInput from "../Source/Spatial/PhoneInput.js";
import * as Pointer from "../Source/Spatial/Pointer.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import { FakePlayer, Harness } from "./PhoneInputHarness.mjs";
import { LinkQr } from "../Source/Spatial/Internal/PhoneInput/Prompt.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

test("the keyboard prompt shows the code and QR, and only the owner can approve", async (context) =>
{
    const H = new Harness();
    const scene = new Scene();
    const viewer = { id: "owner",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    const ends: Array<string> = [];
    const session = PhoneInput.CreateLiveKeyboardSession({
        Player: new FakePlayer("owner"),
        AddonId: "example:notes",
        DisplayName: "Notes",
        OnInput: () => undefined,
        OnEnd: (Reason) => void ends.push(Reason)
    });
    const socket = await H.Ready();
    const id = H.Opened(socket, "7KQ2M9X");
    root.Render(React.createElement(Components.View, { Dimension: "test:phone",
        Width: 220,
        Height: 260 }, session.Prompt));

    const items = () => root.Layout?.Items ?? [];
    const label = (Value: string) => items().find((Item) => Item.Text?.Value === Value);
    const press = (Value: string, ViewerId: string): void =>
    {
        const item = label(Value)!;
        const point = { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 };
        const region = Pointer.Regions(root.Layout!, item.ViewId, point)[0]!;
        const control = Pointer.ControlOf(root.Layout!, region)!;
        (control.Props.OnActivate as (event: Components.Activation) => void)({
            Kind: "activate",
            TargetId: control.Id,
            ViewerId
        });
    };

    await scene.System.Until(() => !!label("7KQ2M9X"));
    assert.ok(label("Notes asks for phone typing"));
    assert.ok(items().some((Item) => Item.Type === "bedform:FramedPanel"));
    const qr = items().find((Item) => Item.Type === "bedform:Image");
    assert.ok(qr);
    assert.deepEqual([ ...qr.Props.Source as Uint8Array ], [ ...LinkQr("https://bedform.dev/7KQ2M9X").Png ]);

    socket.Deliver({ type: "status",
        session: id,
        status: "claimed",
        proof: "4821" });
    await scene.System.Until(() => !!label("4821"));
    press("Approve", "intruder");
    assert.equal(socket.Of("approve", id).length, 0);
    press("Approve", "owner");
    assert.equal(socket.Of("approve", id).length, 1);

    socket.Deliver({ type: "status",
        session: id,
        status: "approved" });
    await scene.System.Until(() => !!label("Type on your phone."));
    press("Close", "owner");
    await scene.System.Until(() => !!label(PhoneInput.ReasonText.closed_in_game));
    assert.deepEqual(ends, [ "closed_in_game" ]);
    assert.deepEqual(socket.Of("terminate", id).map((Frame) => Frame.reason), [ "closed_in_game" ]);
    H.Dispose();
});

test("rejecting the image proof ends the request, and unmounting ends another", async (context) =>
{
    const H = new Harness();
    const scene = new Scene();
    const viewer = { id: "owner",
        isValid: true };
    scene.Players = [ viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    context.after(() => runtime.Dispose());
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    const request = PhoneInput.RequestPhoneImage({
        Player: new FakePlayer("owner"),
        AddonId: "example:gallery",
        DisplayName: "Gallery",
        Purpose: "A picture for your easel",
        OnImage: () => undefined
    });
    const socket = await H.Ready();
    const id = H.Opened(socket);
    const view = (Child: React.ReactElement | null) =>
        React.createElement(Components.View, { Dimension: "test:phone",
            Width: 220,
            Height: 260 }, Child);
    root.Render(view(React.createElement(PhoneInput.PhoneImagePrompt, { Session: request })));
    const items = () => root.Layout?.Items ?? [];
    const label = (Value: string) => items().find((Item) => Item.Text?.Value === Value);
    await scene.System.Until(() => !!label("A picture for your easel"));
    assert.ok(items().some((Item) => Item.Text?.Value.includes("screened on the phone")));

    socket.Deliver({ type: "status",
        session: id,
        status: "claimed",
        proof: "1111" });
    await scene.System.Until(() => !!label("Reject"));
    const item = label("Reject")!;
    const region = Pointer.Regions(root.Layout!, item.ViewId,
        { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 })[0]!;
    const control = Pointer.ControlOf(root.Layout!, region)!;
    (control.Props.OnActivate as (event: Components.Activation) => void)({
        Kind: "activate",
        TargetId: control.Id,
        ViewerId: "owner"
    });
    assert.equal(request.Status.State, "rejected");
    assert.equal(request.Status.Reason, "proof_rejected");

    const second = PhoneInput.RequestPhoneImage({
        Player: new FakePlayer("owner"),
        AddonId: "example:gallery",
        DisplayName: "Gallery",
        OnImage: () => undefined
    });
    H.Opened(socket);
    root.Render(view(second.Prompt));
    await scene.System.Until(() => items().some((Item) => Item.Type === "bedform:Image"));
    root.Render(view(null));
    await scene.System.Until(() => second.Status.State === "closed");
    assert.equal(second.Status.Reason, "prompt_disposed");
    H.Dispose();
});
