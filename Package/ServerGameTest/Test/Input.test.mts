/**
 * Verifies pure input types, immutability and the shared v1 wire vectors.
 *
 * @module @bedform/server-gametest/Test/Input.test
 *
 * @file      Input.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as Wire from "../Source/AutomationContract.generated.js";
import * as Input from "../Source/Input.js";
import * as InputAction from "../Source/InputAction.js";

type Assert<Value extends true> = Value;
type AllActions = Extract<(typeof InputAction)[keyof typeof InputAction], symbol>;
type ActionTypeIsExact = Assert<AllActions extends InputAction.Action ? InputAction.Action extends AllActions ? true : false : false>;
type UnrelatedSymbolIsExcluded = Assert<symbol extends InputAction.Action ? false : true>;
type SymbolsAreDistinct = Assert<typeof InputAction.Use extends typeof InputAction.Attack ? false : true>;
type BrandIsExact = Assert<Input.Input[typeof Input.TypeId] extends typeof Input.TypeId ? true : false>;
type PlainInputIsExcluded = Assert<Wire.RawInput extends Input.Raw ? false : true>;
type ActionInputIsExcludedFromBindings = Assert<Input.ActionInput extends Input.Binding["inputs"][number] ? false : true>;

const Contract = new URL("../../Cinnabar/Bedform/Contract/", import.meta.url);
const Schema = JSON.parse(readFileSync(new URL("automation-v1.schema.json", Contract), "utf8"));
const Vectors = JSON.parse(readFileSync(new URL("vectors.json", Contract), "utf8"));

test("all action exports are distinct global symbols matching the frozen wire registry", () =>
{
    assert.equal(Input.TypeId, Symbol.for("@bedform/server-gametest/Input"));
    const actions = Object.entries(InputAction).filter(([, value]) => typeof value === "symbol");
    assert.equal(actions.length, Schema.definitions.Action.enum.length);
    assert.deepEqual(
        actions.map(([ name, action ]) =>
        {
            const key = `@bedform/server-gametest/InputAction!${name}`;
            assert.equal(action, Symbol.for(key));
            assert.equal(InputAction.Deserialize(key), action);
            return InputAction.Serialize(action as InputAction.Action);
        }).sort(),
        [...Schema.definitions.Action.enum].sort()
    );
    assert.throws(() => InputAction.Serialize(Symbol(Wire.ActionUse) as InputAction.Action), RangeError);
    assert.throws(() => Input.Action(Symbol.for("other/InputAction!Use") as InputAction.Action), RangeError);
});

test("command encoding and decoding agree with the vectors shared by Rust", () =>
{
    for (const vector of Vectors.input)
    {
        if (!vector.valid)
        {
            assert.throws(() => Input.Deserialize(vector.command), RangeError);
            continue;
        }
        const command = Input.Deserialize(vector.command);
        assert.ok(command.kind !== "releaseAll");
        assert.equal(command.input[Input.TypeId], Input.TypeId);
        assert.ok(Object.isFrozen(command) && Object.isFrozen(command.input));
        if (command.kind === "press")
        {
            assert.equal(command.ticks, Wire.DefaultPressTicks);
        }
        assert.deepEqual(Input.Serialize(command), vector.command);
    }
});

test("raw inputs and all command variants survive a JSON round trip", () =>
{
    const inputs = [
        Input.Key("KeyW"), Input.MouseButton("back"), Input.Movement(-1, 0.5), Input.Look(30, -5),
        Input.Pointer(100, 25), Input.Wheel(0, -1), Input.Text("chat 🪨"), Input.Text("")
    ];
    for (const input of inputs)
    {
        for (const command of [ Input.Press(input), Input.Press(input, 2), Input.Hold(input), Input.Release(input) ])
        {
            const wire = Input.Serialize(command);
            assert.ok(wire.kind !== "releaseAll");
            assert.ok(!Object.hasOwn(wire.input, Input.TypeId));
            const decoded = Input.Deserialize(JSON.parse(JSON.stringify(wire)));
            assert.deepEqual(decoded, command);
            assert.equal(decoded.input[Input.TypeId], Input.TypeId);
        }
    }
    assert.deepEqual(Input.Deserialize(Input.Serialize(Input.ReleaseAll())), Input.ReleaseAll());
    assert.equal(Input.Press(Input.Key("KeyW")).ticks, 1);
});

test("bindings retain ordered inputs and distinguish empty overrides from unbound actions", () =>
{
    const key = Input.Key("KeyF");
    const mouse = Input.MouseButton("left");
    const bind = Input.Bind(InputAction.Use, key, mouse);
    const empty = Input.Bind(InputAction.Jump);
    const bindings = [ bind, empty ];
    assert.ok(Object.isFrozen(bind) && Object.isFrozen(bind.inputs));
    assert.deepEqual(Input.Resolve(Input.Action(InputAction.Use), bindings), [ key, mouse ]);
    assert.deepEqual(Input.Resolve(Input.Action(InputAction.Jump), bindings), []);
    assert.equal(Input.Resolve(Input.Action(InputAction.Sneak), bindings), undefined);
    assert.deepEqual(Input.Resolve(key, bindings), [ key ]);

    const wire = Input.SerializeBindings(bindings);
    assert.deepEqual(wire, [
        { action: Wire.ActionUse, inputs: [{ kind: "key", code: "KeyF" }, { kind: "mouseButton", button: "left" }] },
        { action: Wire.ActionJump, inputs: [] }
    ]);
    const decoded = Input.DeserializeBindings(JSON.parse(JSON.stringify(wire)));
    assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded[0].inputs));
    assert.equal(decoded[0].inputs[0][Input.TypeId], Input.TypeId);
    assert.deepEqual(decoded, bindings);
    assert.throws(() => Input.SerializeBindings([ bind, bind ]), TypeError);
    assert.throws(() => Input.DeserializeBindings([ wire[0], wire[0] ]), TypeError);
    assert.throws(() => Input.DeserializeBindings([{ action: "unknown", inputs: [] }]), RangeError);
    assert.throws(() => Input.DeserializeBindings([{ action: Wire.ActionUse, inputs: [{ kind: "action", action: Wire.ActionAttack }] }]), TypeError);
});

test("codecs reject malformed shapes, invalid ranges and nonportable text", () =>
{
    const key = Input.Key("KeyW");
    for (const ticks of [ 0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1 ])
    {
        assert.throws(() => Input.Press(key, ticks), TypeError);
        assert.throws(() => Input.Deserialize({ kind: "press", input: { kind: "key", code: "KeyW" }, ticks }), TypeError);
    }
    for (const input of [
        { kind: "key", code: "" }, { kind: "key", code: "k".repeat(129) }, { kind: "key", code: "KeyW", extra: true },
        { kind: "mouseButton", button: "leftish" }, { kind: "movement", forward: 1.01, right: 0 },
        { kind: "look", yaw: NaN, pitch: 0 }, { kind: "pointer", x: 3 }, { kind: "wheel", x: "2", y: 0 },
        { kind: "text", text: "🪨".repeat(4097) }, { kind: "text", text: String.fromCharCode(0xD800) }
    ])
    {
        assert.throws(() => Input.Deserialize({ kind: "hold", input }), TypeError);
    }
    assert.doesNotThrow(() => Input.Text("🪨".repeat(4096)));
    assert.throws(() => Input.Deserialize({ kind: "releaseAll", input: key }), TypeError);
    assert.throws(() => Input.Deserialize({ kind: "press", input: key, ticks: undefined }), TypeError);
    assert.throws(() => Input.Hold({ kind: "key", code: "KeyW" } as Input.Raw), TypeError);
});
