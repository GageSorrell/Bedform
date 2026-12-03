/**
 * Qualifies text encoding, native anchors, clipping, private ownership and static placement resends.
 *
 * @module bedform/Test/SpatialText.test
 *
 * @file      SpatialText.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Recording fixtures retain observable operation order and infer callbacks. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as C from "../Source/Spatial/Components.js";
import * as Layout from "../Source/Spatial/Layout.js";
import * as Mode from "../Source/Spatial/ThemeMode.js";
import * as React from "../Source/Spatial/React/index.js";
import * as Renderer from "../Source/Spatial/Renderer.js";
import * as Text from "../Source/Spatial/Text.js";
import { Decode, Download } from "../Source/Spatial/Internal/RasterSource.js";
import { Estimate, MaxResolution, Rasterize } from "../Source/Spatial/Internal/RasterGrid.js";
import { GlyphWidth, Utf8Bytes } from "../Source/Spatial/Measurement.js";
import { InternalProp, Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import { Canvas } from "../Source/Spatial/Internal/TextMetrics.Generated.js";
import { GifWriter } from "omggif";
import Jpeg from "jpeg-js";
import type { Node } from "../Source/Spatial/Internal/Surface.js";
import { PNG } from "pngjs";
import { Prepare } from "../Source/Spatial/Internal/TextLines.js";
import { Scene } from "./SpatialRuntimeHarness.mjs";
import assert from "node:assert/strict";
import test from "node:test";

let Next = 0;

/**
 * Creates committed descriptors without depending on React scheduling.
 *
 * @category Testing
 * @since 1.0.0
 */
function N(
    Type: string, Props: Record<string, unknown> = {}, Children: Array<Node> = [], value?: string
): Node
{
    return { Id: ++Next,
        Type,
        Props,
        Children,
        Hidden: false,
        Text: value };
}

/**
 * Records the exact primitive ABI, exposing privacy at registration and every native mutation.
 *
 * @category Testing
 * @since 1.0.0
 */
function Fixture(onCreate?: () => void, onAdd?: () => void, clock?: () => number,
    resolveColor?: Text.Configuration["ResolveColor"])
{
    const records: Array<Text.Primitive & { Value: string;
        Location: Text.Location;
        Changes: Array<string>;
        Removed: number }> = [];
    const owned: Array<() => void> = [];
    const viewer = { id: "one",
        isValid: true };
    const factory = Text.CreateSurface({
        Dimension: (id) => id,
        ResolveColor: resolveColor,
        CreateText: (location, value) =>
        {
            const entry = {
                Value: value,
                Location: location,
                Changes: [] as Array<string>,
                Removed: 0,
                visibleTo: [] as Array<typeof viewer>,
                useRotation: false,
                rotation: { x: 0,
                    y: 0,
                    z: 0 },
                scale: 0,
                color: { red: 0,
                    green: 0,
                    blue: 0,
                    alpha: 0 },
                backgroundColorOverride: { red: 0,
                    green: 0,
                    blue: 0,
                    alpha: 1 },
                depthTest: false,
                textBackfaceVisible: true,
                backfaceVisible: true,
                setText: (text: string) =>
                {
                    entry.Value = text;
                    entry.Changes.push(text);
                },
                setLocation: (next: Text.Location) => { entry.Location = next; },
                remove: () => { entry.Removed++; }
            };
            records.push(entry);
            onCreate?.();
            return entry;
        },
        AddText: (primitive, dimension) =>
        {
            assert.deepEqual(primitive.visibleTo, [ viewer ]);
            assert.equal(primitive.depthTest, true);
            assert.equal(primitive.useRotation, true);
            assert.equal(primitive.backgroundColorOverride.alpha, 0);
            assert.equal(primitive.textBackfaceVisible, false);
            assert.equal(primitive.backfaceVisible, false);
            assert.equal(dimension, "test:world");
            onAdd?.();
        }
    });
    const surface = factory.Create({ Viewer: viewer,
        RootId: 1,
        World: { getAllPlayers: () => [ viewer ] },
        System: { get currentTick(): number | undefined
        {
            return clock?.();
        } } as never,
        Native: { TextPrimitive: class {} },
        Own: (cleanup) =>
        {
            let active = true;
            const release = () =>
            {
                if (active)
                {
                    active = false;
                    cleanup();
                }
            };

            owned.push(release);
            return release;
        } });
    const commit = (children: Array<Node>, props: Record<string, unknown> = {}) =>
    {
        const root = N(Kind.View, { Dimension: "test:world",
            Width: 200,
            Height: 200,
            ...props }, children);
        const layout = Layout.Compute([ root ]);
        surface.Commit({ Revision: 1,
            Nodes: [ root ],
            Layout: layout });
        return layout;
    };

    return { records,
        surface,
        commit,
        owned,
        factory,
        viewer };
}

test("encoded nested runs restore outer colors and retain a single visual line", () =>
{
    const lines = Prepare("abc", [ { Id: 1,
        Start: 0,
        Length: 1,
        Color: "#4D4D4D" },
    { Id: 2,
        Start: 1,
        Length: 1,
        Color: "#FF5555" },
    { Id: 1,
        Start: 2,
        Length: 1,
        Color: "#4D4D4D" } ], { Color: "#4D4D4D" });
    assert.equal(lines.length, 1);
    assert.equal(lines[0].Encoded, "\u2065a§cb§rc\u2065");
    assert.throws(() => Prepare("x", [ { Id: 1,
        Start: 0,
        Length: 1,
        Color: "#FFFFFF80" } ], {}), /alpha/u);
});

