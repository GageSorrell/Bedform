/**
 * Exercises committed HUD Bar changes and the Canvas artwork, sizing and clipping contract.
 *
 * @module bedform/Test/SpatialBar.test
 *
 * @file      SpatialBar.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as BarArt from "../Source/Spatial/BarArt.js";
import * as C from "../Source/Spatial/Components.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import { Flatten, Tint } from "../Source/Canvas/Surface.js";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import { WidgetImages } from "../../../Addon/BedformCanvas/Public/Widget.Generated.js";
import assert from "node:assert/strict";
import test from "node:test";

const h = React.createElement;

/**
 * Paints one Bar with the native bounds and resolves its visible Canvas sprites.
 *
 * @category Testing
 * @since 1.0.0
 */
function Sprites(kind: BarArt.BarKind, value: number, maximum: number)
{
    const box = { X: 10,
        Y: 20,
        ...BarArt.Metrics(kind) };
    const artwork = BarArt.Paint(box, { Kind: kind,
        Value: value,
        Maximum: maximum,
        Layer: 0,
        Tint: "#FFFFFF" });
    const placed = artwork.flatMap((node) => Flatten(node));
    const images = Object.values(WidgetImages).map((entry) => entry.Image);
    for (const { Particle, UV } of placed)
    {
        const image = images.find((candidate) => candidate.Particle === Particle);
        assert.ok(image, Particle);
        assert.ok(UV.X + UV.Width <= image.Width && UV.Y + UV.Height <= image.Height, Particle);
    }

    return placed.filter(({ Particle }) => !Particle.endsWith("_empty"));
}

test("native icon rows use full and half sprites with the correct direction", () =>
{
    for (const [ kind, expectedX ] of [ [ "health", 10 ], [ "hunger", 82 ], [ "armor", 10 ] ] as const)
    {
        assert.deepEqual(BarArt.Metrics(kind), { Height: 9,
            Width: 81 });
        const fill = Sprites(kind, 13, 20);
        assert.equal(fill.length, 7);
        assert.equal(fill[0]!.Bounds.X, expectedX);
        assert.ok(fill.slice(0, 6).every(({ Particle }) => Particle.endsWith("_full")));
        assert.match(fill[6]!.Particle, /_half$/u);
    }

    const bubbles = Sprites("air", 13, 20);
    assert.equal(bubbles.length, 6);
    assert.equal(bubbles[0]!.Bounds.X, 82);
    assert.ok(bubbles.every(({ Particle }) => Particle === WidgetImages.AirFull.Image.Particle));
});

test("each continuous track clips its own texture exactly, and values clamp to the track", () =>
{
    for (const kind of [ "experience", "boss" ] as const)
    {
        assert.deepEqual(BarArt.Metrics(kind), { Height: 5,
            Width: 182 });
        const fill = Sprites(kind, 1, 3);
        assert.equal(fill[0]!.Bounds.X, 10);
        assert.equal(fill[0]!.UV.Width, kind === "experience" ? 1 : 4);
        assert.match(fill[0]!.Particle, new RegExp(`${kind}_full$`, "u"));
        const last = fill.at(-1)!.Bounds;
        assert.equal(last.X + last.Width, 10 + 182 / 3);
        assert.deepEqual(Sprites(kind, -1, 20), []);
        assert.deepEqual(Sprites(kind, 15, 0), []);
        assert.deepEqual(Sprites(kind, 200, 20), Sprites(kind, 20, 20));
    }

    assert.deepEqual(Sprites("health", 1, 0), []);
    assert.deepEqual(Sprites("armor", -1, 20), []);
    assert.equal(Sprites("health", 25, 20).length, 10);
});

