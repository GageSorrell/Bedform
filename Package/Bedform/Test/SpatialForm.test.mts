/**
 * Exercises spatial Field layout, typed control bindings and submission through committed widgets.
 *
 * @module bedform/Test/SpatialForm.test
 *
 * @file      SpatialForm.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import { Components as C, Form, React, Renderer } from "../Source/Spatial/index.js";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const Viewer = { id: "spatial-form",
    isValid: true };
const Event: C.Activation = { Kind: "activate",
    TargetId: 0,
    ViewerId: Viewer.id };

/**
 * Mounts a form with all three built-in value types on the strict spatial host.
 *
 * @category Testing
 * @since 1.0.0
 */
async function Fixture(onSubmit: Form.Options<{ Name: string;
    Volume: number;
    Enabled: boolean }>["OnSubmit"])
{
    const scene = new Scene();
    scene.Players = [ Viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: Viewer });
    let state: Form.State<{ Name: string;
        Volume: number;
        Enabled: boolean }> | undefined;

    /**
     * Renders controlled widgets and retains their committed form state for assertions.
     *
     * @category Testing
     * @since 1.0.0
     */
    function Sample(): React.ReactElement
    {
        const form = Form.useForm({
            InitialValues: { Name: "",
                Volume: 5,
                Enabled: false },
            OnSubmit: onSubmit,
            Validate: (values) => ({
                Name: values.Name.trim() ? { Status: "success" } : { Status: "error",
                    Message: "Enter a name" },
                Volume: { Status: "warn",
                    Message: "Check the volume" }
            })
        });
        const name = Form.useField(form, "Name");
        const volume = Form.useField(form, "Volume");
        const enabled = Form.useField(form, "Enabled");
        const submit = Form.useSubmit(form);
        React.useLayoutEffect(() =>
        {
            state = form;
        }, [ form ]);
        return React.createElement(C.View, { Dimension: "test:world",
            Width: 150 },
        React.createElement(C.Field, { Label: "Name",
            Subtitle: "Public display name",
            Status: name.Status,
            Message: name.Message,
            children: React.createElement(C.Input, { Value: name.Value,
                OnChange: name.OnChange }) }),
        React.createElement(C.Field, { Label: "Volume",
            Status: volume.Status,
            Message: volume.Message,
            children: React.createElement(C.Slider, { Value: volume.Value,
                OnChange: volume.OnChange,
                Max: 10 }) }),
        React.createElement(C.Field, { Label: "Enabled",
            children: React.createElement(C.Toggle, { Checked: enabled.Value,
                OnChange: enabled.OnChange }) }),
        React.createElement(C.Button, submit, React.createElement(C.Text, null, "Save")));
    }

    root.Render(React.createElement(Sample));
    await scene.System.Until(() => root.Layout !== undefined || scene.Errors.length > 0);
    assert.deepEqual(scene.Errors, []);
    return { root,
        runtime,
        scene,
        get State() { return state!; } };
}

