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

import * as Beam from "../Script/Beam.ts";
import { BeamEntity, ChickenPreview, EntityProperty, Item, PanelEntity, ToggleFill } from "../Script/Keys.ts";
import { DepthSuffix, OrientedSuffix, Rectangle } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { Build as BuildCanvas } from "../../BedformCanvas/Tool/Build.mts";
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
    await WriteEmissiveTexture(packs, texture, PanelColor);
}

/**
 * Writes the inert private actor that references the client's stock temperate chicken assets.
 *
 * @category Serialization
 * @since 1.0.44
 */
async function WriteChickenPreview(packs: Packs): Promise<void>
{
    const file = ChickenPreview.split(":")[1];
    const ready = `query.property('${EntityProperty.MobVisible}')`;
    const scale = `query.property('${EntityProperty.MobScale}')`;
    await Json(path.join(packs.Behavior, `entities/${file}.json`), { format_version: "1.26.50",
        "minecraft:entity": { description: { identifier: ChickenPreview,
            is_spawnable: false,
            is_summonable: true,
            properties: {
                [EntityProperty.MobScale]: { type: "float", range: [ 0.0001, 16.5 ], default: 0.0001,
                    client_sync: true },
                [EntityProperty.MobVisible]: { type: "bool", default: false, client_sync: true }
            } },
        components: {
            "minecraft:collision_box": { width: 0, height: 0 },
            "minecraft:physics": { has_collision: false, has_gravity: false },
            "minecraft:pushable_by_entity": { presets: [ { push_mode: "none" } ] },
            "minecraft:damage_sensor": { triggers: [ { cause: "all", deals_damage: "no" } ] },
            "minecraft:fire_immune": {},
            "minecraft:transient": {}
        } } });
    await Json(path.join(packs.Resource, `entity/${file}.entity.json`), { format_version: "1.10.0",
        "minecraft:client_entity": { description: { identifier: ChickenPreview,
            materials: { default: "chicken", legs: "chicken_legs" },
            textures: { default: "textures/entity/chicken/chicken" },
            geometry: { default: "geometry.chicken.v1.12" },
            scripts: { scale: `${ready} ? ${scale} : 0.0` },
            render_controllers: [ { "controller.render.chicken": ready } ] } } });
}

/**
 * Writes an uncompressed 32-bit TGA whose pixels come from a callback returning red, green, blue
 * and alpha bytes, with the first row at the top.
 *
 * @category Serialization
 * @since 1.0.22
 */
async function WriteTga(packs: Packs, texture: string, width: number, height: number,
    pixel: (x: number, y: number) => readonly [ number, number, number, number ]): Promise<void>
{
    const tga = Buffer.alloc(18 + width * height * 4);
    tga[2] = 2; // Uncompressed true-color image with a BGRA pixel array.
    tga.writeUInt16LE(width, 12);
    tga.writeUInt16LE(height, 14);
    tga[16] = 32;
    tga[17] = 8; // Eight alpha bits; rows run from the bottom up.
    for (let y = 0; y < height; y++)
    {
        for (let x = 0; x < width; x++)
        {
            const [ red, green, blue, alpha ] = pixel(x, y);
            tga.set([ blue, green, red, alpha ], 18 + ((height - 1 - y) * width + x) * 4);
        }
    }

    const file = path.join(packs.Resource, texture + ".tga");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, tga);
}

/**
 * Writes a 16 by 16 solid-color TGA for entity_emissive_alpha.
 *
 * @category Serialization
 * @since 1.0.21
 */
async function WriteEmissiveTexture(packs: Packs, texture: string, color: string): Promise<void>
{
    const rgb = Buffer.from(color.slice(1), "hex");
    // With entity_emissive_alpha, 255 receives lighting. Vanilla spider eyes use mask value 3.
    await WriteTga(packs, texture, 16, 16, (): readonly [ number, number, number, number ] =>
        [ rgb[0], rgb[1], rgb[2], 3 ]);
}

/**
 * UV layout for the beam: its tapered tip at the hand, its middle, and the fade of its far end.
 * The tip and fade strips run along U for the side faces and, from VerticalTip, along V for the top
 * and bottom faces.
 *
 * @category Constant
 * @since 1.0.32
 */
const BeamAtlas = Object.freeze({ Fade: 0,
    Middle: 96,
    Padding: 2,
    Strip: 28,
    Tip: 64,
    VerticalTip: 32 });

