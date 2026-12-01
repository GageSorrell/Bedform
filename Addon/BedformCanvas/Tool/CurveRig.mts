/**
 * Generates the unlit Bézier rigs, render-frame camera animation and native Use target.
 *
 * @module bedform-canvas/Tool/CurveRig
 *
 * @file      CurveRig.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Bedrock documents retain semantic field order. */
/* eslint-disable sort-keys */

import { CurveArrowAngle, CurveCoordinates, CurveEntity, CurveSegments,
    CurveProperty as Prop } from "../../../Package/Bedform/Source/Canvas/Public/Curve.js";
import { PNG } from "pngjs";
import assert from "node:assert/strict";

const Slug = "curve_rig";
const Controller = `controller.render.bedform_canvas.${Slug}`;
const Texture = "textures/bedform_canvas/widget/curve_white";
const Axes = [ "x", "y" ] as const;
const Maximum = Math.max(...CurveSegments);

/**
 * Reads a synchronized actor property from MoLang.
 *
 * @category Getter
 * @since 1.0.25
 */
const Property = (key: string): string => `q.property('${key}')`;

// Reconstruct the camera position and direction in world axes. Then apply inverse Z, Y and X
// rotations, matching Layout.Project and placing the hit in the actor's local XY plane.
const Camera = [
    "v.eye_pitch = q.rotation_to_camera(0); v.eye_yaw = q.rotation_to_camera(1);",
    "v.eye_distance = q.distance_from_camera; v.eye_horizontal = v.eye_distance * math.cos(v.eye_pitch);",
    "v.aim_pitch = q.camera_rotation(0); v.aim_yaw = q.camera_rotation(1);",
    "v.aim_horizontal = math.cos(v.aim_pitch);",
    ...[ "x", "y", "z" ].map((axis: string) =>
        `v.sin_${axis} = math.sin(v.r${axis}); v.cos_${axis} = math.cos(v.r${axis});`),
    ...[ "eye", "aim" ].flatMap((name: string) =>
    {
        const v = `v.${name}`;
        const pitchScale = name === "eye" ? "v.eye_distance * " : "";
        return [
            `${v}_x = -${v}_horizontal * math.sin(${v}_yaw); ${v}_y = -${pitchScale}math.sin(${v}_pitch);`,
            `${v}_z = ${v}_horizontal * math.cos(${v}_yaw);`,
            `${v}_rx = v.cos_z * ${v}_x + v.sin_z * ${v}_y;`,
            `${v}_ry = v.cos_z * ${v}_y - v.sin_z * ${v}_x;`,
            `${v}_lx = v.cos_y * ${v}_rx - v.sin_y * ${v}_z;`,
            `${v}_rz = v.sin_y * ${v}_rx + v.cos_y * ${v}_z;`,
            `${v}_ly = v.cos_x * ${v}_ry + v.sin_x * ${v}_rz;`,
            `${v}_lz = v.cos_x * ${v}_rz - v.sin_x * ${v}_ry;`
        ];
    }),
    "v.hit_t = math.abs(v.aim_lz) > 0.000001 ? -v.eye_lz / v.aim_lz : -1;",
    "v.hit_x = v.eye_lx + v.hit_t * v.aim_lx; v.hit_y = -v.eye_ly - v.hit_t * v.aim_ly;",
    `v.hit_ok = v.hit_t >= 0 && v.hit_t <= ${Property(Prop.Reach)} && ` +
        `v.hit_x >= ${Property(Prop.MinX)} && v.hit_x <= ${Property(Prop.Width)} && ` +
        `v.hit_y >= ${Property(Prop.MinY)} && v.hit_y <= ${Property(Prop.Height)};`,
    "v.hit_ok ? { v.dx = v.hit_x - v.c3x; v.dy = v.hit_y - v.c3y; };"
];