test("Field lays out labels and feedback while preserving committed controls", async () =>
{
    const calls: Array<unknown> = [];
    const fixture = await Fixture((values, event) =>
    {
        calls.push([ values, event ]);
    });
    const { root, runtime, scene } = fixture;
    try
    {
        const input = root.Layout!.Items.find((item) => item.Type === Kind.Input)!;
        const button = root.Layout!.Items.find((item) => item.Type === Kind.Button)!;
        const label = root.Layout!.Items.find((item) => item.Text?.Value === "Name")!;
        const subtitle = root.Layout!.Items.find((item) => item.Text?.Value === "Public display name")!;
        assert.equal(label.ParentId, input.ParentId);
        assert.equal(subtitle.ParentId, input.ParentId);
        assert.ok(label.Bounds.Y < subtitle.Bounds.Y && subtitle.Bounds.Y < input.Bounds.Y);
        (button.Props.OnActivate as NonNullable<C.ButtonProps["OnActivate"]>)(Event);
        await scene.System.Until(() => fixture.State.SubmitStatus === "invalid");
        assert.equal(calls.length, 0);
        const feedback = root.Layout!.Items.find((item) => item.Text?.Value === "Error — Enter a name")!;
        assert.equal(feedback.Props.Color, C.Theme.Dark.Callout.Caution);
        assert.ok(feedback.Bounds.Y > input.Bounds.Y);
        assert.equal(root.Layout!.Items.find((item) => item.Type === Kind.Input)!.Id, input.Id);
        assert.ok(root.Layout!.Items.some((item) => item.Text?.Value === "Warning — Check the volume"));

        const slider = root.Layout!.Items.find((item) => item.Type === Kind.Slider)!;
        const toggle = root.Layout!.Items.find((item) => item.Type === Kind.Toggle)!;
        (input.Props.OnChange as NonNullable<C.InputProps["OnChange"]>)("Alex", Event);
        (slider.Props.OnChange as NonNullable<C.SliderProps["OnChange"]>)(8, Event);
        (toggle.Props.OnChange as NonNullable<C.ToggleProps["OnChange"]>)(true, Event);
        (button.Props.OnActivate as NonNullable<C.ButtonProps["OnActivate"]>)(Event);
        await scene.System.Until(() => fixture.State.SubmitStatus === "success");
        assert.deepEqual(calls, [ [ { Name: "Alex",
            Volume: 8,
            Enabled: true }, Event ] ]);
        assert.equal(fixture.State.Dirty, true);
        assert.deepEqual([ ...fixture.State.Touched ], [ "Name", "Volume", "Enabled" ]);
        assert.ok(root.Layout!.Items.some((item) => item.Text?.Value === "Success"));

        fixture.State.Reset();
        await scene.System.Until(() => fixture.State.SubmitStatus === "idle");
        assert.equal(fixture.State.Dirty, false);
        assert.equal(fixture.State.Touched.size, 0);
        assert.deepEqual(fixture.State.Values, { Name: "",
            Volume: 5,
            Enabled: false });
        assert.deepEqual(scene.Errors, []);
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("Submission deduplicates pending requests and allows retry after failure", async () =>
{
    let calls = 0;
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, rejectPromise) =>
    {
        reject = rejectPromise;
    });
    const fixture = await Fixture(() => ++calls === 1 ? pending : undefined);
    const { root, runtime, scene } = fixture;
    try
    {
        fixture.State.SetValue("Name", "Alex");
        const attempted = fixture.State.Submit();
        assert.equal(await fixture.State.Submit(), "busy");
        await scene.System.Until(() => fixture.State.SubmitStatus === "submitting");
        assert.equal(root.Layout!.Items.find((item) => item.Type === Kind.Button)!.Props.Disabled, true);
        const error = new Error("Save failed");
        reject(error);
        assert.equal(await attempted, "error");
        await scene.System.Until(() => fixture.State.SubmitStatus === "error");
        assert.equal(fixture.State.SubmitError, error);
        assert.equal(root.Layout!.Items.find((item) => item.Type === Kind.Button)!.Props.Disabled, false);
        assert.equal(await fixture.State.Submit(), "success");
        assert.equal(calls, 2);
        await scene.System.Until(() => fixture.State.SubmitStatus === "success");
        assert.equal(fixture.State.SubmitError, undefined);
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("Field rejects multiple direct children passed by untyped callers", async () =>
{
    const scene = new Scene();
    scene.Players = [ Viewer ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: Viewer });
    try
    {
        const inputs = [ React.createElement(C.Input, { Value: "one" }),
            React.createElement(C.Input, { Value: "two" }) ];
        root.Render(React.createElement(C.View, { Dimension: "test:world" },
            React.createElement(C.Field, { Label: "Name",
                children: inputs as unknown as C.FieldProps["children"] })));
        await scene.System.Until(() => scene.Errors.some((error) =>
            String(error.Cause).includes("Field requires one child element.")
        ));
        assert.ok(!root.Layout?.Items.some((item) => item.Type === Kind.Input));
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("Reset clears feedback and preserves an in-flight submission's original values", async () =>
{
    let resolve!: () => void;
    const pending = new Promise<void>((resolvePromise) =>
    {
        resolve = resolvePromise;
    });
    const submitted: Array<unknown> = [];
    const fixture = await Fixture(async (values) =>
    {
        await pending;
        submitted.push(values);
    });
    const { runtime, scene } = fixture;
    try
    {
        fixture.State.SetValue("Name", "Alex");
        const attempted = fixture.State.Submit();
        fixture.State.Reset();
        assert.equal(await fixture.State.Submit(), "busy");
        resolve();
        assert.equal(await attempted, "success");
        await scene.System.Until(() => fixture.State.SubmitStatus === "idle");
        assert.deepEqual(submitted, [ { Name: "Alex",
            Volume: 5,
            Enabled: false } ]);
        assert.deepEqual(fixture.State.Issues, {});
        assert.equal(fixture.State.Values.Name, "");
        assert.equal(fixture.State.Touched.size, 0);
    }
    finally
    {
        await runtime.Dispose();
    }
});
