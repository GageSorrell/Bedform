/**
 * Generates inert Canvas visual actors, preloaded skins and render-frame Toggle motion.
 *
 * @module bedform-canvas/Tool/WidgetVisual
 *
 * @file      WidgetVisual.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Pack documents retain semantic field order. */
/* eslint-disable sort-keys */

import { EntityProperty, FocusProperty, WidgetVisualEntity } from "../Public/WidgetVisual.ts";
import { PNG } from "pngjs";

/**
 * Reads a synchronized property from the client entity.
 *
 * @category Getter
 * @since 1.0.3
 */
function Property(key: string): string
{
    return `q.property('${key}')`;
}

const Styles = [ "normal", "hover", "pressed", "disabled" ] as const;
const ButtonFacePixels = 16;
const Skin = (hover: string): string => `${Property(EntityProperty.Disabled)} ? 3 : ` +
    `(${Property(EntityProperty.Pressed)} ? 2 : (${hover} ? 1 : 0))`;
// Reconstruct the eye relative to the actor, then intersect its sightline with the un-offset
// north-facing hit plane. Bedrock yaw zero points south and positive pitch points down.
const Focus = [
    "v.eye_distance = query.distance_from_camera;",
    "v.eye_pitch = query.rotation_to_camera(0);",
    "v.eye_yaw = query.rotation_to_camera(1);",
    "v.eye_horizontal = v.eye_distance * math.cos(v.eye_pitch);",
    "v.eye_x = -v.eye_horizontal * math.sin(v.eye_yaw);",
    "v.eye_y = -v.eye_distance * math.sin(v.eye_pitch);",
    "v.eye_z = v.eye_horizontal * math.cos(v.eye_yaw);",
    "v.aim_pitch = query.camera_rotation(0);",
    "v.aim_yaw = query.camera_rotation(1);",
    "v.aim_horizontal = math.cos(v.aim_pitch);",
    "v.aim_z = v.aim_horizontal * math.cos(v.aim_yaw);",
    `v.hit_t = (${Property(FocusProperty.Depth)} - v.eye_z) / math.max(v.aim_z, 0.000001);`,
    "v.hit_x = v.eye_x - v.hit_t * v.aim_horizontal * math.sin(v.aim_yaw);",
    "v.hit_y = v.eye_y - v.hit_t * math.sin(v.aim_pitch);",
    `v.half_w = ${Property(EntityProperty.Width)} / 2;`,
    `v.half_h = ${Property(EntityProperty.Height)} / 2;`,
    `v.camera_focus = v.aim_z > 0.000001 && v.hit_t >= 0 && v.hit_t <= ${Property(FocusProperty.Reach)} && ` +
        "v.hit_x <= v.half_w && v.hit_x > -v.half_w && v.hit_y <= v.half_h && v.hit_y > -v.half_h;"
] as const;
const TrackSteps = 6;
// At the demo actor's zero yaw, positive model Z brings the thumb toward the viewer.
const ThumbDepth = 0.5;
const Motion = [
    `v.ready = ${Property(EntityProperty.Ready)};`,
    `v.next = ${Property(EntityProperty.Checked)};`,
    "v.changed = v.next != v.to;",
    "v.from = !v.initialized ? v.next : (v.changed ? v.thumb : v.from);",
    "v.track_from = !v.initialized ? v.next : (v.changed ? v.track : v.track_from);",
    "v.elapsed = !v.initialized ? 0.35 : (v.changed ? 0 : math.min(0.35, v.elapsed + q.delta_time));",
    "v.to = v.next;",
    "v.progress = math.clamp(v.elapsed / 0.15, 0, 1);",
    "v.rebound1 = math.max(0, 1 - math.abs(v.elapsed - 0.20) / 0.05) * 0.12;",
    "v.rebound2 = math.max(0, 1 - math.abs(v.elapsed - 0.30) / 0.05) * 0.04;",
    "v.thumb = math.clamp(math.lerp(v.from, v.to, v.progress * v.progress) + " +
        "(v.from - v.to) * (v.rebound1 + v.rebound2), 0, 1);",
    "v.track = math.lerp(v.track_from, v.to, v.progress);",
    "v.initialized = v.ready;"
] as const;