/**
 * Solid tiles after the beam's regions, sampled by the cursor's front, inner and outer faces.
 *
 * @category Constant
 * @since 1.0.34
 */
const CursorAtlas: Readonly<Record<Beam.Piece.Surface, number>> = Object.freeze({ front: 128,
    inner: 144,
    outer: 160 });

/**
 * Side of each cursor tile in texels.
 *
 * @category Constant
 * @since 1.0.34
 */
const CursorTile = 16;

/**
 * Horizontal distance to the duplicate set of tiles for the decorative cursor.
 *
 * @category Constant
 * @since 1.0.40
 */
const DecorationTileOffset = 3 * CursorTile;

/**
 * Separate stencil values let each cursor layer draw a single face per pixel and blend over the
 * other layer where they overlap.
 *
 * @category Constant
 * @since 1.0.40
 */
const CursorStencil = Object.freeze({ cursor: 0x5a,
    decoration: 0x5b });

const AtlasWidth = 256;
const LevelHeight = 64;
const AtlasHeight = LevelHeight * Beam.OpacityLevels;

/**
 * Writes the beam's color and opacity ramps to the regions sampled by the beam mesh, and the
 * cursor's translucent, shaded tiles of the same color. Along each strip, 0 is the beam's end and 1
 * is its middle: the tip falls from its peak to the middle's opacity, and the fade rises from fully
 * transparent to it. The atlas repeats once per opacity level, each copy below the last and scaled
 * toward fully transparent.
 *
 * @category Serialization
 * @since 1.0.32
 */
async function WriteBeamTexture(packs: Packs, texture: string, color: string): Promise<void>
{
    const rgb = Buffer.from(color.slice(1), "hex");
    const shades: Readonly<Record<Beam.Piece.Surface, number>> = { front: 1,
        inner: Beam.Cursor.InnerShade,
        outer: Beam.Cursor.OuterShade };
    const opaque = (x: number, y: number): readonly [ number, number, number, number ] =>
    {
        const decoration = x >= CursorAtlas.front + DecorationTileOffset;
        const cursorX = decoration ? x - DecorationTileOffset : x;
        const within = (key: Beam.Piece.Surface): boolean =>
            cursorX >= CursorAtlas[key] && cursorX < CursorAtlas[key] + CursorTile;
        const surface = y < CursorTile ? Beam.Passes.find(within) : undefined;
        if (surface)
        {
            const shade = shades[surface];
            const opacity = Beam.Cursor.Opacity * (decoration ? Beam.Decoration.OpacityRatio : 1);
            return [ Math.round(rgb[0] * shade), Math.round(rgb[1] * shade), Math.round(rgb[2] * shade),
                255 * opacity ];
        }

        const along = (start: number): number => Math.min(1, Math.max(0,
            ((y < BeamAtlas.VerticalTip ? x - start : y - BeamAtlas.VerticalTip) - BeamAtlas.Padding) /
                (BeamAtlas.Strip - 1)));
        if (x >= BeamAtlas.Fade && x < BeamAtlas.Fade + 32 && y < 64)
        {
            // Smoothstep, so the fade meets the middle without a visible edge.
            const t = along(BeamAtlas.Fade);
            return [ rgb[0], rgb[1], rgb[2], Math.round(255 * Beam.MiddleAlpha * t * t * (3 - 2 * t)) ];
        }

        if (x >= 128 || y >= 64 || x < BeamAtlas.Tip)
        {
            return [ rgb[0], rgb[1], rgb[2], 0 ];
        }

        const fraction = along(BeamAtlas.Tip);
        const fade = x >= BeamAtlas.Middle ? 1 : Math.min(1, Math.max(0, 2 * fraction - 1));
        return [ rgb[0], rgb[1], rgb[2],
            Math.round(255 * (Beam.MiddleAlpha + (1 - fade) * (Beam.TipAlpha - Beam.MiddleAlpha))) ];
    };

    // Each opacity level repeats the opaque atlas below the last, scaled toward transparent.
    await WriteTga(packs, texture, AtlasWidth, AtlasHeight,
        (x: number, y: number): readonly [ number, number, number, number ] =>
        {
            const level = Math.floor(y / LevelHeight);
            const [ red, green, blue, alpha ] = opaque(x, y % LevelHeight);
            return [ red, green, blue,
                Math.round(alpha * (Beam.OpacityLevels - 1 - level) / (Beam.OpacityLevels - 1)) ];
        });
}

