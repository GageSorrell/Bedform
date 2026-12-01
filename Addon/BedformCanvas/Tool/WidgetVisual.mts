/**
 * Generates inert Canvas visual actors, preloaded skins, render-frame Toggle and Slider motion and
 * client-local camera hover.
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

import { EntityProperty, FocusProperty, SkinProperty, SliderMode, SliderProperty, WidgetSkin,
    WidgetVisualEntity } from "../Public/WidgetVisual.ts";
import { PNG } from "pngjs";
import { Motion as SliderTiming } from "../Public/SliderMotion.ts";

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
    `v.focus_x = v.hit_x - ${Property(FocusProperty.OffsetX)};`,
    `v.focus_y = v.hit_y - ${Property(FocusProperty.OffsetY)};`,
    `v.half_w = ${Property(FocusProperty.Width)} / 2;`,
    `v.half_h = ${Property(FocusProperty.Height)} / 2;`,
    `v.camera_focus = v.aim_z > 0.000001 && v.hit_t >= 0 && v.hit_t <= ${Property(FocusProperty.Reach)} && ` +
        "v.focus_x <= v.half_w && v.focus_x > -v.half_w && v.focus_y <= v.half_h && v.focus_y > -v.half_h;"
] as const;
// Hover comes from this client's camera every frame while the server arms local focus. Otherwise
// the synced, tick-rate Hovered property remains the fallback.
const Style = [
    `${Property(FocusProperty.Local)} ? { ${Focus.join(" ")} };`,
    `v.widget_style = ${Skin(`(${Property(FocusProperty.Local)} ? v.camera_focus : ` +
        `${Property(EntityProperty.Hovered)})`)};`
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

// Four texels preserve the full opaque frame bevel. Other skins retain their two-texel samples.
const SkinBand = 4;
const SkinCell = SkinBand * 3;
// Unit-space width of the side bands. The root bone scales the unit square to the committed size;
// each slice bone then rescales about its outer anchor so side bands keep the border thickness.
const SkinCorner = 0.25;
const SkinSlices = [ [ "top_left", 1, 1 ], [ "top", 0, 1 ], [ "top_right", -1, 1 ],
    [ "left", 1, 0 ], [ "center", 0, 0 ], [ "right", -1, 0 ],
    [ "bottom_left", 1, -1 ], [ "bottom", 0, -1 ], [ "bottom_right", -1, -1 ] ] as const;
const SkinIndex = `v.widget_style == 3 ? ${Property(SkinProperty.Disabled)} : (v.widget_style == 2 ? ` +
    `${Property(SkinProperty.Pressed)} : (v.widget_style == 1 ? ${Property(SkinProperty.Hover)} : ` +
    `${Property(SkinProperty.Normal)}))`;

const SliderInitialize = [
    "v.slider_initialized = 0; v.slider_from = 0; v.slider_to = 0; v.slider_fraction = 0; v.slider_age = 0;"
] as const;
const SliderMotion = [
    `v.slider_next = ${Property(SliderProperty.Target)};`,
    "v.slider_changed = v.slider_next != v.slider_to;",
    "v.slider_from = !v.slider_initialized ? v.slider_next : " +
        "(v.slider_changed ? v.slider_fraction : v.slider_from);",
    `v.slider_age = !v.slider_initialized ? ${SliderTiming.Settled} : ` +
        `(v.slider_changed ? 0 : math.min(${SliderTiming.Settled}, v.slider_age + q.delta_time));`,
    "v.slider_to = v.slider_next;",
    "v.slider_delta = v.slider_to - v.slider_from;",
    `v.slider_travel = ${Property(SliderProperty.Travel)};`,
    `v.slider_size = v.slider_mode == ${SliderMode.Thumb} ? v.skin_w : v.skin_w - v.slider_travel;`,
    "v.slider_overrun = v.slider_travel > 0 ? " +
        `${SliderTiming.Overhang} * v.slider_size / v.slider_travel : 0;`,
    `v.slider_first = math.clamp(v.slider_to + v.slider_delta * ${SliderTiming.Forward}, ` +
        "-v.slider_overrun, 1 + v.slider_overrun);",
    `v.slider_second = v.slider_to - v.slider_delta * ${SliderTiming.Reverse};`,
    `v.slider_leg = v.slider_age < ${SliderTiming.First} ? 0 : ` +
        `(v.slider_age < ${SliderTiming.Second} ? 1 : 2);`,
    "v.slider_leg_from = v.slider_leg == 0 ? v.slider_from : " +
        "(v.slider_leg == 1 ? v.slider_first : v.slider_second);",
    "v.slider_leg_to = v.slider_leg == 0 ? v.slider_first : " +
        "(v.slider_leg == 1 ? v.slider_second : v.slider_to);",
    `v.slider_t = math.clamp(v.slider_leg == 0 ? v.slider_age / ${SliderTiming.First} : ` +
        `(v.slider_leg == 1 ? (v.slider_age - ${SliderTiming.First}) / ` +
        `(${SliderTiming.Second} - ${SliderTiming.First}) : ` +
        `(v.slider_age - ${SliderTiming.Second}) / ` +
        `(${SliderTiming.Settled} - ${SliderTiming.Second})), 0, 1);`,
    "v.slider_eased = v.slider_t <= 0 || v.slider_t >= 1 ? v.slider_t : " +
        "(v.slider_t < 0.5 ? math.pow(2, 20 * v.slider_t - 10) / 2 : " +
        "1 - math.pow(2, 10 - 20 * v.slider_t) / 2);",
    `v.slider_fraction = v.slider_age >= ${SliderTiming.Settled} ? v.slider_to : ` +
        "math.lerp(v.slider_leg_from, v.slider_leg_to, v.slider_eased);",
    `v.slider_initialized = ${Property(EntityProperty.Ready)};`
] as const;

const SkinPose = [
    `v.skin_w = ${Property(EntityProperty.Width)};`,
    "v.skin_x = 0; v.skin_border_scale = 1;",
    `v.slider_mode = ${Property(SliderProperty.Mode)};`,
    `v.slider_mode != ${SliderMode.Static} ? { ${SliderMotion.join(" ")} };`,
    `v.slider_mode == ${SliderMode.Thumb} ? { v.skin_x = 16 * v.slider_travel * (v.slider_fraction - 1); };`,
    `v.slider_mode == ${SliderMode.Fill} ? { ` +
        "v.skin_w = v.slider_fraction >= 1 ? v.skin_w : " +
        "(v.skin_w - v.slider_travel) / 2 + v.slider_travel * v.slider_fraction; " +
        `v.skin_x = 8 * (v.skin_w - ${Property(EntityProperty.Width)}); ` +
        "v.skin_border_scale = math.min(1, v.skin_w / " +
        `math.max(0.0001, 2 * ${Property(SkinProperty.BorderX)})); ` +
        "v.skin = v.slider_fraction <= 0 ? -1 : v.skin; };"
] as const;

/**
 * Scales one slice axis. A side band keeps the border thickness and the middle band spans the rest.
 *
 * @category Mapping
 * @since 1.0.10
 */