/**
 * Writes a rectangular pixel-art region in top-down RGBA order.
 *
 * @category Encoding
 * @since 1.0.3
 */
function Fill(image: PNG, x: number, y: number, width: number, height: number, color: string): void
{
    const rgba = Buffer.from(color + "ff", "hex");
    for (let row = y; row < y + height; row++)
    {
        const offset = (row * image.width + x) * 4;
        image.data.fill(rgba, offset, offset + width * 4);
    }
}

/**
 * Blends two authored RGB colors at a preloaded track step.
 *
 * @category Mapping
 * @since 1.0.3
 */
function Mix(from: string, to: string, amount: number): string
{
    const start = Buffer.from(from, "hex");
    const end = Buffer.from(to, "hex");
    return Buffer.from(start.map((value: number, index: number) =>
        Math.round(value + (end[index] - value) * amount))).toString("hex");
}

/**
 * Builds the stationary Toggle track with a transitioning fill, rim and state marks.
 *
 * @category Constructor
 * @since 1.0.3
 */
function Track(step: number): PNG
{
    const amount = step / TrackSteps;
    const image = new PNG({ width: 32,
        height: 32 });
    const face = Mix("808184", "39732d", amount);
    const rim = Mix("a0a1a4", "65964e", amount);
    Fill(image, 0, 0, 30, 14, "242424");
    Fill(image, 1, 1, 28, 12, rim);
    Fill(image, 2, 2, 26, 10, face);
    Fill(image, 7, 4, 1, 6, Mix(face, "e6f2de", amount));
    const off = Mix("393a3c", face, amount);
    Fill(image, 21, 4, 3, 1, off);
    Fill(image, 21, 9, 3, 1, off);
    Fill(image, 20, 5, 1, 4, off);
    Fill(image, 24, 5, 1, 4, off);
    return image;
}

/**
 * Builds the four preloaded raised-thumb skins in their common texture region.
 *
 * @category Constructor
 * @since 1.0.3
 */
function Thumb(style: typeof Styles[number]): PNG
{
    const image = new PNG({ width: 32,
        height: 32 });
    const fill = { normal: "c6c8ca",
        hover: "e6e8eb",
        pressed: "adafb0",
        disabled: "8e9093" };
    Fill(image, 0, 16, 15, 16, "242424");
    Fill(image, 1, 17, 13, 12, style === "disabled" ? "a4a5a7" : "f0f1f2");
    Fill(image, 2, 18, 11, 10, fill[style]);
    Fill(image, 1, 29, 13, 2, "696d71");
    return image;
}

/**
 * Packs the captured Button skins in style order using nearest-neighbor sampling.
 *
 * @category Transforming
 * @since 1.0.8
 */
function ButtonAtlas(skins: ReadonlyArray<PNG>): PNG
{
    const image = new PNG({ width: ButtonFacePixels * skins.length,
        height: ButtonFacePixels });
    for (const [ index, input ] of skins.entries())
    {
        for (let y = 0; y < ButtonFacePixels; y++)
        {
            for (let x = 0; x < ButtonFacePixels; x++)
            {
                const source = (Math.floor(y * input.height / ButtonFacePixels) * input.width +
                    Math.floor(x * input.width / ButtonFacePixels)) * 4;
                const target = (y * image.width + index * ButtonFacePixels + x) * 4;
                input.data.copy(image.data, target, source, source + 4);
            }
        }
    }

    return image;
}

/**
 * Encodes a top-origin BGRA texture using the vanilla emissive-alpha mask for opaque art.
 *
 * @category Encoding
 * @since 1.0.3
 */
function Emissive(image: PNG): Buffer
{
    const result = Buffer.alloc(18 + image.data.length);
    result[2] = 2;
    result.writeUInt16LE(image.width, 12);
    result.writeUInt16LE(image.height, 14);
    result[16] = 32;
    result[17] = 0x28;
    for (let i = 0; i < image.data.length; i += 4)
    {
        result[i + 18] = image.data[i + 2];
        result[i + 19] = image.data[i + 1];
        result[i + 20] = image.data[i];
        result[i + 21] = image.data[i + 3] === 0 ? 0 : 3;
    }

    return result;
}