test("wrapping counts final formatting and switch bytes and never splits supplementary characters", () =>
{
    const boundary = Prepare("a".repeat(126), [], {});
    assert.deepEqual(boundary.map((line) => line.Value.length), [ 122, 4 ]);
    assert.equal(Utf8Bytes(boundary[0].Encoded), 128);
    for (const source of [ "a".repeat(500), "😀".repeat(100), "§c" + "界".repeat(100), "a\n\nb" ])
    {
        const lines = Prepare(source, [], {});
        assert.equal(lines.map((line) => line.Value).join(""), source.replaceAll("\n", ""));
        assert.ok(lines.every((line) => Utf8Bytes(line.Encoded) <= 128));
        assert.ok(lines.every((line) => !/[\uD800-\uDBFF]$/u.test(line.Value)));
    }

    const wrapped = Prepare("§c" + "界".repeat(100), [], {});
    assert.ok(wrapped.slice(1).every((line) => line.Encoded.includes("§c")));
    assert.throws(() => Prepare("a\u0000b", [], {}), /U\+0000/u);
    for (const code of "0123456789abcdefghijmnpqrstuvr")
    {
        assert.doesNotThrow(() => Prepare(`§${code}a`, [], {}));
    }

    for (const code of [ "k", "l", "o", "z" ])
    {
        assert.throws(() => Prepare(`§${code}x`, [], {}), /formatting/u);
    }

    assert.doesNotThrow(() => Prepare("§lx", [], { Measure: (text) => text.replace(/§./gu, "").length * 2 }));
    assert.throws(() => Prepare("x", [], { Measure: () => NaN }), /finite/u);
});

test("spatial Text transmits only authored ink for both Mojangles and Legacy labels", () =>
{
    const labels = [ "Controls", "Count 0", "Lamp off", "+", "Level 50%", "Near only", "Scroll" ];
    const text = labels.join("\n");
    const switchCell = "\u2065";
    const mojangles = Prepare(text, [], {});
    assert.deepEqual(mojangles.map((line) => line.Encoded),
        labels.map((label) => switchCell + label + switchCell));
    assert.ok(mojangles.some((line) => line.PaddedWidth % 2 !== 0));
    assert.deepEqual(Prepare(text, [], { Font: C.TextFont.Legacy }).map((line) => line.Encoded), labels);
});

