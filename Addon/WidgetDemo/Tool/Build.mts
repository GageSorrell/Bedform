/**
 * Builds the widget demonstration packs and stages BedformCanvas's packs beside them.
 *
 * @module @sorrell/widget-demo/Tool/Build
 *
 * @file      Build.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Pack content retains authored Bedrock key ordering. */
/* eslint-disable sort-keys */

import { DepthSuffix, OrientedSuffix, Rectangle,
    Tint } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { EntityProperty, Item, PanelEntity, ToggleFill } from "../Script/Keys.ts";
import { TitleOf, TitlePrefix } from "../Script/Cursor.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { Build as BuildCanvas } from "../../BedformCanvas/Tool/Build.mts";
import { DefaultColors } from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import { DeniedColors } from "../Script/App.ts";
import { PNG } from "pngjs";
import { PanelColor } from "../Script/Scene.ts";
import { build } from "esbuild";
import path from "node:path";
import { unzipSync } from "fflate";

/**
 * Root of this demonstration add-on.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Root = fileURLToPath(new URL("../", import.meta.url));

/**
 * Bedform package sources, bundled directly instead of a built distribution.
 *
 * @category Constant
 * @since 1.0.0
 */
const Source = path.join(Root, "../../Package/Bedform/Source");

/**
 * Fixed pack identities of the demonstration packs.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Identity = Object.freeze({ Behavior: "3f6b8a52-1d4e-4c07-9a2b-6e5d1c0f7a91",
    BehaviorData: "a8d2c4e6-5b17-4f3a-8c90-2e1f4d6b7a35",
    BehaviorScript: "c51e9f07-3a6d-4b28-9e4c-7d0a2b8f6e13",
    Resource: "5e0d7b39-8c24-4a61-b3f5-91c6e2d4a807",
    ResourceModule: "d93a1f6c-2e85-47b0-a1d9-3c7e5f8b0264" } as const);

/**
 * Directories of the four packs the demonstration server loads.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Packs
{
    readonly CanvasBehavior: string;
    readonly CanvasResource: string;
    readonly Behavior: string;
    readonly Resource: string;
}

const Items = Object.freeze([
    { Id: Item.Wand,
        Name: "Widget Wand",
        Icon: "compass_item" },
    { Id: Item.Key,
        Name: "Widget Key",
        Icon: "clock_item" }
] as const);

/**
 * Writes JSON with a trailing newline, creating parent directories.
 *
 * @category Serialization
 * @since 1.0.0
 */
async function Json(file: string, value: unknown): Promise<void>
{
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Writes the synced, single-face background actor and its emissive texture.
 *
 * @category Serialization
 * @since 1.0.4
 */
async function WritePanelQuad(packs: Packs): Promise<void>
{
    const slug = "panel_quad";
    const geometry = `geometry.widget_demo.${slug}`;
    const animation = `animation.widget_demo.${slug}`;
    const controller = `controller.render.widget_demo.${slug}`;
    const texture = `textures/entity/${slug}`;
    const dimension = { type: "float",
        range: [ 0.0001, 32.5 ],
        default: 0.0001,
        client_sync: true };
    await Json(path.join(packs.Behavior, `entities/${slug}.json`), { format_version: "1.26.50",
        "minecraft:entity": { description: { identifier: PanelEntity,
            is_spawnable: false,
            is_summonable: true,
            properties: { [EntityProperty.Width]: dimension,
                [EntityProperty.Height]: dimension } },
        components: {
            "minecraft:collision_box": { width: 0,
                height: 0 },
            "minecraft:physics": { has_collision: false,
                has_gravity: false },
            "minecraft:pushable_by_entity": { presets: [ { push_mode: "none" } ] },
            "minecraft:damage_sensor": { triggers: [ { cause: "all",
                deals_damage: "no" } ] },
            "minecraft:fire_immune": {},
            "minecraft:body_rotation_blocked": {},
            "minecraft:persistent": {}
        } } });
    await Json(path.join(packs.Resource, `entity/${slug}.entity.json`), { format_version: "1.10.0",
        "minecraft:client_entity": { description: { identifier: PanelEntity,
            materials: { default: "entity_emissive_alpha" },
            textures: { default: texture },
            geometry: { default: geometry },
            animations: { dimensions: animation },
            scripts: { animate: [ "dimensions" ] },
            render_controllers: [ controller ] } } });
    await Json(path.join(packs.Resource, `models/entity/${slug}.geo.json`), { format_version: "1.19.30",
        "minecraft:geometry": [ { description: { identifier: geometry,
            texture_width: 16,
            texture_height: 16,
            visible_bounds_width: 16,
            visible_bounds_height: 16,
            visible_bounds_offset: [ 0, 0, 0 ] },
        bones: [ { name: "plate",
            pivot: [ 0, 0, 0 ],
            cubes: [ { origin: [ -8, -8, 0 ],
                size: [ 16, 16, 0 ],
                uv: { north: { uv: [ 0, 0 ],
                    uv_size: [ 16, 16 ] } } } ] } ] } ] });
    await Json(path.join(packs.Resource, `animations/${slug}.animation.json`), { format_version: "1.8.0",
        animations: { [animation]: { loop: true,
            bones: { plate: {
                scale: [ `query.property('${EntityProperty.Width}')`,
                    `query.property('${EntityProperty.Height}')`, 1 ]
            } } } } });
    await Json(path.join(packs.Resource, `render_controllers/${slug}.json`), { format_version: "1.8.0",
        render_controllers: { [controller]: { geometry: "Geometry.default",
            materials: [ { "*": "Material.default" } ],
            textures: [ "Texture.default" ] } } });
    const tga = Buffer.alloc(18 + 16 * 16 * 4);
    tga[2] = 2; // Uncompressed true-color image with a BGRA pixel array.
    tga[12] = 16;
    tga[14] = 16;
    tga[16] = 32;
    tga[17] = 8;
    const rgb = Buffer.from(PanelColor.slice(1), "hex");
    // With entity_emissive_alpha, 255 receives lighting. Vanilla spider eyes use mask value 3.
    tga.fill(Buffer.from([ rgb[2], rgb[1], rgb[0], 3 ]), 18);
    const file = path.join(packs.Resource, texture + ".tga");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, tga);
}