/**
 * Builds a single north-facing quad in model pixels.
 *
 * @category Constructor
 * @since 1.0.3
 */
function Quad(origin: ReadonlyArray<number>, size: ReadonlyArray<number>,
    uv: ReadonlyArray<number>, uvSize: ReadonlyArray<number>): object
{
    return { origin,
        size,
        uv: { north: { uv,
            uv_size: uvSize } } };
}

/**
 * Builds one render pass with texture selection and optional bone isolation.
 *
 * @category Constructor
 * @since 1.0.3
 */
function Pass(textures: ReadonlyArray<string>, index: string, hide?: string): object
{
    return { arrays: { textures: { "Array.skins": textures.map((name: string) => `Texture.${name}`) } },
        geometry: "Geometry.default",
        materials: [ { "*": "Material.default" } ],
        textures: [ `Array.skins[${index}]` ],
        ...hide ? { part_visibility: [ { [hide]: false } ] } : {} };
}

/**
 * Adds deterministic Button and Toggle pack assets using the captured light-button artwork.
 *
 * @category Serialization
 * @since 1.0.3
 */
export function VisualAssets(outputs: Map<string, Uint8Array>, art: ReadonlyMap<string, PNG>): void
{
    const resource = "resource_packs/bedform_canvas";
    const behavior = "behavior_packs/bedform_canvas";
    const write = (name: string, json: unknown): void =>
    {
        outputs.set(name, Buffer.from(JSON.stringify(json, null, 2) + "\n"));
    };

    const flag = { type: "bool",
        default: false,
        client_sync: true };
    const dimension = { type: "float",
        range: [ 0.0001, 32.5 ],
        default: 0.0001,
        client_sync: true };
    for (const [ kind, identifier ] of Object.entries(WidgetVisualEntity))
    {
        const slug = identifier.split(":")[1];
        const geometry = `geometry.bedform_canvas.${slug}`;
        const animation = `animation.bedform_canvas.${slug}`;
        const controller = `controller.render.bedform_canvas.${slug}`;
        const toggle = kind === "Toggle";
        const pivot = [ 0, 0, 0 ];
        const textures: Record<string, string> = {};
        const skins = [ "ButtonLightNormal", "ButtonLightHover", "ButtonLightPressed", "ButtonDisabled" ];
        const addTexture = (name: string, image: PNG): void =>
        {
            const texture = `textures/bedform_canvas/widget/${slug}_${name}`;
            textures[name] = texture;
            outputs.set(`${resource}/${texture}.tga`, Emissive(image));
        };

        const tracks = Array.from({ length: TrackSteps + 1 }, (_: unknown, index: number) => `track${index}`);
        if (toggle)
        {
            Styles.forEach((style: typeof Styles[number]) => addTexture(style, Thumb(style)));
            tracks.forEach((name: string, index: number) => addTexture(name, Track(index)));
        }
        else
        {
            addTexture("default", ButtonAtlas(skins.map((skin: string) => art.get(skin)!)));
        }

        write(`${behavior}/entities/${slug}.json`, { format_version: "1.26.50",
            "minecraft:entity": {
                description: { identifier,
                    is_spawnable: false,
                    is_summonable: true,
                    properties: { [EntityProperty.Width]: dimension,
                        [EntityProperty.Height]: dimension,
                        [EntityProperty.Ready]: flag,
                        [EntityProperty.Disabled]: flag,
                        [EntityProperty.Hovered]: flag,
                        [EntityProperty.Pressed]: flag,
                        ...toggle ? { [EntityProperty.Checked]: flag } : {
                            [FocusProperty.Depth]: dimension,
                            [FocusProperty.Reach]: dimension,
                            [FocusProperty.Local]: flag
                        } } },
                components: { "minecraft:collision_box": { width: 0,
                    height: 0 },
                "minecraft:physics": { has_gravity: false,
                    has_collision: false },
                "minecraft:pushable_by_entity": { presets: [ { push_mode: "none" } ] },
                "minecraft:damage_sensor": { triggers: [ { cause: "all",
                    deals_damage: "no" } ] },
                "minecraft:loot": { table: "loot_tables/bedform_canvas/empty.json" },
                "minecraft:fire_immune": {},
                "minecraft:body_rotation_blocked": {},
                "minecraft:persistent": {} }
            } });
        const enabled = Property(EntityProperty.Ready);
        write(`${resource}/entity/${slug}.entity.json`, { format_version: "1.10.0",
            "minecraft:client_entity": { description: { identifier,
                materials: { default: "entity_emissive_alpha" },
                textures,
                geometry: { default: geometry },
                animations: { visual: animation },
                scripts: { animate: [ "visual" ],
                    ...toggle ? { initialize: [ "v.initialized = 0; v.to = 0; v.from = 0; v.track_from = 0;",
                        "v.thumb = 0; v.track = 0; v.elapsed = 0;" ],
                    pre_animation: Motion } : {
                        pre_animation: [ `${Property(FocusProperty.Local)} ? { ${Focus.join(" ")} };`,
                            `v.button_style = ${Skin(`(${Property(FocusProperty.Local)} ? v.camera_focus : ` +
                                `${Property(EntityProperty.Hovered)})`)};` ]
                    } },
                render_controllers: [ { [controller]: enabled },
                    ...toggle ? [ { [controller + "_thumb"]: enabled } ] : [] ] } } });
        write(`${resource}/models/entity/${slug}.geo.json`, { format_version: "1.19.30",
            "minecraft:geometry": [ { description: { identifier: geometry,
                texture_width: toggle ? 32 : ButtonFacePixels * Styles.length,
                texture_height: toggle ? 32 : ButtonFacePixels,
                visible_bounds_width: 8,
                visible_bounds_height: 8,
                visible_bounds_offset: [ 0, 0, 0 ] },
            bones: [ { name: "size",
                pivot },
            ...toggle ? [ { name: "track",
                parent: "size",
                pivot,
                cubes: [ Quad([ -15, -8, 0 ], [ 30, 14, 0 ], [ 0, 0 ], [ 30, 14 ]) ] },
            { name: "thumb",
                parent: "size",
                pivot,
                cubes: [ Quad([ -7.5, -8, ThumbDepth ], [ 15, 16, 0 ], [ 0, 16 ], [ 15, 16 ]) ] } ]
                : Styles.map((style: typeof Styles[number], index: number) => ({ name: style,
                    parent: "size",
                    pivot,
                    cubes: [ Quad([ -8, -8, 0 ], [ 16, 16, 0 ], [ index * ButtonFacePixels, 0 ],
                        [ ButtonFacePixels, ButtonFacePixels ]) ] })) ] } ] });
        write(`${resource}/animations/${slug}.animation.json`, { format_version: "1.8.0",
            animations: { [animation]: { loop: true,
                bones: { size: {
                    scale: [ Property(EntityProperty.Width), Property(EntityProperty.Height), 1 ] },
                ...toggle ? { thumb: { position: [ "7.5 - 15 * v.thumb", 0, 0 ] } }
                    : Object.fromEntries(Styles.map((style: typeof Styles[number], index: number) =>
                        [ style, { scale: `v.button_style == ${index} ? 1 : 0` } ])) } } } });
        write(`${resource}/render_controllers/${slug}.json`, { format_version: "1.8.0",
            render_controllers: { [controller]: toggle
                ? Pass(tracks, `math.floor(v.track * ${TrackSteps} + 0.5)`, "thumb")
                : { geometry: "Geometry.default",
                    materials: [ { "*": "Material.default" } ],
                    textures: [ "Texture.default" ] },
            ...toggle ? { [controller + "_thumb"]: Pass(Styles, Skin(Property(EntityProperty.Hovered)),
                "track") } : {} } });
    }
}