/**
 * Writes the per-player pointer beam and cursor actor. The client poses it from its own camera on
 * every frame (see Script/Beam.ts). It renders only while its color property is a palette index,
 * which only the owner receives.
 *
 * @category Serialization
 * @since 1.0.21
 */
async function WriteBeam(packs: Packs): Promise<void>
{
    const slug = "pointer_beam";
    const geometry = `geometry.widget_demo.${slug}`;
    const animation = `animation.widget_demo.${slug}`;
    const controller = `controller.render.widget_demo.${slug}`;
    const beamPasses = [
        { id: controller,
            bone: "beam_shaft",
            level: "v.beam_level" },
        { id: `${controller}_tip`,
            bone: "beam_tip",
            level: "v.beam_tip_level" }
    ];
    const cursorPasses = Beam.CursorLayers.flatMap((layer: Beam.CursorLayer) => Beam.Passes
        .map((surface: Beam.Piece.Surface) => ({ layer,
            surface,
            id: `${controller}_${layer}_${surface}` })));
    const material = "widget_demo_beam";
    const cursorMaterials = { cursor: "widget_demo_cursor",
        decoration: "widget_demo_cursor_decoration" };
    const color = `query.property('${EntityProperty.BeamColor}')`;
    const angle = (limit: number): object => ({ type: "float",
        range: [ -limit - 0.5, limit + 0.5 ],
        default: 0.0001,
        client_sync: true });
    const flag = { type: "bool",
        default: false,
        client_sync: true };
    await Json(path.join(packs.Behavior, `entities/${slug}.json`), { format_version: "1.26.50",
        "minecraft:entity": { description: { identifier: BeamEntity,
            is_spawnable: false,
            is_summonable: true,
            properties: { [EntityProperty.BeamColor]: { type: "int",
                range: [ Beam.Hidden, Beam.Palette.length - 1 ],
                default: Beam.Hidden,
                client_sync: true },
            [EntityProperty.BeamLine]: flag,
            [EntityProperty.BeamRing]: flag,
            [EntityProperty.BeamPressed]: flag,
            [EntityProperty.BeamPlanePitch]: angle(90),
            [EntityProperty.BeamPlaneYaw]: angle(180),
            [EntityProperty.BeamPlaneOffset]: angle(2 * Beam.Reach) } },
        components: {
            "minecraft:collision_box": { width: 0,
                height: 0 },
            "minecraft:physics": { has_collision: false,
                has_gravity: false },
            "minecraft:pushable_by_entity": { presets: [ { push_mode: "none" } ] },
            "minecraft:damage_sensor": { triggers: [ { cause: "all",
                deals_damage: "no" } ] },
            "minecraft:fire_immune": {},
            "minecraft:body_rotation_blocked": {}
        } } });

    // The slime's outer layer blends on actors. This variant also neither culls nor writes depth, so
    // the faint middle does not hide particle widget art drawn after it. The cursor's variant keeps
    // the slime's back-face culling, so of its translucent faces only those facing the camera draw. It
    // draws only where the stencil is unmarked and marks what it draws, so across its passes (see
    // Beam.Passes) each pixel shows one face. It writes no depth either, so widget art behind the
    // cursor still shows through it.
    const stencil = { stencilFunc: "NotEqual",
        stencilFailOp: "Keep",
        stencilDepthFailOp: "Keep",
        stencilPassOp: "Replace" };
    await Json(path.join(packs.Resource, "materials/entity.material"), { materials: { version: "1.0.0",
        [`${material}:slime_outer`]: { "+defines": [ "USE_UV_ANIM" ],
            "+states": [ "DisableCulling", "DisableDepthWrite" ] },
        ...Object.fromEntries(Beam.CursorLayers.map((layer: Beam.CursorLayer) => [ `${cursorMaterials[layer]}:slime_outer`, {
            "+defines": [ "USE_UV_ANIM" ],
            "+states": [ "DisableDepthWrite", "EnableStencilTest", "StencilWrite" ],
            frontFace: stencil,
            backFace: stencil,
            stencilRefOverride: true,
            stencilRef: CursorStencil[layer],
            stencilReadMask: 255,
            stencilWriteMask: 255 } ])) } });

    const textures: Record<string, string> = {};
    for (const [ index, hex ] of Beam.Palette.entries())
    {
        const texture = `textures/entity/${slug}_${hex.slice(1).toLowerCase()}`;
        textures[`color${index}`] = texture;
        await WriteBeamTexture(packs, texture, hex);
    }

    await Json(path.join(packs.Resource, `entity/${slug}.entity.json`), { format_version: "1.10.0",
        "minecraft:client_entity": { description: { identifier: BeamEntity,
            materials: { ...cursorMaterials,
                default: material },
            textures,
            geometry: { default: geometry },
            animations: { pose: animation },
            scripts: { initialize: [ "v.cursor_progress = 0; v.cursor_visibility = 0;",
                "v.beam_alpha = 0; v.beam_depth = 0;",
                "v.aim_ready = 0; v.aim_pitch = 0; v.aim_yaw = 0;",
                "v.aim_velocity_pitch = 0; v.aim_velocity_yaw = 0;",
                "v.cursor_world_x = 0; v.cursor_world_y = 0; v.cursor_world_z = 0;",
                "v.cursor_pitch = 0; v.cursor_yaw = 0;" ],
            pre_animation: Beam.Molang.PreAnimation,
            animate: [ "pose" ] },
            // Listed in drawing order: the beam, then the cursor's passes in order.
            render_controllers: [ ...beamPasses.map(({ id }): object => ({ [id]: `${color} >= 0` })),
                ...cursorPasses.map(({ id }): object => ({ [id]: `${color} >= 0` })) ] } } });

    const half = 16 * Beam.Thickness / 2;
    const tip = 16 * Beam.TipShare;
    const fade = 16 * Beam.FadeShare;
    const gapStart = 16 * (1 - Beam.GapShare) / 2;
    const gapEnd = 16 - gapStart;
    const { Fade, Middle, Padding, Strip, Tip, VerticalTip } = BeamAtlas;
    const middle = { uv: [ Middle + Padding, Padding ],
        uv_size: [ Strip, Strip ] };
    const middleSides = { down: middle,
        east: middle,
        up: middle,
        west: middle };
    const cap = { uv: [ Tip + Padding, Padding ],
        uv_size: [ Strip / 4, Strip / 4 ] };
    // Sample a strip from the positive or negative Z end of a beam section.
    const rampSides = (startsAtMaxZ: boolean, start: number): object =>
    {
        const horizontal = { uv: [ start + Padding, Padding ],
            uv_size: [ Strip, Strip ] };
        const reverseHorizontal = { uv: [ start + Padding + Strip, Padding ],
            uv_size: [ -Strip, Strip ] };
        const vertical = { uv: [ start + Padding, VerticalTip + Padding ],
            uv_size: [ Strip, Strip ] };
        const reverseVertical = { uv: [ start + Padding, VerticalTip + Padding + Strip ],
            uv_size: [ Strip, -Strip ] };
        // East and up start at the cube's maximum Z. West and down start at minimum Z.
        return { down: startsAtMaxZ ? reverseVertical : vertical,
            east: startsAtMaxZ ? horizontal : reverseHorizontal,
            up: startsAtMaxZ ? vertical : reverseVertical,
            west: startsAtMaxZ ? reverseHorizontal : horizontal };
    };

    // Each piece is a unit cube that the animation moves and scales, drawn by one bone per surface,
    // each with that surface's faces. Each face samples its surface's tile.
    const pieces = Beam.CursorLayers.flatMap((layer: Beam.CursorLayer) => Beam.Pieces.flatMap((piece: Beam.Piece) =>
        Beam.SurfacesOf(piece).map((surface: Beam.Piece.Surface): object => ({
            name: Beam.BoneOf(piece, surface, layer),
            parent: layer,
            pivot: [ 0, 0, 0 ],
            cubes: [ { origin: [ -8, -8, 0 ],
                size: [ 16, 16, 16 ],
                uv: Object.fromEntries(Object.entries(piece.Faces)
                    .filter(([ , drawn ]: [ string, Beam.Piece.Surface ]): boolean => drawn === surface)
                    .map(([ face ]: [ string, Beam.Piece.Surface ]): [ string, object ] => [ face,
                        { uv: [ CursorAtlas[surface] + (layer === "decoration" ? DecorationTileOffset : 0) + 4, 4 ],
                            uv_size: [ CursorTile / 2, CursorTile / 2 ] } ])) } ] }))));
    const bonesOf = ({ layer, surface }: (typeof cursorPasses)[number]): Array<string> => Beam.Pieces
        .filter((piece: Beam.Piece): boolean => Beam.SurfacesOf(piece).includes(surface))
        .map((piece: Beam.Piece): string => Beam.BoneOf(piece, surface, layer));
    const hidden = (bones: ReadonlyArray<string>): Array<object> =>
        bones.map((bone: string): object => ({ [bone]: "0" }));
    await Json(path.join(packs.Resource, `models/entity/${slug}.geo.json`), { format_version: "1.19.30",
        "minecraft:geometry": [ { description: { identifier: geometry,
            texture_width: AtlasWidth,
            texture_height: AtlasHeight,
            // The camera may be anywhere within the anchor radius, and draws up to the pointer's range.
            visible_bounds_width: 2 * Beam.Reach,
            visible_bounds_height: 2 * Beam.Reach,
            visible_bounds_offset: [ 0, 0, 0 ] },
        bones: [ { name: "toward",
            pivot: [ 0, 0, 0 ] },
        { name: "eye",
            parent: "toward",
            pivot: [ 0, 0, 0 ] },
        // Scale the tip and shaft together. The authored beam is one block long along -Z.
        { name: "beam",
            parent: "eye",
            pivot: [ 0, 0, 0 ] },
        { name: "beam_tip",
            parent: "beam",
            pivot: [ 0, 0, 0 ],
            cubes: [ { origin: [ -half, -half, -tip ],
                size: [ 2 * half, 2 * half, tip ],
                uv: { ...rampSides(true, Tip),
                    south: cap } } ] },
        { name: "beam_shaft",
            parent: "beam",
            pivot: [ 0, 0, 0 ],
            cubes: [ { origin: [ -half, -half, -gapStart ],
                size: [ 2 * half, 2 * half, gapStart - tip ],
                uv: middleSides },
            { origin: [ -half, -half, -16 + fade ],
                size: [ 2 * half, 2 * half, 16 - fade - gapEnd ],
                uv: rampSides(true, Fade) },
            { origin: [ -half, -half, -16 ],
                size: [ 2 * half, 2 * half, fade ],
                uv: rampSides(false, Fade) } ] },
        { name: "cursor",
            parent: "eye",
            pivot: [ 0, 0, 0 ] },
        { name: "decoration",
            parent: "cursor",
            pivot: [ 0, 0, 0 ] },
        ...pieces ] } ] });
    await Json(path.join(packs.Resource, `animations/${slug}.animation.json`), { format_version: "1.8.0",
        animations: { [animation]: { loop: true,
            bones: Beam.Molang.Bones } } });
    const arrays = { textures: { "Array.colors": Beam.Palette.map((_: string, index: number): string =>
        `Texture.color${index}`) } };
    await Json(path.join(packs.Resource, `render_controllers/${slug}.json`), { format_version: "1.8.0",
        render_controllers: {
            ...Object.fromEntries(beamPasses.map(({ id, level }): [ string, object ] => [ id, {
                arrays,
                geometry: "Geometry.default",
                materials: [ { "*": "Material.default" } ],
                part_visibility: hidden([ ...beamPasses.filter((pass): boolean => pass.id !== id)
                    .map(({ bone }): string => bone), ...cursorPasses.flatMap(bonesOf) ]),
                uv_anim: { offset: [ 0, `${level} / ${Beam.OpacityLevels}` ],
                    scale: [ 1, 1 ] },
                textures: [ `Array.colors[math.max(0, ${color})]` ] } ])),
        // The cursor takes the beam's color, as Meta's cursor and beam share theirs in each state.
        ...Object.fromEntries(cursorPasses.map(({ id, layer }): [ string, object ] =>
            [ id, {
                arrays,
                geometry: "Geometry.default",
                materials: [ { "*": `Material.${layer}` } ],
                part_visibility: hidden([ ...beamPasses.map(({ bone }): string => bone), ...cursorPasses
                    .filter((pass): boolean => pass.id !== id).flatMap(bonesOf) ]),
                uv_anim: { offset: [ 0, `v.${layer}_level / ${Beam.OpacityLevels}` ],
                    scale: [ 1, 1 ] },
                textures: [ `Array.colors[math.max(0, ${color})]` ] } ])) } });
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
            version: "2.10.0" },
        { module_name: "@minecraft/server-ui",
            version: "2.3.0" } ] });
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
    await WriteChickenPreview(packs);
    await WriteBeam(packs);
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
        external: [ "@minecraft/server", "@minecraft/server-ui" ],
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