/**
 * Builds a center-anchored HUD line for each pointer color and routes private cursor titles to it.
 *
 * @category Serialization
 * @since 1.0.20
 */
async function WriteCursor(packs: Packs): Promise<void>
{
    const size = 24;
    const textureDirectory = "textures/ui/widget_demo";
    await mkdir(path.join(packs.Resource, textureDirectory), { recursive: true });
    const title = "#widget_demo_cursor_title";
    const titleBinding = { binding_type: "global",
        binding_condition: "always",
        binding_name: "#hud_title_text_string",
        binding_name_override: title };
    const colors = new Set([ ...Object.values(DefaultColors), ...Object.values(DeniedColors) ]);
    const controls = [];
    for (const color of colors)
    {
        const name = `cursor_${color.slice(1).toLowerCase()}`;
        const texture = `${textureDirectory}/${name}`;
        const image = new PNG({ width: size,
            height: size });
        const rgb = Buffer.from(color.slice(1), "hex");
        for (let y = 2; y < size - 2; y++)
        {
            for (let x = 2; x < size - 2; x++)
            {
                if (Math.abs(x - y) <= 1)
                {
                    const index = (y * size + x) * 4;
                    image.data[index] = rgb[0];
                    image.data[index + 1] = rgb[1];
                    image.data[index + 2] = rgb[2];
                    image.data[index + 3] = 255;
                }
            }
        }
        await writeFile(path.join(packs.Resource, `${texture}.png`), PNG.sync.write(image));

        controls.push({ [name]: { type: "image",
            anchor_from: "center",
            anchor_to: "center",
            offset: [ 13, 13 ],
            size: [ size, size ],
            texture,
            layer: 31,
            visible: false,
            bindings: [ titleBinding, { binding_type: "view",
                source_property_name: `(${title} = '${TitleOf(Tint(color))}')`,
                target_property_name: "#visible" } ] } });
    }

    await Json(path.join(packs.Resource, "ui/hud_screen.json"), { namespace: "hud",
        hud_content: { modifications: [ { array_name: "controls",
            operation: "insert_back",
            value: controls } ] },
        "hud_title_text/title_frame": { bindings: [ titleBinding, { binding_type: "view",
            source_property_name: `(${title} = (${title} - '${TitlePrefix}'))`,
            target_property_name: "#visible" } ] } });
}

/**
 * Builds fresh pack directories under dist and returns their paths.
 *
 * @category Serialization
 * @since 1.0.0
 */