function SliceScale(side: number, size: string, border: string): string
{
    return side === 0
        ? `math.max(0, ${size} - 2 * (${border})) / (${size} * ${1 - 2 * SkinCorner})`
        : `(${border}) / (${size} * ${SkinCorner})`;
}

/**
 * Maps a skin cell coordinate to its nearest source texel along one axis. Side bands sample the
 * border and the middle band samples the stretched middle. A zero border samples the whole image
 * in the middle band.
 *
 * @category Mapping
 * @since 1.0.10
 */
function SkinSource(cell: number, size: number, border: number): number
{
    const band = Math.floor(cell / SkinBand);
    const samples = border > 2 ? SkinBand : 2;
    const within = Math.floor((cell % SkinBand) * samples / SkinBand);
    if (border === 0)
    {
        const position = band === 1 ? within : band === 0 ? 0 : samples - 1;
        return Math.min(size - 1, Math.floor(position * size / samples));
    }

    const [ start, length ] = band === 0 ? [ 0, border ]
        : band === 1 ? [ border, size - 2 * border ] : [ size - border, border ];
    return start + Math.floor(within * length / samples);
}

/**
 * Resamples nine-slice widget art into the shared skin cell.
 *
 * @throws { Error } If the art is not larger than its two borders.
 *
 * @category Transforming
 * @since 1.0.10
 */
