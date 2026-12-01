/**
 * Verifies the immutable spatial theme values, Effect protocols, and concrete-theme boundaries.
 *
 * @module bedform/Test/ThemeMode.test
 *
 * @file      ThemeMode.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Equal from "@bedform/effect/Equal";
import * as Hash from "@bedform/effect/Hash";
import * as Mode from "../Source/Spatial/ThemeMode.js";
import assert from "node:assert/strict";
import test from "node:test";

test("theme modes are immutable branded values with Effect protocols", () =>
{
    assert.equal(Mode.TypeId, Symbol.for("bedform/Spatial/ThemeMode"));
    for (const value of [ Mode.Light, Mode.Dark, Mode.Inherit ])
    {
        assert.ok(Object.isFrozen(value));
        assert.equal(value[Mode.TypeId], Mode.TypeId);
        assert.ok(Mode.IsThemeMode(value));
        const name = Mode.ToLiteral(value);
        const fromLiteral = Mode.FromLiteral(name);
        assert.equal(value.pipe(Mode.ToLiteral), name);
        assert.ok(Equal.equals(value, { ...fromLiteral }));
        assert.equal(Hash.hash(value), Hash.hash({ ...fromLiteral }));
        assert.deepEqual(JSON.parse(JSON.stringify(value)), { _id: "ThemeMode",
            value: name });
        assert.ok(value.toString().includes(name));
    }

    assert.ok(!Equal.equals(Mode.Dark, Mode.Light));
    assert.ok(!Mode.IsThemeMode("dark"));
    assert.ok(!Mode.IsThemeMode({ [Mode.TypeId]: Mode.TypeId,
        Value: "unknown" }));
    assert.ok(Mode.Equivalence(Mode.Light, Mode.FromLiteral("light")));
    assert.deepEqual([ Mode.Light, Mode.Inherit, Mode.Dark ].toSorted(Mode.Order),
        [ Mode.Dark, Mode.Inherit, Mode.Light ]);
    assert.equal(Mode.Match(Mode.Inherit, { dark: () => 0,
        inherit: () => 1,
        light: () => 2 }), 1);
    assert.throws(() => Mode.FromLiteral("unknown" as Mode.Literal), RangeError);
});

test("concrete theme utilities exclude inheritance and resolve it against an explicit fallback", () =>
{
    const { Resolved } = Mode.ThemeMode;
    assert.ok(Resolved.Is(Mode.Light));
    assert.ok(Resolved.Is(Mode.Dark));
    assert.ok(!Resolved.Is(Mode.Inherit));
    assert.equal(Resolved.FromLiteral("dark"), Mode.Dark);
    assert.equal(Resolved.ToLiteral(Mode.Light), "light");
    assert.equal(Resolved.Match(Mode.Light, { dark: () => false,
        light: () => true }), true);
    assert.ok(Resolved.Equivalence(Mode.Light, Resolved.FromLiteral("light")));
    assert.equal(Resolved.Order(Mode.Light, Mode.Dark), 1);
    assert.equal(Mode.Resolve(Mode.Inherit, Mode.Light), Mode.Light);
    assert.equal(Mode.Resolve(Mode.Inherit, Mode.Dark), Mode.Dark);
    assert.equal(Mode.Resolve(Mode.Dark, Mode.Light), Mode.Dark);
    assert.throws(() => Resolved.FromLiteral("inherit" as Mode.ThemeMode.Resolved.Literal), RangeError);
    assert.throws(() => Mode.Resolve(Mode.Inherit, Mode.Inherit as unknown as Mode.ThemeMode.Resolved),
        RangeError);
});