const Pose = [
    `v.rx = ${Property(Prop.RotateX)}; v.ry = ${Property(Prop.RotateY)}; v.rz = ${Property(Prop.RotateZ)};`,
    `v.thickness = ${Property(Prop.Thickness)}; v.arrow = ${Property(Prop.Arrow)};`,
    `v.tier = ${Property(Prop.Tier)};`,
    ...CurveSegments.map((count: number, tier: number) => `v.tier == ${tier} ? { v.n = ${count}; };`),
    ...CurveCoordinates.map(([ x, y ]: typeof CurveCoordinates[number], i: number) =>
        `v.c${i}x = ${Property(x)}; v.c${i}y = ${Property(y)};`),
    `!${Property(Prop.Drag)} || !v.was_dragging ? { v.dx = 0; v.dy = 0; };`,
    `v.was_dragging = ${Property(Prop.Drag)}; v.was_dragging ? { ${Camera.join(" ")} };`,
    ...Axes.flatMap((axis: string) => [
        `v.c1${axis} = v.c1${axis} + v.d${axis} * ${Property(Prop.Weight1)};`,
        `v.c2${axis} = v.c2${axis} + v.d${axis} * ${Property(Prop.Weight2)};`,
        `v.c3${axis} = v.c3${axis} + v.d${axis};`,
        `v.a${axis} = v.c3${axis} - 3 * v.c2${axis} + 3 * v.c1${axis} - v.c0${axis};`,
        `v.b${axis} = 3 * (v.c2${axis} - 2 * v.c1${axis} + v.c0${axis});`,
        `v.d1${axis} = 3 * (v.c1${axis} - v.c0${axis});`,
        `v.tx${axis} = v.c3${axis} - v.c2${axis};`
    ]),
    "v.txx * v.txx + v.txy * v.txy < 0.000000000001 ? { v.txx = v.c3x - v.c1x; v.txy = v.c3y - v.c1y; };",
    "v.txx * v.txx + v.txy * v.txy < 0.000000000001 ? { v.txx = v.c3x - v.c0x; v.txy = v.c3y - v.c0y; };",
    "v.arrow_scale = v.txx * v.txx + v.txy * v.txy < 0.000000000001 ? 0 : 16 * v.arrow;",
    ...Array.from({ length: Maximum + 1 }, (_: unknown, i: number) =>
        `v.n >= ${i} ? { t.t = ${i} / v.n; ` + Axes.map((axis: string) =>
            `v.p${i}${axis} = t.t * (t.t * (t.t * v.a${axis} + v.b${axis}) + v.d1${axis}) + v.c0${axis};`)
            .join(" ") + " };")
];

/**
 * Generates a segment bone with overlapping internal joins. Coordinates are blocks until the
 * animation converts to model units. The positive X cube face points back along the curve.
 *
 * @category Constructor
 * @since 1.0.25
 */
function Segment(index: number, count: number): object
{
    const start = `v.p${index}`;
    const end = `v.p${index + 1}`;
    const delta = `t.dx = ${end}x - ${start}x; t.dy = ${end}y - ${start}y;`;
    const length = "t.length = math.sqrt(t.dx * t.dx + t.dy * t.dy);";
    const overlap = "t.overlap = math.min(v.thickness * 0.25, t.length * 0.25);";
    const shift = (index + 1 < count ? 1 : 0) - (index > 0 ? 1 : 0);
    const joins = Number(index + 1 < count) + Number(index > 0);
    return {
        position: Axes.map((axis: string, i: number) => `${delta} ${length} ${overlap} return ` +
            `${i === 0 ? 16 : -16} * ((${start}${axis} + ${end}${axis}) * 0.5 + ` +
            `(t.length > 0.000001 ? ${shift} * t.overlap * t.d${axis} / (2 * t.length) : 0));`).concat("0"),
        rotation: [ 0, 0, `${delta} return math.atan2(t.dy, t.dx);` ],
        scale: [ `${delta} ${length} ${overlap} return 16 * (t.length + ${joins} * t.overlap);`,
            "16 * v.thickness", "16 * v.thickness" ]
    };
}

/**
 * Adds the complete curve asset family to a Canvas build, rejecting authored file collisions.
 *
 * @category Serialization
 * @since 1.0.25
 */