function SkinImage(input: PNG, border: readonly [ number, number ]): PNG
{
    if (input.width <= 2 * border[0] || input.height <= 2 * border[1])
    {
        throw new Error(`Skin art ${input.width}x${input.height} is too small for border ` +
            border.join(","));
    }

    const image = new PNG({ width: SkinCell,
        height: SkinCell });
    for (let y = 0; y < SkinCell; y++)
    {
        for (let x = 0; x < SkinCell; x++)
        {
            const source = (SkinSource(y, input.height, border[1]) * input.width +
                SkinSource(x, input.width, border[0])) * 4;
            input.data.copy(image.data, (y * SkinCell + x) * 4, source, source + 4);
        }
    }

    return image;
}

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
        hover: "b1b2b5",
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
 * Adds deterministic Button, Toggle and nine-slice skin actor assets from the captured widget artwork.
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
    // Local hover reaches as far as the Pointer's default 64-block hover range.
    const reach = { ...dimension,
        range: [ 0.0001, 128.5 ] };
    // BDS also rejects integral range bounds. The server writes borders from zero upward.
    const border = { ...dimension,
        range: [ -0.5, 16.5 ] };
    const skin = { type: "int",
        range: [ -1, Object.keys(WidgetSkin).length - 1 ],
        default: 0,
        client_sync: true };
    // BDS rejects an integral float default such as 0, which JSON cannot write as 0.0. The server
    // writes both offsets before it arms local focus, so this default never reaches a hit test.
    const offset = { type: "float",
        range: [ -32.5, 32.5 ],
        default: 0.0001,
        client_sync: true };
    const behaviorEntity = (identifier: string, properties: Readonly<Record<string, unknown>>): void =>
    {
        write(`${behavior}/entities/${identifier.split(":")[1]}.json`, { format_version: "1.26.50",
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
                        ...properties,
                        [FocusProperty.Depth]: dimension,
                        [FocusProperty.Reach]: reach,
                        [FocusProperty.Width]: dimension,
                        [FocusProperty.Height]: dimension,
                        [FocusProperty.OffsetX]: offset,
                        [FocusProperty.OffsetY]: offset,
                        [FocusProperty.Local]: flag } },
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
    };

    for (const [ kind, identifier ] of Object.entries(WidgetVisualEntity))
    {
        const slug = identifier.split(":")[1];
        if (kind === "Skin")
        {
            behaviorEntity(identifier, { [SkinProperty.BorderX]: border,
                [SkinProperty.BorderY]: border,
                [SkinProperty.Normal]: skin,
                [SkinProperty.Hover]: skin,
                [SkinProperty.Pressed]: skin,
                [SkinProperty.Disabled]: skin,
                [SliderProperty.Mode]: { ...skin,
                    default: SliderMode.Static,
                    range: [ SliderMode.Static, SliderMode.Fill ] },
                [SliderProperty.Target]: { ...offset,
                    range: [ -0.0001, 1.0001 ] },
                [SliderProperty.Travel]: { ...offset,
                    range: [ -0.0001, 32.5 ] } });
            SkinAssets(identifier, art, write, outputs);
            continue;
        }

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

        behaviorEntity(identifier, toggle ? { [EntityProperty.Checked]: flag } : {});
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
                    pre_animation: [ ...Motion, ...Style ] } : { pre_animation: Style } },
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
                // Animation X opposes geometry X. The thumb starts on the +X half of the north
                // face so the 0 on the -X half stays uncovered.
                ...toggle ? { thumb: { position: [ "15 * v.thumb - 7.5", 0, 0 ] } }
                    : Object.fromEntries(Styles.map((style: typeof Styles[number], index: number) =>
                        [ style, { scale: `v.widget_style == ${index} ? 1 : 0` } ])) } } } });
        write(`${resource}/render_controllers/${slug}.json`, { format_version: "1.8.0",
            render_controllers: { [controller]: toggle
                ? Pass(tracks, `math.floor(v.track * ${TrackSteps} + 0.5)`, "thumb")
                : { geometry: "Geometry.default",
                    materials: [ { "*": "Material.default" } ],
                    textures: [ "Texture.default" ] },
            ...toggle ? { [controller + "_thumb"]: Pass(Styles, "v.widget_style", "track") } : {} } });
    }
}

/**
 * Adds the generic nine-slice skin actor. Each client resolves its own hover and picks the state's
 * skin texture every frame, while the slice bones keep the border thickness at any size.
 *
 * @throws { Error } If a skin's index is out of order or its art was not captured.
 *
 * @category Serialization
 * @since 1.0.10
 */
