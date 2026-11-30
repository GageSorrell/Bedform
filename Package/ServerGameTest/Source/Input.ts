/**
 * Immutable input values, action bindings, and codecs for Cinnabar automation.
 *
 * @module @bedform/server-gametest/Input
 *
 * @file      Input.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as InputAction from "./InputAction.js";
import * as Wire from "./AutomationContract.generated.js";

/**
 * Identifies inputs created by this module.
 *
 * @category TypeID
 * @since 1.0.0
 */
export const TypeId: unique symbol = Symbol.for("@bedform/server-gametest/Input");

interface Brand
{
    readonly [TypeId]: typeof TypeId;
}

/**
 * A physical input value with the input brand.
 *
 * @category Model
 * @since 1.0.0
 */
export type Raw = Wire.RawInput & Brand;

/**
 * An input that refers to a bindable action.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ActionInput extends Brand
{
    readonly kind: "action";
    readonly action: InputAction.Action;
}

/**
 * A branded physical input or bindable action.
 *
 * @category Model
 * @since 1.0.0
 */
export type Input = Raw | ActionInput;

export namespace Command
{
    /**
     * Presses an input for a positive number of server ticks.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Press
    {
        readonly kind: "press";
        readonly input: Input;
        readonly ticks: number;
    }

    /**
     * Holds an input until it is released.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Hold
    {
        readonly kind: "hold";
        readonly input: Input;
    }

    /**
     * Releases the specified held input.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Release
    {
        readonly kind: "release";
        readonly input: Input;
    }

    /**
     * Releases all held inputs.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface ReleaseAll
    {
        readonly kind: "releaseAll";
    }
}

/**
 * A press, hold, release, or release-all command.
 *
 * @category Model
 * @since 1.0.0
 */
export type Command = Command.Press | Command.Hold | Command.Release | Command.ReleaseAll;

/**
 * An action and its ordered physical inputs. An empty list disables the binding.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Binding
{
    readonly action: InputAction.Action;
    readonly inputs: ReadonlyArray<Raw>;
}

/**
 * Creates a physical key input.
 *
 * @throws { TypeError } The key code is malformed, empty or exceeds 128 characters.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Key(code: string): Wire.RawInput.AlternativeKey & Brand
{
    return Branded({
        code: ReadText(code, 1, 128),
        kind: "key"
    });
}

/**
 * Creates a mouse-button input.
 *
 * @throws { TypeError } The button is outside the v1 button set.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function MouseButton(
    button: Wire.RawInput.AlternativeMouseButton["button"]
): Wire.RawInput.AlternativeMouseButton & Brand
{
    return Branded({
        button: ReadButton(button),
        kind: "mouseButton"
    });
}

/**
 * Creates movement on the forward and right axes, each from -1 through 1.
 *
 * @throws { TypeError } An axis is outside the allowed range.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Movement(forward: number, right: number): Wire.RawInput.AlternativeMovement & Brand
{
    return Branded({
        forward: ReadNumber(forward, -1, 1),
        kind: "movement",
        right: ReadNumber(right, -1, 1)
    });
}

/**
 * Creates a relative look input from yaw and pitch deltas.
 *
 * @throws { TypeError } A delta is not finite.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Look(yaw: number, pitch: number): Wire.RawInput.AlternativeLook & Brand
{
    return Branded({
        kind: "look",
        pitch: ReadNumber(pitch),
        yaw: ReadNumber(yaw)
    });
}

/**
 * Creates an input that positions the pointer.
 *
 * @throws { TypeError } A coordinate is not finite.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Pointer(x: number, y: number): Wire.RawInput.AlternativePointer & Brand
{
    return Branded({
        kind: "pointer",
        x: ReadNumber(x),
        y: ReadNumber(y)
    });
}

/**
 * Creates horizontal and vertical wheel input.
 *
 * @throws { TypeError } A delta is not finite.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Wheel(x: number, y: number): Wire.RawInput.AlternativeWheel & Brand
{
    return Branded({
        kind: "wheel",
        x: ReadNumber(x),
        y: ReadNumber(y)
    });
}

/**
 * Creates text input for a focused editor.
 *
 * @throws { TypeError } The text is malformed or exceeds 4,096 characters.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Text(text: string): Wire.RawInput.AlternativeText & Brand
{
    return Branded({
        kind: "text",
        text: ReadText(text, 0, 4_096)
    });
}

/**
 * Creates an input from a recognized action symbol.
 *
 * @throws { RangeError } The action is outside the registry.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Action(action: InputAction.Action): ActionInput
{
    InputAction.Serialize(action);
    return Branded({
        action,
        kind: "action"
    });
}

/**
 * Creates a press command for the specified number of server ticks, defaulting to one.
 *
 * @throws { TypeError } The input is unbranded or the duration is not a positive safe integer.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Press(input: Input, ticks: number = Wire.DefaultPressTicks): Command.Press
{
    return Object.freeze({
        input: CheckedInput(input),
        kind: "press",
        ticks: ReadTicks(ticks)
    });
}

/**
 * Creates a hold command.
 *
 * @throws { TypeError } The input is unbranded.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Hold(input: Input): Command.Hold
{
    return Object.freeze({
        input: CheckedInput(input),
        kind: "hold"
    });
}

/**
 * Creates a command to release a held input.
 *
 * @throws { TypeError } The input is unbranded.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Release(input: Input): Command.Release
{
    return Object.freeze({
        input: CheckedInput(input),
        kind: "release"
    });
}

/**
 * Creates a command to release all held inputs.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function ReleaseAll(): Command.ReleaseAll
{
    return Object.freeze({ kind: "releaseAll" });
}

/**
 * Binds an action to an immutable sequence of physical inputs.
 *
 * @throws { TypeError } An input is unbranded or is itself an action.
 * @throws { RangeError } The action is outside the registry.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Bind(action: InputAction.Action, ...inputs: ReadonlyArray<Raw>): Binding
{
    InputAction.Serialize(action);
    return FrozenBinding(action, inputs.map(CheckedRaw));
}

/**
 * Returns the ordered physical inputs for a binding, or undefined for an action with no override.
 * A physical input resolves to a one-element sequence.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Resolve(input: Input, bindings: ReadonlyArray<Binding>): ReadonlyArray<Raw> | undefined
{
    return input.kind === "action"
        ? bindings.find((binding: Binding) => binding.action === input.action)?.inputs
        : Object.freeze([ input ]);
}

/**
 * Encodes a command for the v1 wire contract, omitting the default one-tick duration.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function Serialize(command: Command): Wire.InputCommand
{
    switch (command.kind)
    {
        case "press":
            return Object.freeze({
                input: EncodeInput(command.input),
                kind: command.kind,
                ...(command.ticks === Wire.DefaultPressTicks ? {} : { ticks: ReadTicks(command.ticks) })
            });
        case "hold":
            return Object.freeze({
                input: EncodeInput(command.input),
                kind: command.kind
            });
        case "release":
            return Object.freeze({
                input: EncodeInput(command.input),
                kind: command.kind
            });
        case "releaseAll":
            return ReleaseAll();
    }
}

/**
 * Checks and decodes a v1 command, reconstructing the input brand and any registered action symbol.
 *
 * @throws { TypeError } The command or input shape is invalid.
 * @throws { RangeError } An action key is outside the registry.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function Deserialize(value: unknown): Command
{
    const fields = ReadObject(value);
    switch (fields.kind)
    {
        case "press":
            CheckFields(fields, [ "kind", "input" ], [ "ticks" ]);
            return Press(DecodeInput(fields.input), Object.hasOwn(fields, "ticks")
                ? ReadTicks(fields.ticks)
                : Wire.DefaultPressTicks);
        case "hold":
            CheckFields(fields, [ "kind", "input" ]);
            return Hold(DecodeInput(fields.input));
        case "release":
            CheckFields(fields, [ "kind", "input" ]);
            return Release(DecodeInput(fields.input));
        case "releaseAll":
            CheckFields(fields, [ "kind" ]);
            return ReleaseAll();
        default:
            throw new TypeError("Unknown input command");
    }
}

/**
 * Encodes the ordered binding list for the v1 wire contract.
 *
 * @throws { TypeError } The same action appears more than once.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function SerializeBindings(bindings: ReadonlyArray<Binding>): ReadonlyArray<Wire.Binding>
{
    CheckUniqueActions(bindings);
    return Object.freeze(bindings.map(({ action, inputs }: Binding) => Object.freeze({
        action: InputAction.Serialize(action),
        inputs: Object.freeze(inputs.map(EncodeRaw))
    })));
}

/**
 * Checks and decodes a v1 binding list, preserving its order and empty bindings.
 *
 * @throws { TypeError } A binding is malformed or the same action appears more than once.
 * @throws { RangeError } An action key is outside the registry.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function DeserializeBindings(value: unknown): ReadonlyArray<Binding>
{
    if (!Array.isArray(value))
    {
        throw new TypeError("Expected an array of input bindings");
    }

    const bindings = Array.from(value, (entry: unknown) =>
    {
        const fields = ReadObject(entry);
        CheckFields(fields, [ "action", "inputs" ]);
        if (!Array.isArray(fields.inputs))
        {
            throw new TypeError("Expected an array of raw inputs");
        }

        return FrozenBinding(InputAction.Deserialize(fields.action), Array.from(fields.inputs, DecodeRaw));
    });
    CheckUniqueActions(bindings);
    return Object.freeze(bindings);
}

/**
 * Adds the input brand while keeping it out of the wire fields.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Branded<const Value extends Wire.RawInput | Omit<ActionInput, typeof TypeId>>(
    value: Value
): Value & Brand
{
    return Object.freeze(Object.defineProperty(value, TypeId, { value: TypeId })) as Value & Brand;
}

/**
 * Checks the brand required by command constructors.
 *
 * @throws { TypeError } Expected a branded input.
 *
 * @category Guard
 * @since 1.0.0
 */
function CheckedInput<Value extends Input>(input: Value): Value
{
    if (input?.[TypeId] !== TypeId)
    {
        throw new TypeError("Expected a branded input");
    }

    return input;
}

/**
 * Freezes a binding and its ordered input sequence.
 *
 * @category Constructor
 * @since 1.0.0
 */
function FrozenBinding(action: InputAction.Action, inputs: ReadonlyArray<Raw>): Binding
{
    return Object.freeze({
        action,
        inputs: Object.freeze(inputs)
    });
}

/**
 * Checks that a binding member is a branded physical input.
 *
 * @throws { TypeError } The input lacks the brand or represents an action.
 *
 * @category Guard
 * @since 1.0.0
 */
function CheckedRaw(input: Input): Raw
{
    CheckedInput(input);
    if (input.kind === "action")
    {
        throw new TypeError("A binding can only contain raw inputs");
    }

    return input;
}

/**
 * Copies the enumerable wire fields of a branded physical input.
 *
 * @category Encoding
 * @since 1.0.0
 */
function EncodeRaw(input: Raw): Wire.RawInput
{
    return Object.freeze({ ...CheckedRaw(input) });
}

/**
 * Copies physical input fields or replaces an action symbol with its wire key.
 *
 * @category Encoding
 * @since 1.0.0
 */
function EncodeInput(input: Input): Wire.Input
{
    CheckedInput(input);
    return input.kind === "action"
        ? Object.freeze({
            action: InputAction.Serialize(input.action),
            kind: "action"
        })
        : EncodeRaw(input);
}

/**
 * Reads an action or physical input from the v1 wire shape.
 *
 * @category Decoding
 * @since 1.0.0
 */
function DecodeInput(value: unknown): Input
{
    const fields = ReadObject(value);
    if (fields.kind === "action")
    {
        CheckFields(fields, [ "kind", "action" ]);
        return Action(InputAction.Deserialize(fields.action));
    }

    return DecodeRaw(fields);
}

/**
 * Reconstructs a branded physical input from its wire discriminant and fields.
 *
 * @throws { TypeError } The physical input kind is unknown.
 *
 * @category Decoding
 * @since 1.0.0
 */
function DecodeRaw(value: unknown): Raw
{
    const fields = ReadObject(value);
    switch (fields.kind)
    {
        case "key":
            CheckFields(fields, [ "kind", "code" ]);
            return Key(ReadText(fields.code, 1, 128));
        case "mouseButton":
            CheckFields(fields, [ "kind", "button" ]);
            return MouseButton(ReadButton(fields.button));
        case "movement":
            CheckFields(fields, [ "kind", "forward", "right" ]);
            return Movement(ReadNumber(fields.forward), ReadNumber(fields.right));
        case "look":
            CheckFields(fields, [ "kind", "yaw", "pitch" ]);
            return Look(ReadNumber(fields.yaw), ReadNumber(fields.pitch));
        case "pointer":
            CheckFields(fields, [ "kind", "x", "y" ]);
            return Pointer(ReadNumber(fields.x), ReadNumber(fields.y));
        case "wheel":
            CheckFields(fields, [ "kind", "x", "y" ]);
            return Wheel(ReadNumber(fields.x), ReadNumber(fields.y));
        case "text":
            CheckFields(fields, [ "kind", "text" ]);
            return Text(ReadText(fields.text, 0, 4_096));
        default:
            throw new TypeError("Unknown raw input");
    }
}

/**
 * Enforces one binding entry per action.
 *
 * @throws { TypeError } An action occurs more than once.
 *
 * @category Guard
 * @since 1.0.0
 */
function CheckUniqueActions(bindings: ReadonlyArray<Binding>): void
{
    if (new Set(bindings.map((binding: Binding) => binding.action)).size !== bindings.length)
    {
        throw new TypeError("Duplicate input action binding");
    }
}

/**
 * Reads an object whose fields still need validation.
 *
 * @throws { TypeError } The value is not an object or is an array.
 *
 * @category Decoding
 * @since 1.0.0
 */
function ReadObject(value: unknown): Record<string, unknown>
{
    if (value === null || typeof value !== "object" || Array.isArray(value))
    {
        throw new TypeError("Expected an input object");
    }

    return value as Record<string, unknown>;
}

/**
 * Checks a wire object for missing or unexpected fields.
 *
 * @throws { TypeError } The field set does not match the wire shape.
 *
 * @category Decoding
 * @since 1.0.0
 */
function CheckFields(
    fields: Record<string, unknown>,
    required: ReadonlyArray<string>,
    optional: ReadonlyArray<string> = []
): void
{
    if (!required.every((key: string) => Object.hasOwn(fields, key))
        || Object.keys(fields).some((key: string) => !required.includes(key) && !optional.includes(key)))
    {
        throw new TypeError("Unexpected input fields");
    }
}

/**
 * Checks the v1 press duration against its safe positive integer range.
 *
 * @throws { TypeError } The duration is outside the v1 range.
 *
 * @category Decoding
 * @since 1.0.0
 */
function ReadTicks(value: unknown): number
{
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    {
        throw new TypeError("Press ticks must be a positive safe integer");
    }

    return value;
}

/**
 * Reads a finite control value within the given limits.
 *
 * @throws { TypeError } The value is nonnumeric, nonfinite or out of range.
 *
 * @category Decoding
 * @since 1.0.0
 */
function ReadNumber(value: unknown, minimum: number = -Infinity, maximum: number = Infinity): number
{
    if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum)
    {
        throw new TypeError("Input number is outside the allowed range");
    }

    return value;
}

/**
 * Checks Unicode text against the wire length limits.
 *
 * @throws { TypeError } The text is malformed or outside the length limits.
 *
 * @category Decoding
 * @since 1.0.0
 */
function ReadText(value: unknown, minimum: number, maximum: number): string
{
    if (typeof value !== "string"
        || value.length < minimum
        || value.length > maximum * 2
        || /[\uD800-\uDFFF]/u.test(value)
        || Array.from(value).length > maximum)
    {
        throw new TypeError("Input text must be well-formed Unicode within the allowed length");
    }

    return value;
}

/**
 * Checks a mouse button against the v1 button vocabulary.
 *
 * @throws { TypeError } The value is outside the button vocabulary.
 *
 * @category Decoding
 * @since 1.0.0
 */
function ReadButton(value: unknown): Wire.RawInput.AlternativeMouseButton["button"]
{
    switch (value)
    {
        case "left":
        case "middle":
        case "right":
        case "back":
        case "forward":
            return value;
        default:
            throw new TypeError("Unknown mouse button");
    }
}