export function AddCurveRig(behavior: Record<string, Uint8Array>, resource: Record<string, Uint8Array>): void
{
    const add = (files: Record<string, Uint8Array>, name: string, bytes: Uint8Array): void =>
    {
        assert.equal(files[name], undefined, `Canvas generated curve asset conflicts with ${name}.`);
        files[name] = bytes;
    };

    const json = (files: Record<string, Uint8Array>, name: string, value: object): void =>
        add(files, name, Buffer.from(JSON.stringify(value)));
    const unit = new Set<string>([
        Prop.Alpha, Prop.Red, Prop.Green, Prop.Blue, Prop.Weight1, Prop.Weight2
    ]);
    const properties = Object.fromEntries(Object.values(Prop).map((name: string) =>
        [ name, { client_sync: true,
            ...name === Prop.Drag || name === Prop.Visible
                ? { type: "bool",
                    default: false }
                : name === Prop.Tier ? { type: "int",
                    default: 0,
                    range: [ 0, CurveSegments.length - 1 ] }
                    : { type: "float",
                        default: 0.000001,
                        range: unit.has(name) ? [ -0.001, 1.001 ]
                            : [ -4096.5, 4096.5 ] } } ]));
    for (const identifier of Object.values(CurveEntity))
    {
        const rig = identifier === CurveEntity.Rig;
        json(behavior, `entities/${identifier.split(":")[1]}.json`, {
            format_version: "1.26.50",
            "minecraft:entity": {
                description: { identifier,
                    is_spawnable: false,
                    is_summonable: true,
                    ...rig ? { properties } : {} },
                components: {
                    "minecraft:type_family": { family: [ "bedform_canvas_presentation", "inanimate" ] },
                    "minecraft:transient": {},
                    "minecraft:collision_box": { width: rig ? 0 : 0.1,
                        height: rig ? 0 : 0.1 },
                    "minecraft:physics": { has_collision: false,
                        has_gravity: false },
                    "minecraft:pushable_by_entity": { presets: [ { push_mode: "none" } ] },
                    "minecraft:damage_sensor": { triggers: [ { cause: "all",
                        deals_damage: "no" } ] }
                }
            }
        });
    }

    const bone = (name: string, parent?: string, cube?: object): object =>
        ({ name,
            pivot: [ 0, 0, 0 ],
            ...parent ? { parent } : {},
            ...cube ? { cubes: [ cube ] } : {} });
    const tierName = (n: number): string => `chain_${n}`;
    const names = CurveSegments.map(tierName);
    const segmentName = (index: number): string => `segment_${index}`;
    json(resource, `models/entity/${Slug}.geo.json`, { format_version: "1.12.0",
        "minecraft:geometry": CurveSegments.map((count: number) => ({
            description: { identifier: `geometry.bedform_canvas.${tierName(count)}`,
                texture_width: 4,
                texture_height: 4,
                visible_bounds_width: 128,
                visible_bounds_height: 128,
                visible_bounds_offset: [ 0, 0, 0 ] },
            bones: [ bone("plane"), ...Array.from({ length: count }, (_: unknown, i: number) =>
                bone(segmentName(i), "plane", { origin: [ -0.5, -0.5, -0.5 ],
                    size: [ 1, 1, 1 ],
                    uv: [ 0, 0 ] })),
            bone("arrow", "plane"), ...[ "left", "right" ].map((name: string) =>
                bone(name, "arrow", { origin: [ 0.08, -0.10, -0.10 ],
                    size: [ 0.92, 0.20, 0.20 ],
                    uv: [ 0, 0 ] })) ]
        })) });
    json(resource, `animations/${Slug}.animation.json`, {
        format_version: "1.8.0",
        animations: Object.fromEntries(CurveSegments.map((count: number) =>
            [ `animation.bedform_canvas.${tierName(count)}`, {
                loop: true,
                bones: {
                    plane: { rotation: [ "v.rx", "-v.ry", "-v.rz" ] },
                    ...Object.fromEntries(Array.from({ length: count }, (_: unknown, i: number) =>
                        [ segmentName(i), Segment(i, count) ])),
                    arrow: { position: [ "16 * v.c3x", "-16 * v.c3y", 0 ],
                        rotation: [ 0, 0, "math.atan2(v.txy, v.txx)" ],
                        scale: "v.arrow_scale" },
                    left: { rotation: [ 0, 0, CurveArrowAngle ] },
                    right: { rotation: [ 0, 0, -CurveArrowAngle ] }
                }
            } ]))
    });
    json(resource, `entity/${Slug}.entity.json`, { format_version: "1.10.0",
        "minecraft:client_entity": { description: {
            identifier: CurveEntity.Rig,
            materials: { default: "entity_emissive_alpha" },
            textures: { default: Texture },
            geometry: Object.fromEntries(names.map((name: string) =>
                [ name, `geometry.bedform_canvas.${name}` ])),
            animations: Object.fromEntries(names.map((name: string) =>
                [ name, `animation.bedform_canvas.${name}` ])),
            scripts: { pre_animation: Pose,
                animate: names.map((name: string, tier: number) => ({ [name]: `v.tier == ${tier}` })) },
            render_controllers: [ { [Controller]: Property(Prop.Visible) } ]
        } } });
    json(resource, "entity/curve_target.entity.json", { format_version: "1.10.0",
        "minecraft:client_entity": { description: { identifier: CurveEntity.Target } } });
    json(resource, `render_controllers/${Slug}.render_controllers.json`, { format_version: "1.8.0",
        render_controllers: { [Controller]: {
            arrays: { geometries: { "Array.chains": names.map((name: string) => `Geometry.${name}`) } },
            geometry: "Array.chains[v.tier]",
            materials: [ { "*": "Material.default" } ],
            textures: [ "Texture.default" ],
            color: { r: Property(Prop.Red),
                g: Property(Prop.Green),
                b: Property(Prop.Blue),
                a: Property(Prop.Alpha) },
            part_visibility: [ { arrow: "v.arrow_scale > 0" } ]
        } } });
    const image = new PNG({ width: 4,
        height: 4 });
    image.data.fill(255);
    add(resource, `${Texture}.png`, PNG.sync.write(image));
}