function SkinAssets(identifier: string, art: ReadonlyMap<string, PNG>,
    write: (name: string, json: unknown) => void, outputs: Map<string, Uint8Array>): void
{
    const resource = "resource_packs/bedform_canvas";
    const slug = identifier.split(":")[1];
    const geometry = `geometry.bedform_canvas.${slug}`;
    const animation = `animation.bedform_canvas.${slug}`;
    const controller = `controller.render.bedform_canvas.${slug}`;
    const names = (Object.keys(WidgetSkin) as Array<keyof typeof WidgetSkin>)
        .sort((a: keyof typeof WidgetSkin, b: keyof typeof WidgetSkin) =>
            WidgetSkin[a].Index - WidgetSkin[b].Index);
    const textures: Record<string, string> = {};
    for (const [ index, name ] of names.entries())
    {
        const entry = WidgetSkin[name];
        const input = art.get(name);
        if (entry.Index !== index || !input)
        {
            throw new Error(`Skin ${name} must have index ${index} and captured art`);
        }

        const texture = `textures/bedform_canvas/widget/${slug}_${name}`;
        textures[name] = texture;
        outputs.set(`${resource}/${texture}.tga`, Emissive(SkinImage(input, entry.Border)));
    }

    const pivot = [ 0, 0, 0 ];
    write(`${resource}/entity/${slug}.entity.json`, { format_version: "1.10.0",
        "minecraft:client_entity": { description: { identifier,
            materials: { default: "entity_emissive_alpha" },
            textures,
            geometry: { default: geometry },
            animations: { visual: animation },
            scripts: { animate: [ "visual" ],
                initialize: SliderInitialize,
                pre_animation: [ ...Style, `v.skin = ${SkinIndex};`, ...SkinPose ] },
            render_controllers: [ { [controller]: Property(EntityProperty.Ready) } ] } } });
    // Texture-left slices sit on +X, but in game each slice's north face shows its band with U
    // running from -X to +X, mirroring it within the slice. That is invisible for one-texel bevels
    // but turned the 2-texel scroll-arrow corners inside out, so each slice reads its band backwards
    // with a negative U size.
    const span = (side: number): readonly [ number, number ] => side === 0
        ? [ -0.5 + SkinCorner, 1 - 2 * SkinCorner ]
        : side > 0 ? [ 0.5 - SkinCorner, SkinCorner ] : [ -0.5, SkinCorner ];
    write(`${resource}/models/entity/${slug}.geo.json`, { format_version: "1.19.30",
        "minecraft:geometry": [ { description: { identifier: geometry,
            texture_width: SkinCell,
            texture_height: SkinCell,
            visible_bounds_width: 16,
            visible_bounds_height: 16,
            visible_bounds_offset: [ 0, 0, 0 ] },
        bones: [ { name: "size",
            pivot },
        ...SkinSlices.map(([ name, x, y ]: typeof SkinSlices[number]) => ({ name,
            parent: "size",
            pivot: [ x / 2, y / 2, 0 ],
            cubes: [ Quad([ span(x)[0], span(y)[0], 0 ], [ span(x)[1], span(y)[1], 0 ],
                [ (2 - x) * SkinBand, (1 - y) * SkinBand ], [ -SkinBand, SkinBand ]) ] })) ] } ] });
    write(`${resource}/animations/${slug}.animation.json`, { format_version: "1.8.0",
        animations: { [animation]: { loop: true,
            bones: { size: { position: [ "v.skin_x", 0, 0 ],
                scale: [ "v.skin < 0 ? 0 : 16 * v.skin_w",
                    `v.skin < 0 ? 0 : 16 * ${Property(EntityProperty.Height)}`, 1 ] },
            ...Object.fromEntries(SkinSlices.map(([ name, x, y ]: typeof SkinSlices[number]) =>
                [ name, { scale: [
                    SliceScale(x, "v.skin_w", `${Property(SkinProperty.BorderX)} * v.skin_border_scale`),
                    SliceScale(y, Property(EntityProperty.Height),
                        `${Property(SkinProperty.BorderY)} * v.skin_border_scale`), 1
                ] } ])) } } } });
    write(`${resource}/render_controllers/${slug}.json`, { format_version: "1.8.0",
        render_controllers: { [controller]: Pass(names, "math.max(0, v.skin)") } });
}
