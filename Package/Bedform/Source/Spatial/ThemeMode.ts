/**
 * Immutable theme selections and resolution for spatial presentation.
 *
 * @module bedform/Spatial/ThemeMode
 *
 * @file      ThemeMode.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Equal from "@bedform/effect/Equal";
import * as Hash from "@bedform/effect/Hash";
import * as Inspectable from "@bedform/effect/Inspectable";
import * as Ordering from "@bedform/effect/Order";
import * as Pipeable from "@bedform/effect/Pipeable";

/**
 * Identifies spatial theme selections across module instances.
 *
 * @category TypeID
 * @since 1.0.0
 */
export const TypeId: unique symbol = Symbol.for("bedform/Spatial/ThemeMode");

/**
 * Names for the available theme selections.
 *
 * @category Model
 * @since 1.0.0
 */
export type Literal = "light" | "dark" | "inherit";

/**
 * An immutable spatial theme selection with value-based Effect protocols.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ThemeMode<Mode extends Literal = Literal>
    extends Equal.Equal, Inspectable.Inspectable, Pipeable.Pipeable
{
    readonly [TypeId]: typeof TypeId;
    readonly Value: Mode;
}

/**
 * Creates a frozen selection backed by the shared Effect protocols.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Create<const Mode extends Literal>(Value: Mode): ThemeMode<Mode>
{
    return Object.freeze({
        ...Pipeable.Prototype,
        ...Inspectable.BaseProto,
        [TypeId]: TypeId,
        Value,

        /**
         * Compares two selections by their mode.
         *
         * @category Predicate
         * @since 1.0.0
         */
        [Equal.symbol](other: Equal.Equal): boolean
        {
            return IsThemeMode(other) && Value === other.Value;
        },

        /**
         * Hashes the mode together with the shared type identifier.
         *
         * @category Hashing
         * @since 1.0.0
         */
        [Hash.symbol](): number
        {
            return Hash.combine(Hash.string(Value))(Hash.hash(TypeId));
        },

        /**
         * Describes the mode as tagged JSON.
         *
         * @category Serialization
         * @since 1.0.0
         */
        toJSON(): Readonly<Record<"_id" | "value", string>>
        {
            return { _id: "ThemeMode",
                value: Value };
        }
    } as const);
}

/**
 * Selects the light theme.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Light = Create("light");

/**
 * Selects the dark theme.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Dark = Create("dark");

/**
 * Selects the enclosing theme.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Inherit = Create("inherit");

/**
 * Checks for the shared brand and a known theme selection.
 *
 * @category Guard
 * @since 1.0.0
 */
export function IsThemeMode(value: unknown): value is ThemeMode
{
    return typeof value === "object" && value !== null &&
        TypeId in value && value[TypeId] === TypeId &&
        "Value" in value &&
        (value.Value === "light" || value.Value === "dark" || value.Value === "inherit");
}

/**
 * Converts a theme name to its immutable selection.
 *
 * @throws { RangeError } When the name is unknown.
 *
 * @category Converting
 * @since 1.0.0
 */
export function FromLiteral(mode: Literal): ThemeMode
{
    switch (mode)
    {
        case "light": return Light;
        case "dark": return Dark;
        case "inherit": return Inherit;
        default: throw new RangeError(`Unknown theme mode: ${String(mode)}.`);
    }
}

/**
 * Returns the name of a theme selection.
 *
 * @category Converting
 * @since 1.0.0
 */
export function ToLiteral<Mode extends Literal>(mode: ThemeMode<Mode>): Mode
{
    return mode.Value;
}

/**
 * Calls the handler for the active theme selection.
 *
 * @category PatternMatching
 * @since 1.0.0
 */
export function Match<Result>(mode: ThemeMode, handlers: Readonly<Record<Literal, () => Result>>): Result
{
    return handlers[mode.Value]();
}

/**
 * Tests whether selections name the same mode.
 *
 * @category Equivalence
 * @since 1.0.0
 */
export function Equivalence(self: ThemeMode, that: ThemeMode): boolean
{
    return self.Value === that.Value;
}

/**
 * Orders selections by their literal names.
 *
 * @category Ordering
 * @since 1.0.0
 */
export const Order: Ordering.Order<ThemeMode> = Ordering.mapInput(Ordering.String, ToLiteral);

/**
 * Supplies the concrete theme type and operations for consumers that require one.
 *
 * @category Model
 * @since 1.0.0
 */
export namespace ThemeMode
{
    /**
     * An explicit light or dark selection.
     *
     * @category Model
     * @since 1.0.0
     */
    export type Resolved = ThemeMode<Exclude<Literal, "inherit">>;

    /**
     * Operations restricted to explicit light and dark selections.
     *
     * @category Model
     * @since 1.0.0
     */
    export namespace Resolved
    {
        /**
         * Names for explicit theme selections.
         *
         * @category Model
         * @since 1.0.0
         */
        export type Literal = Resolved["Value"];

        /**
         * Checks for an explicit light or dark selection.
         *
         * @category Guard
         * @since 1.0.0
         */
        export function Is(value: unknown): value is Resolved
        {
            return IsThemeMode(value) && value.Value !== "inherit";
        }

        /**
         * Converts a light or dark name to its explicit selection.
         *
         * @throws { RangeError } When the name does not specify light or dark.
         *
         * @category Converting
         * @since 1.0.0
         */
        export function FromLiteral(mode: Literal): Resolved
        {
            if (mode === "light")
            {
                return Light;
            }

            if (mode === "dark")
            {
                return Dark;
            }

            throw new RangeError("A resolved theme must be light or dark.");
        }

        /**
         * Returns the light or dark name of a concrete selection.
         *
         * @category Converting
         * @since 1.0.0
         */
        export function ToLiteral(mode: Resolved): Literal
        {
            return mode.Value;
        }

        /**
         * Calls the matching light or dark handler.
         *
         * @category PatternMatching
         * @since 1.0.0
         */
        export function Match<Result>(
            mode: Resolved, handlers: Readonly<Record<Literal, () => Result>>
        ): Result
        {
            return handlers[mode.Value]();
        }

        /**
         * Tests whether two concrete selections name the same theme.
         *
         * @category Equivalence
         * @since 1.0.0
         */
        export function Equivalence(self: Resolved, that: Resolved): boolean
        {
            return self.Value === that.Value;
        }

        /**
         * Orders concrete themes by their literal names.
         *
         * @category Ordering
         * @since 1.0.0
         */
        export const Order: Ordering.Order<Resolved> = Ordering.mapInput(Ordering.String, ToLiteral);
    }
}

/**
 * Resolves inheritance against an explicit enclosing selection.
 *
 * @throws { RangeError } When the enclosing theme is invalid or is itself inherited.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Resolve(mode: ThemeMode, inherited: ThemeMode.Resolved): ThemeMode.Resolved
{
    if (!ThemeMode.Resolved.Is(inherited))
    {
        throw new RangeError("The enclosing theme must be light or dark.");
    }

    return mode.Value === "inherit" ? inherited : ThemeMode.Resolved.FromLiteral(mode.Value);
}
