/**
 * Exercises spatial line encoding and private TextPrimitive presentation against the native BDS API.
 *
 * @module bedform-canvas/Test/Native/Text
 *
 * @file      Text.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Native evidence keeps operation order and contextual callbacks. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as Layout from "bedform/Spatial/Layout";
import * as Text from "bedform/Spatial/Text";
import type { Dimension, DimensionLocation, Player } from "@minecraft/server";
import { InternalProp, Kind } from "../../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { LegacyGlyph, ParticleSpawnOf, ParticleVariable, PatternGlyph, TenGlyph }
    from "../../Public/Glyph.js";
import { MolangVariableMap, TextPrimitive, system, world } from "@minecraft/server";
import { Decode } from "../../../../Package/Bedform/Source/Spatial/Internal/RasterSource.js";
import type { SurfaceNode } from "bedform/Spatial/Renderer";

/**
 * Checks actual native constructor, registration, flags, arbitrary RGB, private audience, line byte
 * limits, changed setText, static resend, clipping omission, owned removal and glyph particle tint
 * forwarding. Client appearance still requires visual verification.
 *
 * @throws { Error } If native text presentation differs from the committed line contract.
 *
 * @category Testing
 * @since 1.0.2
 */
export async function QualifyText(dimension: Dimension, player: Player): Promise<unknown>
{
    const check = (condition: unknown, message: string): void =>
    {
        if (!condition)
        {
            throw new Error(`Spatial text native: ${message}`);
        }
    };

    const records: Array<TextPrimitive> = [];
    const changes: Array<string> = [];
    const releases: Array<() => void> = [];
    let removed = 0;
    const white = { red: 1,
        green: 1,
        blue: 1,
        alpha: 1 };
    let hovered = false;
    const factory = Text.CreateSurface({ Dimension: () => dimension,
        ResolveColor: (_item, _layout, context) =>
            hovered && context.Viewer.id === player.id ? white : undefined,
        CreateText: (location, value) =>
        {
            const primitive = new TextPrimitive(location as DimensionLocation, value);
            check(primitive.text === value, "native constructor truncated or rejected an encoded line");
            const set = primitive.setText.bind(primitive);
            primitive.setText = (text): void =>
            {
                set(text);
                check(primitive.text === text, "native setText did not retain the transmitted line");
                changes.push(text as string);
            };

            records.push(primitive);
            return primitive as unknown as Text.Primitive;
        },
        AddText: (primitive) => world.primitiveShapesManager.addText(
            primitive as unknown as TextPrimitive, dimension) });
    const surface = factory.Create({ RootId: 1,
        Viewer: player,
        World: world,
        System: system,
        Native: { TextPrimitive },
        Own: (cleanup) =>
        {
            let active = true;
            const release = (): void =>
            {
                if (active)
                {
                    active = false;
                    cleanup();
                    removed++;
                }
            };

            releases.push(release);
            return release;
        } });
    const raw = (value: string): SurfaceNode => ({ Id: 3,
        Type: "#text",
        Props: {},
        Children: [],
        Hidden: false,
        Text: value });
    const commit = (
        value: string, clipped: boolean = false, color: string | null = "#19A7D3",
        font: (typeof Text.TextFont)[keyof typeof Text.TextFont] = Text.TextFont.Mojangles
    ): Layout.Result =>
    {
        const text: SurfaceNode = { Id: 2,
            Type: "bedform:Text",
            Props: { Width: 100,
                Color: color ?? undefined,
                Font: font,
                Layer: 2 },
            Children: [ raw(value) ],
            Hidden: false };
        const view: SurfaceNode = { Id: 1,
            Type: "bedform:View",
            Hidden: false,
            Props: { Dimension: dimension.id,
                Width: 200,
                Height: 100,
                Transform: { position: { x: player.location.x,
                    y: player.location.y + 2,
                    z: player.location.z + 4 },
                rotation: { x: 0,
                    y: 0,
                    z: 0,
                    w: 1 } } },
            Children: clipped ? [ { Id: 4,
                Type: "bedform:ScrollView",
                Hidden: false,
                Props: { Width: 100,
                    Height: 9 },
                Children: [ text ] } ] : [ text ] };
        const layout = Layout.Compute([ view ]);
        surface.Commit({ Revision: 1,
            Nodes: [ view ],
            Layout: layout });
        return layout;
    };

    try
    {
        const layout = commit("abc\ni");
        check(records.length === 2, "not exactly one primitive per line");
        check(records.every((text) => text.depthTest && text.useRotation && !text.backfaceVisible &&
            !text.textBackfaceVisible && text.backgroundColorOverride?.alpha === 0), "native flags");
        check(records.every((text) => text.visibleTo.length === 1 && text.visibleTo[0].id === player.id),
            "native audience");
        check(records.every((text) => text.dimension.id === dimension.id), "native dimension");
        const item = layout.Items.find((entry) => entry.Text)!;
        check(records.every((text) => text.rotation.y === 180 &&
            Math.abs(text.location.z - (layout.Views[0].Transform.position.z + item.Depth)) < 0.0001),
        "native forward yaw and resolved depth");
        check(Math.abs(records[0].color!.red - 0x19 / 255) < 0.0001, "native arbitrary RGB");
        for (let tick = 0; tick < 5; tick++)
        {
            await new Promise<void>((resolve) => system.runTimeout(resolve, 1));
            surface.Update();
        }

        check(changes.length === 2, "placement resend");
        commit("abc\ni");
        check(changes.length === 2, "unchanged text was sent");
        commit("xyz\ni");
        check(changes.length === 3, "changed text was not sent");
        hovered = true;
        surface.Update();
        check(records.length === 2 && records.every((text) => text.color?.red === 1 &&
            text.color?.green === 1 && text.color?.blue === 1 && text.visibleTo[0]?.id === player.id),
        "native viewer color override");
        hovered = false;
        surface.Update();
        check(records.length === 2 &&
            records.every((text) => Math.abs(text.color!.red - 0x19 / 255) < 0.0001),
        "native viewer color restoration");
        const bytes = commit("界".repeat(100));
        check(bytes.Items.find((item) => item.Text)!.Text!.Lines.every((line) =>
            line.Encoded.length > 0), "byte-wrapped lines missing");
        surface.Commit({ Revision: 2,
            Nodes: [] });
        commit("ordinary", false, null);
        check(Math.abs(records.at(-1)!.color!.red - 0x4D / 255) < 0.0001, "native default dark gray");
        surface.Commit({ Revision: 2,
            Nodes: [] });
        commit("§rreset", false, "#19A7D380");
        check(Math.abs(records.at(-1)!.color!.alpha - 0x80 / 255) < 0.0001, "native explicit alpha");
        const mixed = commit("aa\n界", false, null, Text.TextFont.Legacy);
        check(mixed.Items.find((entry) => entry.Text)!.Text!.Lines.map((line) => line.Font).join(",") ===
            "Legacy,Mojangles", "mixed Legacy and Mojangles line fonts");
        surface.Commit({ Revision: 2,
            Nodes: [] });
        const ten = commit("§caA界", false, "#19A7D380", Text.TextFont.Ten);
        const mapped = String.fromCodePoint(TenGlyph(0x41)!);
        check(records.at(-1)!.text === mapped.repeat(2) + "界", "Ten stand-ins and inline fallback");
        check(Math.abs(records.at(-1)!.color!.red - 0x4D / 255) < 0.0001 &&
            records.at(-1)!.color!.alpha === 1, "Ten uses default ink color");
        check(ten.TextDiagnostics.length === 1, "Ten explicit Color diagnostic");
        const clipped = commit("abc", true);
        check(clipped.Items.filter((item) => item.Text).every((item) =>
            item.Text!.Lines.every((line) => !Layout.TextLineVisible(item, line))), "clipping admission");
        check(removed === records.length, "clipped text remained registered");

        const raster = await Decode("data:image/png;base64," +
            "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4AWP09fX9" +
            "v2nzZgYAEaUEAHTfbzMAAAAASUVORK5CYII=");
        const imageView: SurfaceNode = { Id: 20,
            Type: Kind.View,
            Hidden: false,
            Props: { Dimension: dimension.id },
            Children: [ { Id: 21,
                Type: Kind.Image,
                Hidden: false,
                Children: [],
                Props: { [InternalProp.Raster]: raster,
                    Resolution: 2,
                    Colors: false } } ] };
        const imageStart = records.length;
        surface.Commit({ Revision: 2,
            Nodes: [ imageView ],
            Layout: Layout.Compute([ imageView ]) });
        const imageTiles = records.slice(imageStart);
        const octant = String.fromCodePoint(PatternGlyph("Octant", 1));
        check(imageTiles.length === 2 && imageTiles[0].text === octant &&
            imageTiles[1].text === "\u2065█\u2065" &&
            imageTiles[1].color?.red === 1 && imageTiles[1].color.green === 0 &&
            imageTiles.every((tile) => tile.visibleTo[0]?.id === player.id &&
                tile.depthTest && tile.dimension.id === dimension.id), "raster glyphs and private colors");
        surface.Commit({ Revision: 3,
            Nodes: [] });
        check(removed === records.length, "removed image remained registered");

        const glyph = LegacyGlyph(0x1_FB_00)!;
        const rgb = { red: 0.123,
            green: 0.456,
            blue: 0.789 };
        const rgba = { ...rgb,
            alpha: 0.25 };
        const dark = 0x4D / 255;
        const tints = [ undefined, "#4D4D4D", rgb, rgba ] as const;
        for (const tint of tints)
        {
            const spawn = ParticleSpawnOf(glyph, { SizeX: 0.1,
                SizeY: 0.2,
                Tint: tint });
            const color = spawn.Colors[ParticleVariable.Color];
            const expected = tint === rgba ? rgba
                : tint === rgb ? { ...rgb,
                    alpha: 1 } : { red: dark,
                    green: dark,
                    blue: dark,
                    alpha: 1 };
            check(color.red === expected.red && color.green === expected.green &&
                color.blue === expected.blue && color.alpha === expected.alpha, "glyph particle tint");
            const variables = new MolangVariableMap();
            for (const [ key, value ] of Object.entries(spawn.Floats))
            {
                variables.setFloat(key, value);
            }

            variables.setColorRGBA(ParticleVariable.Color, color);
            player.spawnParticle(spawn.Particle, player.location, variables);
        }

        return { Lines: layout.Items.find((item) => item.Text)!.Text!.Lines.length,
            NativeAllocations: records.length,
            Removed: removed,
            NativeSetText: changes.length,
            ArbitraryRGB: true,
            DefaultDarkGray: true,
            ExplicitAlpha: true,
            FontEncoding: true,
            ForwardYawAndDepth: true,
            GlyphTintNativeSpawns: tints.length,
            PrivateAudience: true,
            ByteWrapped: true,
            StaticResendTicks: 5,
            RasterTextPrimitives: imageTiles.length,
            Clipping: "Partially clipped lines omitted; no native scissor",
            ClientAppearance: false };
    }
    finally
    {
        surface.Dispose();
        releases.forEach((release) => release());
    }
}