test("button and tab labels default to Legacy and respect explicit fonts and Unicode fallback", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const h = React.createElement;
    try
    {
        root.Render(h(C.View, { Dimension: "test:world" },
            h(C.Button, null, h(C.Row, null, h(C.Text, null, "Play ", h(C.Text, null, "now")))),
            h(C.Button, null, h(C.Text, { Font: C.TextFont.Mojangles }, "Options")),
            h(C.Button, null, h(C.Text, null, "Play 界")),
            h(C.FramedPanel, null, h(C.Tabs, null, h(C.TabButton, null, h(C.Text, null, "1")))),
            h(C.Text, null, "Outside")));
        await scene.System.Until(() => fixture.records.length === 5);
        assert.deepEqual(fixture.records.map(({ Value }) => Value).sort(), [
            "1", "Play now", "Play 界", "\u2065Options\u2065", "\u2065Outside\u2065"
        ]);
        const layout = root.Layout!;
        const view = layout.Views[0];
        for (const item of layout.Items)
        {
            for (const line of item.Text?.Lines ?? [])
            {
                const record = fixture.records.find(({ Value }) => Value === line.Encoded)!;
                const anchorOffset = line.Font === C.TextFont.Legacy ? 2.5 : 0.5;
                assert.equal(record.Location.y,
                    Layout.Project(view, { X: 0,
                        Y: item.Content.Y + line.Y + anchorOffset }, item.Depth).y);
            }
        }
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("Mojangles switches only large-font lines and Legacy scopes select measured font and pitch", () =>
{
    assert.ok(Object.isFrozen(C.TextFont));
    assert.equal(C.TextFont, Text.TextFont);
    const source = "AA\n界A\nAA";
    const fine = Prepare(source, [], {});
    assert.deepEqual(fine.map((line) => line.PrefixWidth), [ 9, 0, 9 ]);
    assert.equal(fine[0].Encoded, "\u2065AA\u2065");
    assert.equal(fine[1].Encoded.codePointAt(0), "界".codePointAt(0));
    const mixed = String.fromCodePoint(Canvas.Switch) + "AA";
    assert.equal(Prepare(mixed, [], {})[0].Encoded, `\u2065${mixed}\u2065`);

    const legacy = Prepare(source, [], { Font: C.TextFont.Legacy,
        LineGap: 1 });
    assert.deepEqual(legacy.map((line) => [ line.Font, line.Height, line.Y, line.PrefixWidth ]), [
        [ "Legacy", 12, 0, 0 ], [ "Mojangles", 10, 13, 0 ], [ "Legacy", 12, 24, 0 ]
    ]);
    assert.equal(legacy[0].Width, 2 * GlyphWidth(65, "Legacy"));
    assert.equal(legacy[1].Width, GlyphWidth(65, "Mojangles") + GlyphWidth("界".codePointAt(0)!, "Mojangles"));
    const uniform = Prepare(source, [], { Font: C.TextFont.Legacy,
        FallbackScope: "Text" });
    assert.deepEqual(uniform.map((line) => line.Encoded), fine.map((line) => line.Encoded));
    assert.deepEqual(uniform.map((line) => line.Y), [ 0, 10, 20 ]);

    const input = N(Kind.Text, { Font: C.TextFont.Legacy }, [ N("#text", {}, [], "A".repeat(30) + "界") ]);
    const item = Fixture().commit([ input ]).Items.find((entry) => entry.Id === input.Id)!;
    assert.equal(item.Text!.Lines.length, 1);
    assert.equal(item.Text!.Lines[0].Font, C.TextFont.Mojangles);
    assert.equal(item.Content.Height, item.Text!.Lines[0].Height);
});

test("Legacy validates static replacements, omits, replaces and rechecks callback results", () =>
{
    const font = { Font: C.TextFont.Legacy };
    assert.equal(Prepare("AA界AA", [], { ...font,
        Fallback: "Omit" })[0].Encoded, "AAAA");
    assert.equal(Prepare("AA界AA", [], { ...font,
        Fallback: { Replace: "XY" } })[0].Encoded, "AAXYAA");
    assert.throws(() => Prepare("AA", [], { ...font,
        Fallback: { Replace: "界" } }), /Fallback.Replace/u);
    assert.throws(() => Prepare("AA界", [], { ...font,
        Fallback: "Error" }), /cannot render "界"/u);
    const calls: Array<[string, number, string]> = [];
    const fixture = Fixture();
    const inner = N(Kind.Text, {}, [ N("#text", {}, [], "😀界") ]);
    const outer = N(Kind.Text, { ...font,
        Fallback: (character: string, index: number, line: string): string =>
        {
            calls.push([ character, index, line ]);
            return character === "😀" ? "XY界\u0000" : "界";
        } }, [ N("#text", {}, [], "AA\nAA"), inner ]);
    const layout = fixture.commit([ outer ]);
    assert.deepEqual(calls, [ [ "😀", 2, "AA😀界" ], [ "界", 4, "AA😀界" ] ]);
    assert.ok(fixture.records[1].Value.startsWith("AAXY"));
    assert.ok(!/[界😀]/u.test(fixture.records[1].Value) && !fixture.records[1].Value.includes("\u0000"));
    assert.equal(layout.TextDiagnostics.length, 2);
    assert.ok(layout.TextDiagnostics.every((entry) =>
        entry.NodeId === inner.Id && entry.ViewId === layout.Views[0].Id));
    assert.match(layout.TextDiagnostics[0].Message,
        /Replaced .* with "XY".*; omitted unsupported replacement/u);
    assert.match(layout.TextDiagnostics[1].Message, /Omitted "界"/u);
});

test("Ten maps lowercase and printable punctuation, uses inline fine metrics, and strips color", () =>
{
    const font = { Font: C.TextFont.Ten };
    const glyph = (offset: number): string => String.fromCodePoint(Canvas.TenBase + offset);
    const mapped = glyph(0x41 - 0x20);
    const [ line, second ] = Prepare("§caA界~§r\n|", [], { ...font,
        LineGap: 2 });
    assert.equal(line.Encoded, mapped.repeat(2) + "界" + glyph(68));
    assert.equal(line.Width, 2 * GlyphWidth(65, "Ten") + GlyphWidth("界".codePointAt(0)!, "Mojangles") +
        GlyphWidth(0x7E, "Ten"));
    assert.equal(line.PrefixWidth, 0);
    assert.equal(second.Y, 18);
    assert.equal(Prepare("é", [], font)[0].PrefixWidth, 9);
    assert.equal(Prepare("界", [], { ...font,
        Fallback: "Omit" })[0].Encoded, "");
    assert.equal(Prepare("界", [], { ...font,
        Fallback: { Replace: "a" } })[0].Encoded, mapped);
    assert.equal(Prepare("界", [], { ...font,
        Fallback: () => "a界" })[0].Encoded, mapped);
    assert.throws(() => Prepare("界", [], { ...font,
        Fallback: "Error" }), /cannot render/u);
    assert.ok(Prepare("界\nA", [], { ...font,
        FallbackScope: "Text" }).every((row) => row.PrefixWidth === 0));
    assert.equal(Text.ToLegacyGlyphs("A\u{1FB00}界"), "A" + String.fromCodePoint(Canvas.First) + "界");
    assert.match(Prepare("\u{1FB00}", [], {})[0].Encoded, /\u{1FB00}/u);
});

test("byte and glyph budgets wrap substituted text without dropping replacement continuations", () =>
{
    for (const font of [ C.TextFont.Ten, C.TextFont.Legacy ])
    {
        const lines = Prepare("界", [], { Font: font,
            Fallback: { Replace: "A".repeat(333) } });
        assert.equal(lines.map((line) => line.Value).join(""), "界");
        assert.equal(lines.map((line) => line.Encoded).join("").length, 333);
        assert.ok(lines.every((line) => Utf8Bytes(line.Encoded) <= 128));
        if (font === C.TextFont.Ten)
        {
            assert.equal(Utf8Bytes(lines[0].Encoded), 126);
            assert.ok(Prepare("界".repeat(43), [], { Font: font }).every((line) => line.Encoded.length <= 42));
        }
    }
});

/**
 * React boundary used to observe layout-originated font errors in the normal render path.
 *
 * @category Testing
 * @since 1.0.0
 */
class FontBoundary extends React.Component<React.PropsWithChildren, { Failed: boolean }>
{
    state = { Failed: false };

    /**
     * Selects the fallback after the Text guard throws.
     *
     * @category Testing
     * @since 1.0.0
     */
    static getDerivedStateFromError(): { Failed: boolean }
    {
        return { Failed: true };
    }

    /**
     * Renders the boundary's fallback after failure.
     *
     * @category Testing
     * @since 1.0.0
     */
    render(): React.ReactNode
    {
        return this.state.Failed ? React.createElement(C.Text, null, "recovered") : this.props.children;
    }
}

test("React routes font errors to a boundary and inherited Ten props produce scoped diagnostics", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const frame = (child: React.ReactNode) => React.createElement(C.View, { Dimension: "test:world" }, child);
    try
    {
        root.Render(frame(React.createElement(C.Text, { Font: C.TextFont.Ten,
            Fallback: { Replace: "a" },
            FallbackScope: "Text" },
        React.createElement(C.Text, { Color: "#FF000080" }, "§c界"))));
        await scene.System.Until(() => fixture.records.length === 1);
        assert.equal(fixture.records[0].Value, String.fromCodePoint(Canvas.TenBase + 0x41 - 0x20));
        assert.equal(fixture.records[0].color.red, 0x4D / 255);
        assert.equal(fixture.records[0].color.alpha, 1);
        const messages = scene.Errors.filter(({ Phase }) => Phase === "diagnostic")
            .map(({ Cause }) => String(Cause));
        assert.equal(messages.length, 2);
        assert.ok(messages.every((message) => /Widget View #\d+, Text #\d+:/u.test(message)));
        assert.ok(messages.some((message) => message.includes("ignores Color")));
        assert.ok(messages.some((message) => message.includes("Replaced \"界\" with \"a\"")));

        root.Render(frame(React.createElement(C.Text, { Font: C.TextFont.Legacy,
            Fallback: "Error" }, "outer ", React.createElement(FontBoundary, null,
            React.createElement(C.Text, null, "界")))));
        await scene.System.Until(() => fixture.records.some((record) => record.Value.includes("recovered")));
        assert.ok(scene.Errors.some(({ Phase, Cause }) =>
            Phase === "caught" && String(Cause).includes("cannot render \"界\"")));
        assert.equal(root.Disposed, false);
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("each outer Text visual line has one private primitive with measured rounded alignment", () =>
{
    for (const align of [ "start", "center", "end" ] as const)
    {
        const fixture = Fixture();
        const text = N(Kind.Text, { Width: 60,
            TextAlign: align }, [ N("#text", {}, [], "Count 0\ni") ]);
        const layout = fixture.commit([ text ]);
        assert.equal(fixture.records.length, 2);
        const item = layout.Items.find((entry) => entry.Id === text.Id)!;
        const scale = layout.Views[0].PixelsPerBlock;
        for (const [ index, record ] of fixture.records.entries())
        {
            const line = item.Text!.Lines[index];
            assert.equal(record.Value, `\u2065${line.Value}\u2065`);
            const halfWidth = Math.floor(line.PaddedWidth / 2);
            const actualStart = record.Location.x * scale - halfWidth + line.PrefixWidth;
            assert.ok(Math.abs(actualStart - (item.Content.X + line.X)) < 1e-9);
            assert.equal(record.Location.y, -(item.Content.Y + line.Y + 0.5) / scale);
            assert.equal(record.scale, 1 / (scale * Text.BlocksPerLargePixel));
            assert.equal(record.Location.dimension, "test:world");
            assert.equal(record.color.red, 0x4D / 255);
        }

        fixture.surface.Dispose();
        fixture.owned.forEach((release) => release());
        assert.ok(fixture.records.every((record) => record.Removed === 1));
    }
});

test("a viewer color override updates the existing line once and restores its committed color", () =>
{
    const white = { red: 1,
        green: 1,
        blue: 1,
        alpha: 1 };
    let hovered = false;
    const fixture = Fixture(undefined, undefined, undefined, (_item, _layout, context) =>
        hovered && context.Viewer.id === "one" ? white : undefined);
    fixture.commit([ N(Kind.Text, { Color: "#202020" }, [ N("#text", {}, [], "Button") ]) ]);
    const primitive = fixture.records[0];
    assert.equal(primitive.color.red, 0x20 / 255);
    hovered = true;
    fixture.surface.Update();
    fixture.surface.Update();
    assert.deepEqual(primitive.color, white);
    assert.equal(primitive.Changes.length, 1);
    hovered = false;
    fixture.surface.Update();
    assert.equal(primitive.color.red, 0x20 / 255);
    assert.equal(primitive.Changes.length, 2);
    assert.equal(fixture.records.length, 1);
    assert.equal(primitive.Removed, 0);
});

test("unchanged commits do not setText; static placement resends once after five ticks", () =>
{
    const fixture = Fixture();
    const text = N(Kind.Text, {}, [ N("#text", {}, [], "abc") ]);
    fixture.commit([ text ]);
    fixture.commit([ text ]);
    const primitive = fixture.records[0];
    for (let tick = 0; tick < 4; tick++)
    {
        fixture.surface.Update();
    }

    assert.equal(primitive.Changes.length, 0);
    fixture.surface.Update();
    assert.equal(primitive.Changes.length, 1);
    for (let tick = 0; tick < 20; tick++)
    {
        fixture.surface.Update();
    }

    assert.equal(primitive.Changes.length, 1);
    const updated = { ...text,
        Children: [ N("#text", {}, [], "xyz") ] };
    fixture.commit([ updated ]);
    assert.equal(fixture.records.length, 1);
    assert.equal(primitive.Changes.length, 2);
    fixture.commit([]);
    assert.equal(primitive.Removed, 1);
    fixture.surface.Update();
    assert.equal(primitive.Changes.length, 2);
});

test("nested text merges; ScrollView partial and hidden lines never allocate", () =>
{
    const fixture = Fixture();
    const inner = N(Kind.Text, { Color: "#FF5555" }, [ N("#text", {}, [], "b") ]);
    const text = N(Kind.Text, {}, [ N("#text", {}, [], "a"), inner, N("#text", {}, [], "c") ]);
    fixture.commit([ text ]);
    assert.equal(fixture.records.length, 1);
    assert.match(fixture.records[0].Value, /a§cb§rc/u);
    const clipped = fixture.commit([ N(Kind.ScrollView, { Width: 100,
        Height: 9 }, [ text ]) ]);
    assert.ok(!Layout.HitTest(clipped, clipped.Views[0].Id, { X: 1,
        Y: 1 })
        .some((item) => item.Id === text.Id));
    assert.equal(fixture.records.length, 1);
    assert.equal(fixture.records[0].Removed, 1);
    fixture.commit([ { ...text,
        Hidden: true } ]);
    assert.equal(fixture.records.length, 1);
});

test("ScrollView clips Canvas private-use glyphs with their native text line", () =>
{
    const fixture = Fixture();
    const glyph = String.fromCodePoint(Canvas.First);
    const line = N(Kind.Text, { Font: "Legacy" }, [ N("#text", {}, [], glyph) ]);
    const scroll = N(Kind.ScrollView, { Height: 32,
        Width: 32 }, [ line ]);
    const full = fixture.commit([ scroll ]);
    const [ primitive ] = fixture.records;
    assert.ok(primitive.Value.includes(glyph));

    const height = full.Items.find((item) => item.Id === line.Id)!.Text!.Lines[0]!.Height;
    const layout = fixture.commit([ { ...scroll,
        Props: { ...scroll.Props,
            Height: height - 1 } } ]);
    assert.equal(fixture.records.length, 1);
    assert.equal(primitive.Removed, 1);
    assert.ok(!Layout.HitTest(layout, layout.Views[0]!.Id, { X: 1,
        Y: 1 }).some((item) => item.Id === line.Id));
});

test("native tick deadlines exclude the placement tick from the five-tick resend delay", () =>
{
    let tick = 100;
    const fixture = Fixture(undefined, undefined, () => tick);
    fixture.commit([ N(Kind.Text, {}, [ N("#text", {}, [], "abc") ]) ]);
    fixture.surface.Update();
    tick = 104;
    fixture.surface.Update();
    assert.equal(fixture.records[0].Changes.length, 0);
    tick = 105;
    fixture.surface.Update();
    assert.equal(fixture.records[0].Changes.length, 1);
});

test("reentrant disposal during native allocation prevents registration and removes the new handle", () =>
{
    const fixture = Fixture(() => fixture.surface.Dispose());
    fixture.commit([ N(Kind.Text, {}, [ N("#text", {}, [], "abc") ]) ]);
    assert.equal(fixture.records.length, 1);
    assert.equal(fixture.records[0].Removed, 1);
    fixture.surface.Update();
    assert.equal(fixture.records[0].Changes.length, 0);
});

test("registration failure retires the root and releases the allocated primitive", async () =>
{
    const fixture = Fixture(undefined, () =>
    {
        throw new Error("injected registration failure");
    });
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    try
    {
        root.Render(React.createElement(C.View, { Dimension: "test:world" },
            React.createElement(C.Text, null, "failure")));
        await scene.System.Until(() => root.Disposed);
        await root.Unmount();
        assert.equal(fixture.records.length, 1);
        assert.equal(fixture.records[0].Removed, 1);
        assert.ok(scene.Errors.some((failure) => String(failure.Cause).includes("injected")));
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("fixed text faces the View front and uses the resolved overlap depth", () =>
{
    for (const degrees of [ 0, 90, 180, 270, -270 ])
    {
        const fixture = Fixture();
        const angle = degrees * Math.PI / 180;
        const layout = fixture.commit([ N(Kind.Panel, { Width: 100,
            Height: 20,
            BackgroundColor: "#123456" }, [ N(Kind.Text, {}, [ N("#text", {}, [], "hi") ]) ]) ], {
            Transform: { position: { x: 0,
                y: 0,
                z: 0 },
            rotation: { x: 0,
                y: Math.sin(angle / 2),
                z: 0,
                w: Math.cos(angle / 2) } }
        });
        const { rotation, Location: location, depthTest } = fixture.records[0];
        const readable = rotation.y * Math.PI / 180;
        assert.ok(rotation.y > -180 && rotation.y <= 180);
        assert.ok(Math.abs(-Math.sin(readable) - Math.sin(angle)) < 1e-10);
        assert.ok(Math.abs(-Math.cos(readable) - Math.cos(angle)) < 1e-10);
        const text = layout.Items.find((item) => item.Text)!;
        const panel = layout.Items.find((item) => item.Type === Kind.Panel)!;
        assert.equal(text.Layer, panel.Layer);
        assert.ok(text.Depth > panel.Depth);
        assert.ok(Math.abs(location.x * Math.sin(angle) + location.z * Math.cos(angle) - text.Depth) < 1e-10);
        assert.equal(depthTest, true);
    }
});

test("tilted and rolled Views retain their text plane orientation", () =>
{
    const fixture = Fixture();
    const pitch = 25 * Math.PI / 360;
    const roll = 35 * Math.PI / 360;
    fixture.commit([ N(Kind.Text, {}, [ N("#text", {}, [], "hi") ]) ], {
        Transform: { position: { x: 40,
            y: 65,
            z: -90 },
        rotation: { x: Math.sin(pitch) * Math.cos(roll),
            y: -Math.sin(pitch) * Math.sin(roll),
            z: Math.cos(pitch) * Math.sin(roll),
            w: Math.cos(pitch) * Math.cos(roll) } }
    });
    const rotation = fixture.records[0].rotation;
    assert.ok(Math.abs(rotation.x + 25) < 1e-10);
    assert.equal(rotation.y, 180);
    assert.ok(Math.abs(rotation.z - 35) < 1e-10);
});

test("generated stack counts, callout headings and PUA text share the native text path", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const glyph = String.fromCodePoint(0xE200);
    const tree = (quantity: number): React.ReactNode =>
        React.createElement(C.ThemeProvider, { Tokens: { Foreground: "#19A7D3" } },
            React.createElement(C.View, { Dimension: "test:world" },
                React.createElement(C.Slot, null,
                    React.createElement(C.ItemStack, { Item: "minecraft:stone",
                        Quantity: quantity })),
                React.createElement(C.Callout, { Kind: "Tip" },
                    React.createElement(C.Text, null, glyph))));
    const live = () => fixture.records.filter((entry) => entry.Removed === 0);
    try
    {
        root.Render(tree(12));
        await scene.System.Until(() => live().length === 3);
        assert.ok(live().some((entry) => entry.Value.includes("Tip")));
        assert.ok(live().some((entry) => entry.Value.includes(glyph)));
        const initial = root.Layout!;
        const stack = initial.Items.find((item) => item.Type === Kind.ItemStack)!;
        const count = initial.Items.find((item) => item.Text?.Value === "12")!;
        assert.equal(count.ParentId, stack.Id);
        assert.equal(count.Bounds.X + count.Bounds.Width, stack.Content.X + stack.Content.Width);
        assert.equal(count.Bounds.Y + count.Bounds.Height, stack.Content.Y + stack.Content.Height);
        assert.ok(count.Depth > stack.Depth);
        assert.equal(live().find((entry) => entry.Value.includes("12"))!.color.red, 0x19 / 255);
        root.Render(tree(34));
        await scene.System.Until(() => live().some((entry) => entry.Value.includes("34")));
        assert.equal(root.Layout!.Items.find((item) => item.Text?.Value === "34")!.Id, count.Id);
        root.Render(tree(1));
        await scene.System.Until(() => live().length === 2);
        assert.ok(live().every((entry) => !entry.Value.includes("34")));
        assert.deepEqual(scene.Errors, []);
    }
    finally
    {
        await runtime.Dispose();
    }
});

test("reactive themes, explicit colors, nested contexts and roots update the native text path", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const isolated = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    let mounts = 0;
    let cleanups = 0;

    /**
     * Observes the themed child's React lifetime.
     *
     * @category Testing
     * @since 1.0.0
     */
    function Label(): React.ReactElement
    {
        React.useEffect(() =>
        {
            mounts++;
            return () =>
            {
                cleanups++;
            };
        }, []);
        return React.createElement(C.Text, null, "theme");
    }

    const tree = (theme: C.ThemeProviderProps["theme"], color: string): React.ReactNode =>
        React.createElement(C.ThemeProvider, { theme,
            Tokens: { Foreground: color,
                ControlPadding: 6 } },
        React.createElement(C.View, { Dimension: "test:world" },
            React.createElement(C.Panel, null,
                React.createElement(Label),
                React.createElement(C.Button, { BackgroundColor: "#123456",
                    Padding: 2 }, React.createElement(C.Text, { Color: "#19A7D3" }, "explicit")),
                React.createElement(C.ThemeProvider, { Tokens: { Foreground: "#123456" } },
                    React.createElement(C.Button, null, React.createElement(C.Text, null, "nested"))),
                React.createElement(C.ThemeProvider, { theme: "dark" },
                    React.createElement(C.Panel, null, React.createElement(C.Text, null, "fixed"))))));
    try
    {
        root.Render(tree("dark", "#ABCDEF"));
        isolated.Render(React.createElement(C.View, { Dimension: "test:world" },
            React.createElement(C.Panel, null, React.createElement(C.Text, null, "isolated"))));
        await scene.System.Until(() => fixture.records.length === 5 && mounts === 1);
        const initial = root.Layout!.Items.find((item) => item.Text?.Value === "theme")!;
        assert.equal(initial.Props.Color, "#ABCDEF");
        assert.equal(root.Layout!.Items.find((item) => item.Type === Kind.Panel)!.Props.BackgroundColor,
            C.Theme.Dark.Background);
        root.Render(tree(Mode.Light, "#654321"));
        await scene.System.Until(() => fixture.records.some((entry) => entry.Removed === 0 &&
            entry.Value.includes("theme") && entry.color.red === 0x65 / 255));
        assert.equal(root.Layout!.Items.find((item) => item.Text?.Value === "theme")!.Id, initial.Id);
        const panels = root.Layout!.Items.filter((item) => item.Type === Kind.Panel);
        assert.deepEqual(panels.map((item) => item.Props.BackgroundColor),
            [ C.Theme.Light.Background, C.Theme.Dark.Background ]);
        const buttons = root.Layout!.Items.filter((item) => item.Type === Kind.Button);
        assert.deepEqual(buttons.map((item) => [ item.Props.BackgroundColor, item.Props.Padding ]),
            [ [ "#123456", 2 ], [ C.Theme.Light.Control, 6 ] ]);
        assert.equal(isolated.Layout!.Items.find((item) => item.Type === Kind.Panel)!.Props.BackgroundColor,
            C.Theme.Dark.Background);
        assert.equal(mounts, 1);
        assert.equal(cleanups, 0);
        const colorOf = (value: string) => fixture.records.find((entry) =>
            entry.Removed === 0 && entry.Value.includes(value))!.color;
        assert.equal(colorOf("explicit").red, 0x19 / 255);
        assert.equal(colorOf("nested").red, 0x12 / 255);
        assert.equal(colorOf("fixed").red, 0x4D / 255);
        assert.equal(colorOf("isolated").red, 0x4D / 255);
        assert.deepEqual(scene.Errors, []);
    }
    finally
    {
        await runtime.Dispose();
    }

    assert.ok(fixture.records.every((entry) => entry.Removed === 1));
    assert.equal(cleanups, 1);
    assert.equal(scene.System.Timers.size, 0);
});

test("runtime raster formats, palette controls and automatic physical resolution", async () =>
{
    const png = new PNG({ width: 8,
        height: 4 });
    for (let index = 0; index < 32; index++)
    {
        png.data.set([ index * 8, (index % 2) * 255, 23, 255 ], index * 4);
    }

    const bytes = PNG.sync.write(png);
    const dataUrl = "data:image/png;base64," + bytes.toString("base64");
    const raster = await Decode(dataUrl);
    assert.deepEqual(raster.Pixels, new Uint8Array(png.data));
    assert.deepEqual(await Decode(new Blob([ bytes ])), raster);
    assert.deepEqual(await Decode(bytes.toString("base64").replace(/=+$/u, "")), raster);

    const jpeg = await Decode(Jpeg.encode({ data: png.data,
        width: 8,
        height: 4 }, 100).data);
    assert.deepEqual([ jpeg.Width, jpeg.Height, jpeg.Pixels.length ], [ 8, 4, 128 ]);
    const gif = await Decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
    assert.deepEqual([ gif.Width, gif.Height, gif.Pixels[3] ], [ 1, 1, 0 ]);
    await assert.rejects(Decode(bytes.subarray(0, bytes.length - 5)), /Truncated PNG/u);

    const box = { X: 0,
        Y: 0,
        Width: 128,
        Height: 64 };
    const exact = Rasterize(raster, box, { Source: bytes,
        Colors: false }, 8)!;
    const indexed = Rasterize(raster, box, { Source: bytes }, 8)!;
    assert.deepEqual([ exact.Width, exact.Height ], [ 8, 4 ]);
    assert.equal(new Set(exact.Colors).size, 32);
    assert.ok(new Set(indexed.Colors).size <= 8);
    assert.deepEqual(Rasterize(raster, box, { Source: bytes,
        Dither: false }, 8),
    Rasterize(raster, box, { Source: bytes,
        Dither: 0 }, 8));
    assert.equal(Estimate(raster, box, { Source: bytes,
        PixelSize: 0.25 }, 32, 1), 16);
    assert.equal(Estimate(raster, box, { Source: bytes,
        Resolution: 13 }, 32, 1), 13);
    assert.equal(Estimate(raster, box, { Source: bytes,
        PixelSize: 0.001 }, 32, 1), MaxResolution);
    const finest = Rasterize(raster, box, { Source: bytes }, MaxResolution)!;
    assert.deepEqual([ MaxResolution, finest.Width, finest.Height ], [ 128, 128, 64 ]);
    assert.ok(Estimate(raster, box, { Source: bytes }, 128, 1) >
        Estimate(raster, box, { Source: bytes }, 128, 16));
    assert.ok(Estimate(raster, box, { Source: bytes }, 256, 1) >
        Estimate(raster, box, { Source: bytes }, 512, 1));
});

test("runtime Image loads through React, fills its parent and owns private colored tiles", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const png = new PNG({ width: 2,
        height: 1 });
    png.data.set([ 77, 77, 77, 255, 255, 0, 0, 255 ]);
    const bytes = PNG.sync.write(png);
    const url = "https://example.invalid/test.png";
    const fetched: Array<string> = [];
    const load = async (source: string): Promise<Uint8Array> =>
    {
        fetched.push(source);
        return bytes;
    };

    try
    {
        root.Render(React.createElement(C.View, { Dimension: "test:world",
            Width: 40,
            Height: 40 },
        React.createElement(C.Image, { Source: url,
            Load: load,
            Fill: true,
            ObjectFit: "contain",
            Resolution: 2,
            Colors: false })));
        await scene.System.Until(() => fixture.records.length === 2);
        assert.deepEqual(fetched, [ url ]);
        assert.equal(root.Layout!.Items.find((item) => item.Type === Kind.Image)!.Content.Height, 40);
        const octant = String.fromCodePoint(Canvas.OctantBase + 1);
        assert.ok(fixture.records.some((entry) => entry.Value === octant));
        assert.ok(fixture.records.some((entry) => entry.Value.includes("█") && entry.color.red === 1));
    }
    finally
    {
        await runtime.Dispose();
    }

    assert.ok(fixture.records.every((entry) => entry.Removed === 1));
    assert.deepEqual(scene.Errors, []);
});

test("resolution changes coalesce in a rolling ten-tick window and resume with the newest request", () =>
{
    let tick = 0;
    const fixture = Fixture(undefined, undefined, () => tick);
    const pixels = new Uint8Array(8 * 8 * 4).fill(255);
    const raster = { Width: 8,
        Height: 8,
        Pixels: pixels };
    const image = N(Kind.Image);
    const commit = (Resolution: number) => fixture.commit([ { ...image,
        Props: { [InternalProp.Raster]: raster,
            Width: 64,
            Height: 64,
            Resolution,
            Colors: false } } ]);
    const scale = () => fixture.records.find((entry) => !entry.Removed)!.scale;
    commit(2);
    const first = scale();
    tick++;
    commit(4);
    assert.notEqual(scale(), first);
    const second = scale();
    tick++;
    commit(6);
    assert.notEqual(scale(), second);
    const third = scale();
    tick++;
    commit(8);
    assert.equal(scale(), third);
    tick = 12;
    fixture.surface.Update();
    assert.equal(scale(), third);
    tick = 13;
    fixture.surface.Update();
    assert.equal(scale(), second / 2);
    fixture.surface.Dispose();
});

test("a URL Image shows an inline blur before HTTP settles and through View loading", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const thumb = new PNG({ width: 1,
        height: 1 });
    thumb.data.set([ 255, 0, 0, 255 ]);
    const preview = `data:image/png;base64,${PNG.sync.write(thumb).toString("base64")}` as const;
    const body = new PNG({ width: 4,
        height: 2 });
    for (let index = 0; index < body.data.length; index += 4)
    {
        body.data.set([ 0, 0, 255, 255 ], index);
    }

    const url = "https://example.invalid/image";
    const requests: Array<string> = [];
    let respond!: (response: C.ImageHttpResponse) => void;
    const request = new Promise<C.ImageHttpResponse>((resolve) =>
    {
        respond = resolve;
    });
    const http: C.ImageHttp = { get: (source) =>
    {
        requests.push(source);
        return request;
    } };
    let loaded = 0;
    const onLoad = (): void =>
    {
        loaded++;
    };

    const render = (Loading: boolean) => root.Render(React.createElement(C.View, { Dimension: "test:world",
        ImageHttp: http,
        Loading }, React.createElement(C.Image, { Source: url,
        Width: 32,
        Height: 16,
        Placeholder: "blur",
        BlurDataURL: preview,
        OnLoad: onLoad,
        Resolution: 2 })));
    const item = () => root.Layout!.Items.find((entry) => entry.Type === Kind.Image)!;

    try
    {
        render(true);
        await scene.System.Until(() =>
            fixture.records.some((entry) => !entry.Removed && entry.color.red === 1));
        assert.deepEqual(requests, [ url ]);
        assert.equal(item().Props[InternalProp.RasterPreview], 12);
        assert.equal(loaded, 0);

        respond({ status: 200,
            body: PNG.sync.write(body).toString("base64") });
        await scene.System.Until(() => item().Bounds.Width === 32 &&
            (item().Props[InternalProp.RasterIntrinsic] as Awaited<ReturnType<typeof Decode>>).Width === 4);
        assert.equal(loaded, 0);
        assert.equal(item().Props[InternalProp.RasterPreview], 12);
        assert.ok(fixture.records.filter((entry) => !entry.Removed).every((entry) => entry.color.red === 1));

        render(false);
        await scene.System.Until(() => loaded === 1 &&
            fixture.records.some((entry) => !entry.Removed && entry.color.blue === 1));
        assert.equal(item().Props[InternalProp.RasterPreview], undefined);
        assert.deepEqual(requests, [ url ]);
    }
    finally
    {
        await runtime.Dispose();
    }

    assert.deepEqual(scene.Errors, []);
});

test("object placeholders downscale local rasters and use a separate octant resolution", async () =>
{
    const fixture = Fixture();
    const scene = new Scene();
    scene.Players = [ fixture.viewer ];
    const runtime = scene.Start(Renderer, { Surface: fixture.factory });
    const root = Renderer.CreateRoot(runtime, { Player: fixture.viewer });
    const png = new PNG({ width: 8,
        height: 4 });
    png.data.fill(255);
    const Source = PNG.sync.write(png);
    let ready!: () => void;
    const Loading = new Promise<void>((resolve) =>
    {
        ready = resolve;
    });
    const render = () => root.Render(React.createElement(C.View, { Dimension: "test:world",
        Loading }, React.createElement(C.Image, { Source,
        ObjectFit: "contain",
        Placeholder: { Resolution: 3,
            SourceResolution: 1 },
        Resolution: 8 })));
    const item = () => root.Layout?.Items.find((entry) => entry.Type === Kind.Image);

    try
    {
        render();
        await scene.System.Until(() => item()?.Props[InternalProp.Raster] !== undefined);
        const raster = item()!.Props[InternalProp.Raster] as Awaited<ReturnType<typeof Decode>>;
        assert.deepEqual([ raster.Width, raster.Height ], [ 1, 1 ]);
        assert.deepEqual([ item()!.Bounds.Width, item()!.Bounds.Height ], [ 8, 4 ]);
        assert.equal(item()!.Props[InternalProp.RasterPreview], 3);
        const grid = Rasterize(raster, { X: 0,
            Y: 0,
            Width: 8,
            Height: 8 }, { ObjectFit: "contain",
            Source }, 4)!;
        assert.deepEqual([ grid.Width, grid.Height, grid.Top ], [ 4, 2, 2 ]);
        ready();
        await scene.System.Until(() => item()!.Props[InternalProp.RasterPreview] === undefined);
        const full = item()!.Props[InternalProp.Raster] as Awaited<ReturnType<typeof Decode>>;
        assert.deepEqual([ full.Width, full.Height ], [ 8, 4 ]);
    }
    finally
    {
        await runtime.Dispose();
    }

    assert.deepEqual(scene.Errors, []);
});

test("server-net images preserve encoded bodies and report HTTP or byte conversion failures", async () =>
{
    const png = new PNG({ width: 1,
        height: 1 });
    png.data.set([ 12, 34, 56, 255 ]);
    const bytes = PNG.sync.write(png);
    const url = "https://example.invalid/thumbnail";
    const response = (body: string, status: number = 200): C.ImageHttp => ({ get: async () => ({ body,
        status }) });
    const encoded = await Download(url, response("data:image/png;base64," + bytes.toString("base64") + "\n"));
    const raw = await Download(url, response(bytes.toString("latin1")));
    assert.deepEqual((await Decode(encoded)).Pixels, new Uint8Array(png.data));
    assert.deepEqual((await Decode(raw)).Pixels, new Uint8Array(png.data));
    await assert.rejects(Download(url, response("missing", 404)), /HTTP 404/u);
    await assert.rejects(Download(url, response("\uFFFDPNG")), /could not preserve the image bytes/u);
});

test("runtime Image decodes independent lossy WebP, lossless WebP and AVIF fixtures", async () =>
{
    const avif = "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljd" +
        "AAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAA" +
        "AiAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAA" +
        "AAAAAQAAAAEAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAA" +
        "AAAQABBAECgwQAAAAqbWRhdAoKAAAAAZ/59fMAgDIUEADAAAACgAAAAKmObLaqsca2hUA=";
    const sources = [
        "data:image/avif;base64," + avif,
        "data:image/webp;base64,UklGRhwAAABXRUJQVlA4TA8AAAAvD8ADAAcQ9Y/+ByKi/wEA",
        "data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoQABAAAgA0JaACdLoB+" +
            "AADsAD+8Oj3/yC5YXXI1/8gP+QH/ID/+PIAAAA="
    ];
    const before = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
    const decoded = await Promise.all(sources.map((source) => Decode(source)));
    for (const raster of decoded)
    {
        assert.deepEqual([ raster.Width, raster.Height ], [ 16, 16 ]);
        assert.ok(raster.Pixels[0] > 250 && raster.Pixels[1] <= 2 && raster.Pixels[2] <= 2);
        assert.equal(raster.Pixels[3], 255);
    }

    assert.deepEqual(Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64"), before);
});

test("animated GIFs composite transparency and disposal before advancing at up to twelve fps", async () =>
{
    const bytes = new Uint8Array(4_096);
    const writer = new GifWriter(bytes, 2, 1, { palette: [ 0, 0xFF_00_00, 0x00_FF_00, 0x00_00_FF ] });
    writer.addFrame(0, 0, 2, 1, [ 1, 1 ], { delay: 3 });
    writer.addFrame(0, 0, 2, 1, [ 2, 0 ], { delay: 3,
        disposal: 3,
        transparent: 0 });
    writer.addFrame(1, 0, 1, 1, [ 3 ], { delay: 3,
        disposal: 2,
        transparent: 0 });
    writer.addFrame(0, 0, 1, 1, [ 2 ], { delay: 3 });
    const animation = (await Decode(bytes.subarray(0, writer.end()))).Animation!;
    assert.deepEqual(animation.Ends, [ 30, 60, 90, 120 ]);
    assert.deepEqual(animation.Frames.map((frame) => Array.from(frame)), [
        [ 255, 0, 0, 255, 255, 0, 0, 255 ],
        [ 0, 255, 0, 255, 255, 0, 0, 255 ],
        [ 255, 0, 0, 255, 0, 0, 255, 255 ],
        [ 0, 255, 0, 255, 0, 0, 0, 0 ]
    ]);

    const large = new Uint8Array(8_192);
    const fast = new GifWriter(large, 1, 1, { palette: Array.from({ length: 64 }, (_, i) => i + 1) });
    for (let frame = 0; frame < 50; frame++)
    {
        fast.addFrame(0, 0, 1, 1, [ frame ], { delay: 3 });
    }

    const raster = await Decode(large.subarray(0, fast.end()));
    let tick = 0;
    const fixture = Fixture(undefined, undefined, () => tick);
    fixture.commit([ N(Kind.Image, { [InternalProp.Raster]: raster,
        Colors: false,
        Resolution: 1 }) ]);
    const primitive = fixture.records[0];
    let previous = primitive.color.blue;
    const changes: Array<number> = [];
    for (tick = 1; tick <= 20; tick++)
    {
        fixture.surface.Update();
        if (primitive.color.blue !== previous)
        {
            previous = primitive.color.blue;
            changes.push(tick);
        }
    }

    assert.deepEqual(changes, [ 2, 4, 5, 7, 9, 10, 12, 14, 15, 17, 19, 20 ]);
    fixture.commit([]);
    const retired = primitive.color.blue;
    fixture.surface.Update();
    assert.equal(primitive.Removed, 1);
    assert.equal(primitive.color.blue, retired);
    fixture.surface.Dispose();
});