test("one mounted Bar reactively changes kind, value, maximum, tint and inherited layout policy", async () =>
{
    const scene = new Scene();
    const viewer = { id: "owner",
        isValid: true };
    scene.Players = [ viewer, { id: "other",
        isValid: true } ];
    const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
        CustomHost: false } });
    const root = Renderer.CreateRoot(runtime, { Player: viewer });
    try
    {
        for (const [ props, kind, width, height, color ] of [
            [ { Value: 13,
                Maximum: 20 }, "health", 81, 9, "#FFFFFF" ],
            [ { Kind: "boss",
                Value: 5,
                Maximum: 0 }, "boss", 182, 5, "#1188CC" ],
            [ { Kind: "air",
                Value: 100,
                Maximum: 10,
                Width: 60,
                Color: "#000080" }, "air", 60, 9, "#000080" ]
        ] as const)
        {
            const revision = root.Layout?.Revision ?? -1;
            const id = root.Layout?.Items.find((item) => item.Type === Kind.Bar)?.Id;
            root.Render(h(C.View, { Dimension: "test:world" },
                h(C.ThemeProvider, { Tokens: { BossBarTint: "#1188CC" } },
                    h(C.Column, { Access: { LockedTo: viewer.id } },
                        h(C.Bar, props, h(C.Text, null, "Meter"))))));
            await scene.System.Until(() =>
                (root.Layout?.Revision ?? -1) > revision || scene.Errors.length > 0);
            assert.deepEqual(scene.Errors, []);
            const bar = root.Layout!.Items.find((item) => item.Type === Kind.Bar)!;
            if (id !== undefined)
            {
                assert.equal(bar.Id, id);
            }

            assert.equal(bar.Props.Kind, kind);
            assert.equal(bar.Props.Value, props.Value);
            assert.equal(bar.Props.Maximum, props.Maximum);
            assert.equal(bar.Bounds.Width, width);
            assert.equal(bar.Bounds.Height, height);
            assert.equal(bar.Props.Color, color);
            assert.deepEqual(bar.Access.map((access) => access.LockedTo), [ viewer.id ]);
            await scene.System.Until(() => root.Audience.length > 0);
            assert.deepEqual(root.Audience, [ viewer.id ]);
            assert.ok(root.Layout!.Items.some((item) => item.Text?.Lines[0]?.Value === "Meter"));
            const nodes = BarArt.Paint(bar.Bounds, { Kind: kind,
                Value: props.Value,
                Maximum: props.Maximum,
                Layer: 0,
                Tint: color });
            assert.ok(nodes.flatMap((node) => Flatten(node)).some((sprite) =>
                sprite.Tint.red === Tint(color).red));
        }
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("Bar rejects nonfinite inputs, negative maxima, unknown kinds and invalid labels", async () =>
{
    for (const [ props, child, message ] of [
        [ { Value: Infinity,
            Maximum: 20 }, undefined, /Value must be finite/u ],
        [ { Value: 1,
            Maximum: NaN }, undefined, /Maximum must be finite/u ],
        [ { Value: 1,
            Maximum: -1 }, undefined, /Maximum must be finite/u ],
        [ { Value: 1,
            Maximum: 20,
            Kind: "toString" }, undefined, /Invalid Bar Kind/u ],
        [ { Value: 1,
            Maximum: 20 }, h(C.Row), /explicit Text/u ],
        [ { Value: 1,
            Maximum: 20 }, "bare label", /Text/u ]
    ] as const)
    {
        const scene = new Scene();
        const viewer = { id: "owner",
            isValid: true };
        scene.Players = [ viewer ];
        const runtime = scene.Start(Renderer, { Surface: { ...scene.Factory,
            CustomHost: false } });
        try
        {
            const root = Renderer.CreateRoot(runtime, { Player: viewer });
            root.Render(h(C.View, { Dimension: "test:world" }, h(C.Bar, props as C.BarProps, child)));
            await scene.System.Until(() => scene.Errors.length > 0);
            assert.match(String(scene.Errors[0]!.Cause), message);
        }
        finally
        {
            await runtime.Dispose();
        }
    }
});