export async function Build(): Promise<Packs>
{
    const dist = path.join(Root, "dist");
    const packs: Packs = { CanvasBehavior: path.join(dist, "canvas-behavior"),
        CanvasResource: path.join(dist, "canvas-resource"),
        Behavior: path.join(dist, "behavior"),
        Resource: path.join(dist, "resource") };
    for (const directory of Object.values(packs))
    {
        await rm(directory, { force: true,
            recursive: true });
    }

    const canvas = unzipSync(await readFile(await BuildCanvas(path.join(dist, "canvas"))));
    const references: Record<string, { uuid: string;
        version: Array<number> }> = {};
    for (const [ archive, target ] of [ [ "bedform-canvas-bp.mcpack", packs.CanvasBehavior ],
        [ "bedform-canvas-rp.mcpack", packs.CanvasResource ] ])
    {
        const files = unzipSync(canvas[archive]);
        for (const [ name, bytes ] of Object.entries(files))
        {
            await mkdir(path.dirname(path.join(target, name)), { recursive: true });
            await writeFile(path.join(target, name), bytes);
        }

        const manifest = JSON.parse(Buffer.from(files["manifest.json"]).toString());
        references[archive] = { uuid: manifest.header.uuid,
            version: manifest.header.version };
    }

    // Each pose replaces the previous one on the next tick. Reuse the Canvas rectangle texture
    // and both materials, with a shorter lifetime so old thumb positions do not overlap it.
    for (const suffix of [ OrientedSuffix, OrientedSuffix + DepthSuffix ])
    {
        const sourceName = Rectangle.Particle.split(":")[1] + suffix;
        const targetName = ToggleFill.split(":")[1] + suffix;
        const definition = JSON.parse(await readFile(path.join(packs.CanvasResource,
            `particles/${sourceName}.json`), "utf8"));
        definition.particle_effect.description.identifier = ToggleFill + suffix;
        definition.particle_effect.components["minecraft:particle_lifetime_expression"].max_lifetime = 0.05;
        await Json(path.join(packs.Resource, `particles/${targetName}.json`), definition);
    }

    const version = JSON.parse(await readFile(path.join(Root, "package.json"), "utf8")).version
        .split(".").map(Number);
    await Json(path.join(packs.Resource, "manifest.json"), { format_version: 2,
        header: { name: "Widget Demo Resources",
            description: "Panel geometry and item names for the spatial widget demonstration",
            uuid: Identity.Resource,
            version,
            min_engine_version: [ 1, 26, 60 ] },
        modules: [ { type: "resources",
            uuid: Identity.ResourceModule,
            version } ],
        dependencies: [ references["bedform-canvas-rp.mcpack"] ] });
    await Json(path.join(packs.Behavior, "manifest.json"), { format_version: 2,
        header: { name: "Widget Demo",
            description: "Spatial React widgets, pointer lines, access control and Canvas surfaces",
            uuid: Identity.Behavior,
            version,
            min_engine_version: [ 1, 26, 60 ] },
        modules: [ { type: "data",
            uuid: Identity.BehaviorData,
            version },
        { type: "script",
            language: "javascript",
            entry: "scripts/main.js",
            uuid: Identity.BehaviorScript,
            version } ],
        dependencies: [ { uuid: Identity.Resource,
            version },
        references["bedform-canvas-bp.mcpack"],
        { module_name: "@minecraft/server",
            version: "2.10.0" } ] });
    const lang: Array<string> = [];
    for (const item of Items)
    {
        await Json(path.join(packs.Behavior, `items/${item.Id.split(":")[1]}.json`), {
            format_version: "1.26.0",
            "minecraft:item": {
                description: { identifier: item.Id,
                    menu_category: { category: "equipment" } },
                components: {
                    "minecraft:display_name": { value: item.Name },
                    "minecraft:icon": item.Icon,
                    "minecraft:interact_button": true,
                    "minecraft:max_stack_size": 1
                }
            }
        });
        lang.push(`item.${item.Id}.name=${item.Name}`);
    }

    await mkdir(path.join(packs.Resource, "texts"), { recursive: true });
    await writeFile(path.join(packs.Resource, "texts/en_US.lang"), lang.join("\n") + "\n");
    await Json(path.join(packs.Resource, "texts/languages.json"), [ "en_US" ]);
    await WritePanelQuad(packs);
    await WriteCursor(packs);
    await Json(path.join(packs.Resource, "animations/item_use_probe.animation.json"), {
        format_version: "1.8.0",
        animations: {
            "animation.widget_demo.item_use_probe": {
                animation_length: 15,
                bones: {
                    head: {
                        position: [ "query.is_using_item ? 6.0 : 0.0",
                            "query.item_in_use_duration > 0.0 ? 6.0 : 0.0", 0 ]
                    }
                }
            }
        }
    });
    await build({ absWorkingDir: Root,
        alias: { "bedform/Canvas/Surface": path.join(Source, "Canvas/Surface.ts") },
        bundle: true,
        entryPoints: [ "Script/Main.ts" ],
        external: [ "@minecraft/server" ],
        format: "esm",
        legalComments: "none",
        logLevel: "warning",
        outfile: path.join(packs.Behavior, "scripts/main.js"),
        platform: "neutral",
        target: "es2022" });
    return packs;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
{
    console.log(await Build());
}
