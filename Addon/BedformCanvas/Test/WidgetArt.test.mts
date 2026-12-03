/**
 * Qualifies every widget sprite, source texel, slicing contract, actor definition and packed output.
 *
 * @module bedform-canvas/Test/WidgetArt.test
 *
 * @file      WidgetArt.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Pixel and pack fixtures preserve semantic field order and infer contextual callbacks. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import { EntityProperty, Inventory, InventoryAsset } from
    "../../../Package/Bedform/Source/Spatial/Internal/InventoryAssets.js";
import { FrameArtOf, FrameMinimum, FrameSprites } from "../../../Package/Bedform/Source/Canvas/Frame.js";
import { GenerateWidgets, RecipeTab, Sources, SubtleTab } from "../Tool/WidgetArt.mjs";
import { WidgetEntity, WidgetImages, WidgetStyle } from "../Public/Widget.Generated.js";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { Build } from "../Tool/Build.mjs";
import { PNG } from "pngjs";
import type { WidgetInput } from "../Tool/WidgetArt.mjs";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { tmpdir } from "node:os";
import { unzipSync } from "fflate";

const Root = fileURLToPath(new URL("../", import.meta.url));
const Resource = "resource_packs/bedform_canvas/";
const Input = JSON.parse(readFileSync(path.join(Root, "Assets/Widget/Input.json"), "utf8")) as WidgetInput;

test("all widget assets reproduce offline and check mode rejects stale or missing files", async () =>
{
    const expected = GenerateWidgets(true);
    const temporary = await mkdtemp(path.join(tmpdir(), "canvas-widget-"));
    try
    {
        await cp(path.join(Root, "Assets"), path.join(temporary, "Assets"), { recursive: true });
        await cp(path.join(Root, "package.json"), path.join(temporary, "package.json"));
        const actual = GenerateWidgets(false, temporary);
        assert.deepEqual(actual, expected);
        assert.deepEqual(GenerateWidgets(true, temporary), expected);
        const name = `${Resource}textures/bedform_canvas/widget/inner_fill.png`;
        const source = expected.get(name)!;
        await writeFile(path.join(temporary, name), "stale");
        assert.throws(() => GenerateWidgets(true, temporary), /Stale widget asset/u);
        await writeFile(path.join(temporary, name), source);
        await rm(path.join(temporary, name));
        assert.throws(() => GenerateWidgets(true, temporary), /ENOENT/u);
        assert.ok(![ ...expected.keys() ].some((name) => /glyph|rectangle|frame.*geo/u.test(name)));
    }
    finally
    {
        await rm(temporary, { recursive: true,
            force: true });
    }
});

test("every captured state preserves target-client pixels, alpha and original slicing metadata", () =>
{
    assert.equal(Input.Client, "1.26.6501.0");
    for (const [ name, source ] of Object.entries(Sources))
    {
        const descriptor = WidgetImages[name as keyof typeof WidgetImages];
        const image = descriptor.Image;
        const input = Input.Images[source];
        const png = PNG.sync.read(readFileSync(path.join(Root, Resource,
            `textures/bedform_canvas/widget/${image.Particle.split(":widget_")[1]}.png`)));
        assert.equal(png.width, input.Width);
        assert.equal(png.height, input.Height);
        assert.equal(png.data.toString("hex"), input.Rgba, name);
        assert.deepEqual(descriptor.Metadata, input.Metadata ?? null);
        assert.match(input.Sha256, /^[\da-f]{64}$/u);
    }

    assert.notEqual(WidgetImages.ButtonLightNormal.Image.Width, WidgetImages.RecipeTabNormal.Image.Width);
    assert.deepEqual(WidgetImages.RecipeTabNormal.Metadata, { nineslice_size: 4,
        base_size: [ 12, 11 ] });
    assert.deepEqual(WidgetImages.ScrollThumb.Metadata,
        { nineslice_size: [ 1, 2, 1, 2 ],
            base_size: [ 3, 5 ] });
    const pause = Input.References["pause_screen.json"] as Record<string, Record<string, unknown>>;
    const disconnect = Input.References["disconnect_screen.json"] as Record<string, Record<string, unknown>>;
    assert.deepEqual(pause["pause_button_template@common_buttons.light_text_button"].size, [ "100%", 28 ]);
    assert.deepEqual(disconnect["menu_button_template@common_buttons.light_text_button"].size, [ 128, 26 ]);
    assert.equal(WidgetStyle.ButtonReference.SameNativeAssets, true);
    const buttons = Input.References["ui_template_buttons.json"] as Record<string, Record<string, unknown>>;
    assert.equal(buttons["light_button_assets@common.button"]["$default_button_texture|default"],
        "textures/ui/button_borderless_light");
    assert.equal(buttons["light_button_assets@common.button"]["$hover_button_texture|default"],
        "textures/ui/button_borderless_lighthover");
    assert.equal(buttons["light_button_assets@common.button"]["$pressed_button_texture|default"],
        "textures/ui/button_borderless_lightpressed");
    assert.equal(buttons["light_button_assets@common.button"]["$locked_button_texture|default"],
        "textures/ui/disabledButtonNoBorder");
});

test("tab button styles and subtle icon masks derive from the crafting-screen references", () =>
{
    const outputs = GenerateWidgets(true);
    const common = Input.References["ui_common.json"] as Record<string, Record<string, unknown>>;
    const inventory = Input.References["inventory_screen.json"] as Record<string, Record<string, unknown>>;
    assert.deepEqual(common["help_button@common.button"].size, [ 15, 15 ]);
    assert.equal(common["help_button@common.button"]["$default_texture|default"],
        `textures/ui/${Sources.DocumentationLightNormal}`);
    assert.deepEqual(common["close_button"]["$close_button_panel_size|default"], [ 15, 15 ]);
    assert.ok(JSON.stringify(common["light_close_button@close_button"]).includes(Sources.CloseLightHover));
    assert.deepEqual(common["tab_icon_image"].size, [ RecipeTab.Icon, RecipeTab.Icon ]);
    const navigation = JSON.stringify(inventory["tab_navigation_panel_layout"]);
    assert.match(navigation, /"construction_tab_panel":\{"type":"panel","size":\[25,"100%"\]/u);
    assert.match(navigation, /"size":\["100%","100% \+ 4px"\]/u);
    assert.ok(JSON.stringify(inventory).includes(`"$unchecked_default_image":"textures/ui/${
        Sources.RecipeTabNormal}LeftMost"`));
    assert.deepEqual(WidgetStyle.TabButton.Recipe, { ...RecipeTab,
        Reference: "crafting.top_tab@common_tabs.tab_top",
        Border: 4 });
    assert.equal(RecipeTab.Height, 23 + RecipeTab.Overlap);
    assert.deepEqual({ Width: WidgetStyle.TabButton.Subtle.Width,
        Height: WidgetStyle.TabButton.Subtle.Height }, SubtleTab);

    const hex = (tint: string): string =>
        (tint.length === 7 ? tint + "FF" : tint).slice(1).toLowerCase();
    for (const family of [ "Documentation", "Close" ] as const)
    {
        const key = WidgetImages[`Subtle${family}Icon`].Image.Particle.replace(":widget_", "/widget/");
        const mask = PNG.sync.read(Buffer.from(outputs.get(`${Resource}textures/${key}.png`)!));
        assert.deepEqual([ mask.width, mask.height ], [ SubtleTab.Width, SubtleTab.Height ]);
        for (const theme of [ "Light", "Dark" ] as const)
        {
            for (const state of [ "Normal", "Hover", "Pressed" ] as const)
            {
                // Recomposing the background, mask and ink reproduces every captured texel.
                const colors = WidgetStyle.TabButton.Subtle[family][theme][state];
                const source = Input.Images[Sources[`${family}${theme}${state}`]];
                const texels = Array.from({ length: mask.width * mask.height }, (_, index) =>
                    (mask.data[index * 4 + 3] === 255 ? hex(colors.Ink) : hex(colors.Background)));
                assert.equal(texels.join(""), source.Rgba, `${family}${theme}${state}`);
            }
        }
    }

    // Documentation and close share their placement but not their glyphs or hover colors.
    assert.notDeepEqual(WidgetImages.SubtleDocumentationIcon.Image, WidgetImages.SubtleCloseIcon.Image);
    assert.notEqual(WidgetStyle.TabButton.Subtle.Documentation.Light.Hover.Background,
        WidgetStyle.TabButton.Subtle.Close.Light.Hover.Background);
});

test("framed panels follow the target client references and tile without gaps", () =>
{
    const common = Input.References["ui_common.json"] as Record<string, Record<string, unknown>>;
    const furnace = Input.References["furnace_screen.json"] as Record<string, unknown>;
    const inventory = Input.References["inventory_screen.json"] as Record<string, unknown>;
    const progress = Input.References["progress_screen.json"] as Record<string, unknown>;
    assert.match(JSON.stringify(furnace["right_panel@common.root_panel"]), /@common\.common_panel/u);
    assert.match(JSON.stringify(inventory["recipe_book@common.root_panel"]), /@common\.common_panel/u);
    assert.equal(common.common_panel["$dialog_background|default"], "common.dialog_background_opaque");
    assert.equal(common["dialog_background_opaque@dialog_background_common"].texture,
        "textures/ui/dialog_background_opaque");
    for (const panel of [ progress.world_modal_progress_panel, progress.server_fetch_panel ])
    {
        assert.match(JSON.stringify(panel), /"\$dialog_background":"dialog_background_hollow_3"/u);
    }

    assert.equal(common["dialog_background_hollow_3@dialog_background_hollow_common"].texture,
        "textures/ui/dialog_background_hollow_3");
    const hollow = common["dialog_background_hollow_common@dialog_background_common"];
    assert.equal(hollow["$fill_alpha|default"], 0.8);
    assert.equal(hollow["$dialog_background_texture|default"], "textures/ui/control");
    assert.equal(Input.Images.control.Rgba, "090909ff".repeat(4));
    assert.equal(FrameArtOf("crafting"), FrameArtOf("furnace"));

    for (const [ variant, name ] of [ [ "crafting", "FrameOpaque" ], [ "furnace", "FrameOpaque" ],
        [ "loading", "FrameLoading" ] ] as const)
    {
        const art = FrameArtOf(variant);
        const { Image, Metadata } = WidgetImages[name];
        assert.deepEqual([ art.Particle, art.Width, art.Height ],
            [ Image.Particle, Image.Width, Image.Height ]);
        const slice = Metadata.nineslice_size;
        const borders = typeof slice === "number" ? [ slice, slice, slice, slice ] : slice;
        assert.deepEqual([ art.Border.Left, art.Border.Top, art.Border.Right, art.Border.Bottom ], borders);
        const [ left, top, right, bottom ] = borders!;
        const min = FrameMinimum(variant);
        assert.deepEqual(min, { Width: left! + right!,
            Height: top! + bottom! });
        const source = Input.Images[Sources[name]];
        for (const [ Width, Height ] of [ [ min.Width, min.Height ], [ 63, 79 ], [ 214, 114 ] ])
        {
            const sprites = FrameSprites(variant, { X: -3,
                Y: 7,
                Width,
                Height }, { Layer: 4 });
            assert.equal(sprites.length, Width === min.Width ? 4 : 9);
            assert.ok(sprites.every((sprite) => sprite.Layer === 4));
            const sourceIndex = (p: number, size: number, original: number, start: number,
                end: number): number =>
                p < start ? p : p >= size - end ? p - size + original :
                    start + Math.floor((p - start) * (original - start - end) / (size - start - end));
            const output = Array.from({ length: Width * Height }, () => "");
            for (const sprite of sprites)
            {
                const box = sprite.Bounds;
                for (let y = 0; y < box.Height; y++)
                {
                    for (let x = 0; x < box.Width; x++)
                    {
                        const index = (box.Y - 7 + y) * Width + box.X + 3 + x;
                        assert.equal(output[index], "", "frame slices overlap");
                        if (sprite.Particle !== Image.Particle)
                        {
                            assert.equal(variant, "loading");
                            assert.equal(sprite.Tint, "#090909CC");
                            output[index] = "090909cc";
                            continue;
                        }

                        const uv = sprite.UV!;
                        const u = uv.X + Math.floor(x * uv.Width / box.Width);
                        const v = uv.Y + Math.floor(y * uv.Height / box.Height);
                        const texel = (v * source.Width + u) * 8;
                        output[index] = source.Rgba.slice(texel, texel + 8);
                    }
                }
            }

            for (let index = 0; index < output.length; index++)
            {
                const u = sourceIndex(index % Width, Width, source.Width, left!, right!);
                const v = sourceIndex(Math.floor(index / Width), Height, source.Height, top!, bottom!);
                const texel = (v * source.Width + u) * 8;
                const isWell = variant === "loading" && u >= left! && u < source.Width - right! &&
                    v >= top! && v < source.Height - bottom!;
                const expected = isWell ? "090909cc" : source.Rgba.slice(texel, texel + 8);
                assert.equal(output[index], expected);
            }
        }
    }
});

test("all sprite particles use shared UV, orientation and tint serialization without glyph allocation", () =>
{
    const outputs = GenerateWidgets(true);
    assert.ok(Object.keys(WidgetImages).length > 80);
    for (const asset of Object.values(WidgetImages))
    {
        const image = asset.Image;
        for (const suffix of [ "", "_oriented" ])
        {
            const effect = JSON.parse(Buffer.from(outputs.get(`${Resource}particles/` +
                image.Particle.split(":")[1] + suffix + ".json")!).toString()).particle_effect;
            assert.equal(effect.description.identifier, image.Particle + suffix);
            assert.equal(effect.description.basic_render_parameters.material, "particles_blend");
            const uv = effect.components["minecraft:particle_appearance_billboard"].uv;
            assert.equal(uv.texture_width, image.Width);
            assert.equal(uv.texture_height, image.Height);
            assert.deepEqual(effect.components["minecraft:particle_appearance_tinting"].color,
                [ "variable.color.r", "variable.color.g", "variable.color.b", "variable.color.a" ]);
        }
    }

    const inner = PNG.sync.read(Buffer.from(outputs.get(
        `${Resource}textures/bedform_canvas/widget/inner_fill.png`)!));
    assert.equal(inner.data.toString("hex"), "00000080");
    for (const name of [ "CalloutNote", "CalloutTip", "CalloutImportant", "CalloutWarning", "CalloutCaution",
        "ScrollArrowUp", "ScrollArrowRight", "ScrollArrowDown", "ScrollArrowLeft" ] as const)
    {
        const key = WidgetImages[name].Image.Particle.replace(":widget_", "/widget/");
        const png = PNG.sync.read(Buffer.from(outputs.get(`${Resource}textures/${key}.png`)!));
        let ink = 0;
        for (let offset = 0; offset < png.data.length; offset += 4)
        {
            const pixel = png.data.subarray(offset, offset + 4).toString("hex");
            assert.ok(pixel === "ffffffff" || pixel === "00000000");
            if (pixel === "ffffffff")
            {
                ink++;
            }
        }

        assert.ok(ink > 0 && ink < png.width * png.height);
        if (name.startsWith("Scroll"))
        {
            assert.equal(png.width, png.height);
        }
    }
});

test("proxies have no body, collisions, gravity, AI, pickup or loot; holder retains attachment bones", () =>
{
    const outputs = GenerateWidgets(true);
    for (const [ kind, id ] of Object.entries(WidgetEntity))
    {
        const slug = id.split(":")[1];
        const entity = JSON.parse(Buffer.from(outputs.get(
            `behavior_packs/bedform_canvas/entities/${slug}.json`)!).toString())["minecraft:entity"];
        assert.equal(entity.description.identifier, id);
        assert.equal(entity.description.is_spawnable, false);
        const c = entity.components;
        assert.deepEqual(c["minecraft:physics"], { has_collision: false,
            has_gravity: false });
        assert.deepEqual(c["minecraft:collision_box"], { width: 0.1,
            height: 0.1 });
        assert.deepEqual(c["minecraft:pushable_by_entity"], { presets: [ { push_mode: "none" } ] });
        assert.equal(c["minecraft:damage_sensor"].triggers[0].deals_damage, "no");
        assert.ok(!Object.keys(c).some((name) =>
            /behavior\.|pickup|attack|explode|interact|rideable/u.test(name)));
        const geo = JSON.parse(Buffer.from(outputs.get(
            `${Resource}models/entity/${slug}.geo.json`)!).toString())["minecraft:geometry"][0];
        assert.ok(geo.bones.every((bone: Record<string, unknown>) => !bone.cubes));
        if (kind === "ItemHolder")
        {
            assert.equal(id, InventoryAsset.Holder);
            assert.deepEqual(c["minecraft:transient"], {});
            assert.equal(entity.description.properties[EntityProperty.Visible].default, false);
            const client = JSON.parse(Buffer.from(outputs.get(
                `${Resource}entity/${slug}.entity.json`)!).toString())["minecraft:client_entity"].description;
            assert.match(client.scripts.scale, new RegExp(EntityProperty.Visible));
            assert.match(client.scripts.scale, /: 0\.0$/u);
            assert.deepEqual(geo.bones, Input.HolderBones);
            assert.ok(geo.bones.some((bone: Record<string, unknown>) => bone.name === "rightitem"));
            assert.ok(c["minecraft:equipment"].slot_drop_chance.every(
                (slot: Record<string, unknown>) => slot.drop_chance === 0));
        }
    }

    assert.equal(WidgetImages.SlotNormal.Image.Particle, InventoryAsset.Slot);
    assert.equal(WidgetImages.SlotNormal.Image.Height, Inventory.SlotPixels);
    assert.equal(WidgetImages.SlotNormal.Image.Width, Inventory.SlotPixels);
    assert.deepEqual(JSON.parse(Buffer.from(outputs.get(
        "behavior_packs/bedform_canvas/loot_tables/bedform_canvas/empty.json")!).toString()), { pools: [] });
});

test("every generated asset and notice ships byte-for-byte; catalogue imports start nothing", async () =>
{
    const temporary = await mkdtemp(path.join(tmpdir(), "canvas-widget-pack-"));
    try
    {
        const outer = unzipSync(await readFile(await Build(temporary)));
        const bp = unzipSync(outer["bedform-canvas-bp.mcpack"]);
        const rp = unzipSync(outer["bedform-canvas-rp.mcpack"]);
        for (const [ name, bytes ] of GenerateWidgets(true))
        {
            if (name.startsWith(Resource))
            {
                assert.deepEqual(Buffer.from(rp[name.slice(Resource.length)]), Buffer.from(bytes), name);
            }

            if (name.startsWith("behavior_packs/bedform_canvas/"))
            {
                assert.deepEqual(Buffer.from(bp[name.slice("behavior_packs/bedform_canvas/".length)]),
                    Buffer.from(bytes), name);
            }
        }

        const notice = Buffer.from(rp["textures/bedform_canvas/widget/NOTICE-Mojang.txt"]).toString();
        assert.match(notice, /outside MIT/u);
        const result = await build({ entryPoints: [ path.join(Root, "Public/Widget.Generated.ts") ],
            bundle: true,
            platform: "neutral",
            format: "iife",
            globalName: "Widgets",
            write: false });
        const realm: Record<string, unknown> = {};
        runInNewContext(result.outputFiles[0].text, realm);
        assert.deepEqual(Object.keys(realm), [ "Widgets" ]);
        assert.ok(Object.isFrozen((realm.Widgets as Record<string, unknown>).WidgetEntity));
    }
    finally
    {
        await rm(temporary, { recursive: true,
            force: true });
    }
});
