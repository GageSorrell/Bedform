/**
 * Private pointer beam and extruded square cursor actors that each client poses from its own camera
 * on every frame.
 *
 * @module @sorrell/widget-demo/Script/Beam
 *
 * @file      Beam.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import { BeamEntity, EntityProperty } from "./Keys.js";
import {
    DefaultColor, DefaultColors, Defaults, Raycasting
} from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import type { Dimension, Entity, Player, Vector3 } from "@minecraft/server";
import type { Hit, State } from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import { type Rgba, Tint } from "../../../Package/Bedform/Source/Canvas/Surface.js";
import { DeniedColors } from "./App.js";
import { Defaults as InteractionDefaults } from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import type { Router } from "../../../Package/Bedform/Source/Spatial/Interaction.js";

/**
 * Colors the beam and cursor can show, in the order of the actor's color property. Pointer colors
 * outside the palette use the nearest entry.
 *
 * @category Constant
 * @since 1.0.21
 */
export const Palette: ReadonlyArray<string> = Object.freeze([ ...new Set<string>([
    ...Object.values(DefaultColors), ...Object.values(DeniedColors) ]) ]);

/**
 * Color property value that hides the actor. It is the actor's default, so only the owner, through
 * a per-player property override, ever sees another value.
 *
 * @category Constant
 * @since 1.0.21
 */
export const Hidden = -1;

/**
 * Beam width in blocks, matching the Pointer's default line.
 *
 * @category Constant
 * @since 1.0.21
 */
export const Thickness = Defaults.Thickness;

/**
 * Share of the beam's length occupied by the opaque tip at the hand and its fade to the
 * translucent section.
 *
 * @category Constant
 * @since 1.0.39
 */
export const TipShare = 0.2;

/**
 * Camera-to-hit depths in blocks at which the player-side tip is hidden and fully visible.
 * At close distances the tip can swing into view as the beam turns toward the hit.
 *
 *
 * @category Configuration
 * @since 1.0.41
 */
const TipFade = Object.freeze({ HiddenAt: 0.7,
    VisibleAt: 1.1 });

/**
 * Share of the beam's length left clear, centered between the hand and cursor.
 *
 * @category Constant
 * @since 1.0.39
 */
export const GapShare = 0.4;

/**
 * Share of the beam's length over which its far end fades from the middle's opacity to fully
 * transparent at the cursor.
 *
 * @category Constant
 * @since 1.0.36
 */
export const FadeShare = 0.2;

/**
 * Number of opacity levels baked into the beam and cursor textures, stacked from fully opaque at
 * the top to fully transparent at the bottom. Render controllers pick a level by offsetting UVs,
 * which fades both without relying on a render controller's color.
 *
 * @category Constant
 * @since 1.0.37
 */
export const OpacityLevels = 16;

/**
 * Duration in seconds of one beam, cursor, or decoration fade.
 *
 * @category Constant
 * @since 1.0.40
 */
export const FadeSeconds = 0.12;

/**
 * Opacity of the beam between its tip at the hand and its fading far end.
 *
 * @category Constant
 * @since 1.0.22
 */
export const MiddleAlpha = 0.1;

/**
 * Peak opacity of the beam's player-side tip before it fades into the middle.
 *
 * @category Constant
 * @since 1.0.42
 */
export const TipAlpha = 0.5;

/**
 * Distance at which the cursor has its nominal world size. Elsewhere it scales with depth, so its
 * angular size stays constant.
 *
 * @category Constant
 * @since 1.0.32
 */
export const ReferenceDepth = InteractionDefaults.Reach;

/**
 * The hovering cursor at the reference depth, in blocks: a hollow square lying on the hit surface
 * and extruded out of it toward the viewer. The stroke is a little over twice as wide as the beam.
 * Opacity is that of each face, and the shades darken the faces perpendicular to the square, inside
 * and outside, so its depth reads.
 *
 * @category Constant
 * @since 1.0.34
 */
export const Cursor = Object.freeze({ Depth: 0.04,
    HalfSide: 0.11,
    InnerShade: 0.7,
    Opacity: 0.45,
    OuterShade: 0.85,
    Stroke: Thickness * 2.2 });

/**
 * The decorative ring's size, stroke and opacity relative to the main cursor, and the start and
 * end of its travel toward the viewer in blocks.
 *
 * @category Configuration
 * @since 1.0.40
 */
export const Decoration = Object.freeze({ SizeRatio: 1.5,
    StrokeRatio: 0.5,
    OpacityRatio: 0.25,
    StartOffset: 0.1,
    EndOffset: 0.12 });

/**
 * The cursor's two drawable layers in render order.
 *
 * @category Constant
 * @since 1.0.40
 */
export const CursorLayers = Object.freeze([ "cursor", "decoration" ] as const);

/**
 * A cursor layer with its own piece bones and opacity.
 *
 * @category Model
 * @since 1.0.40
 */
export type CursorLayer = (typeof CursorLayers)[number];

export namespace Piece
{
    /**
     * The side of the square a piece lies on along one axis, or 0 for the middle.
     *
     * @category Model
     * @since 1.0.34
     */
    export type Side = -1 | 0 | 1;

    /**
     * A cube face that a piece draws. In authored geometry, south (+Z) faces out of the hit surface
     * toward the viewer, east is -X and west is +X.
     *
     * @category Model
     * @since 1.0.34
     */
    export type Face = "down" | "east" | "south" | "up" | "west";

    /**
     * What a face shows: the square's front, the inside of its hole or its outside.
     *
     * @category Model
     * @since 1.0.34
     */
    export type Surface = "front" | "inner" | "outer";
}

/**
 * One cuboid of the cursor: an edge between two corners, or a corner. X and Y are in the cursor
 * bone's authored frame, which lies in the hit surface. Faces lists only the faces that bound the
 * cursor; faces where pieces meet are omitted.
 *
 * @category Model
 * @since 1.0.34
 */
export interface Piece
{
    readonly Name: string;
    readonly X: Piece.Side;
    readonly Y: Piece.Side;
    readonly Faces: Readonly<Partial<Record<Piece.Face, Piece.Surface>>>;
}

/**
 * The faces that bound a piece of the cursor.
 *
 * @category Geometry
 * @since 1.0.34
 */
function FacesOf(x: Piece.Side, y: Piece.Side): Partial<Record<Piece.Face, Piece.Surface>>
{
    const faces: Partial<Record<Piece.Face, Piece.Surface>> = { south: "front" };
    if (x !== 0)
    {
        faces[x > 0 ? "west" : "east"] = "outer";
        if (y === 0)
        {
            faces[x > 0 ? "east" : "west"] = "inner";
        }
    }

    if (y !== 0)
    {
        faces[y > 0 ? "up" : "down"] = "outer";
        if (x === 0)
        {
            faces[y > 0 ? "down" : "up"] = "inner";
        }
    }

    return faces;
}

/**
 * The cursor's eight cuboids: four edges spanning the hole and four corners.
 *
 * @category Constant
 * @since 1.0.34
 */
export const Pieces: ReadonlyArray<Piece> = Object.freeze(([ 1, 0, -1 ] as const).flatMap((y: Piece.Side) =>
    ([ 1, 0, -1 ] as const).filter((x: Piece.Side): boolean => x !== 0 || y !== 0).map(
        (x: Piece.Side): Piece => Object.freeze({ Faces: Object.freeze(FacesOf(x, y)),
            Name: [ "cursor", y > 0 ? "top" : y < 0 ? "bottom" : "", x > 0 ? "left" : x < 0 ? "right" : "" ]
                .filter((part: string): boolean => part !== "").join("_"),
            X: x,
            Y: y }))));

/**
 * The order in which the cursor's surfaces draw, one pass each. Along any ray from the viewer, a
 * front that faces the viewer comes before an outer face, and an outer face before an inner face.
 * Each pass draws only where no earlier one did and marks what it draws, so every pixel shows the
 * nearest face alone, and translucent faces never blend over one another.
 *
 * @category Constant
 * @since 1.0.35
 */
export const Passes: ReadonlyArray<Piece.Surface> = Object.freeze([ "front", "outer", "inner" ] as const);

/**
 * The bone that draws a piece's faces of one surface.
 *
 * @category Getter
 * @since 1.0.35
 */
export function BoneOf(piece: Piece, surface: Piece.Surface, layer: CursorLayer = "cursor"): string
{
    return `${layer}${piece.Name.slice("cursor".length)}_${surface}`;
}

/**
 * The surfaces a piece draws, in pass order.
 *
 * @category Getter
 * @since 1.0.35
 */
export function SurfacesOf(piece: Piece): Array<Piece.Surface>
{
    return Passes.filter((surface: Piece.Surface): boolean => Object.values(piece.Faces).includes(surface));
}

/**
 * Distance in blocks a player may move from their actor before it is replaced at their feet. The
 * actor otherwise never moves, because a moving actor's camera queries and drawn position disagree
 * between ticks.
 *
 * @category Constant
 * @since 1.0.22
 */
export const AnchorRadius = 16;

/**
 * Largest distance between the actor and anything it draws, in blocks, that the visible bounds cover.
 *
 * @category Constant
 * @since 1.0.21
 */
export const Reach = AnchorRadius + Raycasting.Range + 2;

/**
 * Distance in blocks that the drawn plane sits in front of the hit item, so the item does not hide
 * the cursor.
 *
 * @category Constant
 * @since 1.0.22
 */
const Lift = 0.02;

/**
 * Maximum distance in blocks that the beam extends behind the estimated hand toward the eye,
 * matching the Pointer's default line.
 *
 * @category Constant
 * @since 1.0.33
 */
const BackExtension = 0.4;

/**
 * Formats a constant for MoLang without floating-point noise.
 *
 * @category Converting
 * @since 1.0.21
 */
function Number6(value: number): string
{
    return String(Number(value.toFixed(6)));
}

const Right = Number6(Defaults.HandRight);
const Down = Number6(Defaults.HandDown);
const Forward = Number6(Defaults.HandForward);
const Lateral = Number6(Defaults.HandRight ** 2 + Defaults.HandDown ** 2);
const Pitch = `q.property('${EntityProperty.BeamPlanePitch}')`;
const Yaw = `q.property('${EntityProperty.BeamPlaneYaw}')`;

/**
 * Angular spring tuning. The natural frequency and damping ratio give a quick return with a small
 * overshoot. MaxOffset bounds how far each axis can trail the targeting ray, in degrees.
 *
 * @category Configuration
 * @since 1.0.38
 */
const AimSpring = Object.freeze({ Frequency: 23,
    DampingRatio: 0.78,
    MaxOffset: 5 });

const AimDecayRate = AimSpring.Frequency * AimSpring.DampingRatio;
const AimDampedFrequency = AimSpring.Frequency * Math.sqrt(1 - AimSpring.DampingRatio ** 2);

/**
 * Advances one axis of the damped oscillator for this frame, retaining its angular velocity.
 * Yaw uses the shortest arc so the spring crosses the camera's yaw seam continuously.
 *
 * @category Transforming
 * @since 1.0.38
 */
function SpringAxis(axis: "pitch" | "yaw"): ReadonlyArray<string>
{
    const angle = `v.aim_${axis}`;
    const target = `v.aim_target_${axis}`;
    const velocity = `v.aim_velocity_${axis}`;
    const difference = axis === "yaw" ? `math.min_angle(${angle} - ${target})` : `${angle} - ${target}`;
    const next = `${target} + math.clamp(v.aim_next_offset, -${AimSpring.MaxOffset}, ${AimSpring.MaxOffset})`;
    const bounded = axis === "yaw" ? `math.min_angle(${next})` : `math.clamp(${next}, -90, 90)`;
    return [
        `${target} = q.camera_rotation(${axis === "pitch" ? 0 : 1});`,
        `v.aim_offset = math.clamp(${difference}, -${AimSpring.MaxOffset}, ${AimSpring.MaxOffset});`,
        `v.aim_next_offset = v.aim_decay * (v.aim_offset * v.aim_cos + ` +
            `(${velocity} + ${Number6(AimDecayRate)} * v.aim_offset) * v.aim_sin);`,
        `v.aim_next_velocity = v.aim_decay * (${velocity} * v.aim_cos - ` +
            `(${Number6(AimDecayRate)} * ${velocity} + ${AimSpring.Frequency ** 2} * v.aim_offset) * v.aim_sin);`,
        `${angle} = v.aim_follow ? ${bounded} : ${target};`,
        `${velocity} = v.aim_follow ? v.aim_next_velocity : 0;`
    ];
}

/**
 * A bone channel value: a number or a MoLang expression.
 *
 * @category Model
 * @since 1.0.21
 */
export type Channel = number | string;

export namespace Bone
{
    /**
     * The frame that a bone's rotation is relative to.
     *
     * @category Model
     * @since 1.0.21
     */
    export interface RelativeTo
    {
        readonly rotation: "entity";
    }
}

/**
 * One bone of the beam animation in Bedrock animation units: sixteenths of a block and degrees.
 *
 * @category Model
 * @since 1.0.21
 */
export interface Bone
{
    readonly relative_to?: Bone.RelativeTo;
    readonly position?: readonly [ Channel, Channel, Channel ];
    readonly rotation?: readonly [ Channel, Channel, Channel ];
    readonly scale?: readonly [ Channel, Channel, Channel ];
}

/**
 * The animation's bones, by geometry bone name.
 *
 * The actor stays where it was spawned. Toward turns its -Z axis to the camera, using the same yaw
 * and pitch convention as a vanilla head, and Eye moves to the camera along that axis and takes the
 * spring-smoothed view rotation. In Eye's frame, -X is right, +Y is up and -Z is forward. Beam runs from the
 * estimated hand, extended back toward the eye, to the hit. Cursor sits on a plane lifted from the
 * hit surface and takes that surface's orientation, with its +Z out of the surface toward the viewer.
 * Each piece is a unit cube, centred on its bone in X and Y and reaching one block along +Z, that
 * the animation moves and scales into place.
 *
 * @category Constant
 * @since 1.0.21
 */
const Bones: Readonly<Record<string, Bone> &
Record<"beam" | "beam_tip" | "cursor" | "decoration" | "eye" | "toward", Bone>> = {
    beam: {
        position: [ `-16 * ${Right} * v.beam_reach`, `-16 * ${Down} * v.beam_reach`,
            "-16 * (v.beam_depth + v.beam_back * v.beam_reach)" ],
        rotation: [ `math.asin(-${Down} / v.beam_span)`, `math.atan2(-${Right}, -v.beam_back)`, 0 ],
        scale: [ "v.beam_scale", "v.beam_scale", "v.beam_scale * v.beam_length" ]
    },
    beam_tip: {
        scale: [ "v.beam_tip_scale", "v.beam_tip_scale", "v.beam_tip_scale" ]
    },
    // Turned half a turn from the hit plane's facing, so its +Z, toward which the pieces extrude and
    // their fronts face, points out of the surface toward the viewer.
    cursor: {
        position: [ "16 * v.cursor_x", "16 * v.cursor_y", "-16 * v.cursor_z" ],
        relative_to: { rotation: "entity" },
        rotation: [ "-v.cursor_pitch", "v.cursor_yaw + 180 - q.body_y_rotation", 0 ]
    },
    decoration: {
        position: [ 0, 0, "16 * v.decoration_offset" ]
    },
    eye: {
        position: [ 0, 0, "-16 * q.distance_from_camera" ],
        relative_to: { rotation: "entity" },
        rotation: [ "v.aim_pitch", "v.aim_yaw - q.body_y_rotation", 0 ]
    },
    toward: {
        rotation: [ "q.rotation_to_camera(0)", "q.rotation_to_camera(1) - q.body_y_rotation", 0 ]
    },
    ...Object.fromEntries(CursorLayers.flatMap((layer: CursorLayer) => Pieces.flatMap((piece: Piece) =>
    {
        const bone: Bone = {
            position: [ piece.X === 0 ? 0 : `${16 * piece.X} * v.${layer}_center`,
                piece.Y === 0 ? 0 : `${16 * piece.Y} * v.${layer}_center`, 0 ],
            scale: [ `v.${layer}_${piece.X === 0 ? "span" : "stroke"}`,
                `v.${layer}_${piece.Y === 0 ? "span" : "stroke"}`, `v.${layer}_depth` ]
        };
        return SurfacesOf(piece).map((surface: Piece.Surface): [ string, Bone ] =>
            [ BoneOf(piece, surface, layer), bone ]);
    })))
};

/**
 * Client MoLang that rebuilds the Pointer's default line and the cursor in camera space on every
 * frame: the animation's bones and the variables they read.
 *
 * The server only sends the hit's plane (its facing as a pitch and yaw, and its offset from the
 * actor along that facing) and whether to draw the line and the cursor. The camera, aim and depth
 * come from the client's camera and angular spring.
 *
 * @category Constant
 * @since 1.0.21
 */
export const Molang = Object.freeze({
    Bones: Object.freeze(Bones),
    PreAnimation: Object.freeze([
        `v.pointer_owner = q.property('${EntityProperty.BeamColor}') >= 0;`,
        // Solve the damped spring over the frame interval. Start at the live view when shown and
        // discard stale momentum after a long frame.
        "v.aim_follow = v.aim_ready && v.pointer_owner && q.delta_time <= 0.15;",
        "v.aim_dt = math.clamp(q.delta_time, 0, 0.15);",
        `v.aim_decay = math.exp(-${Number6(AimDecayRate)} * v.aim_dt);`,
        `v.aim_phase = ${Number6(AimDampedFrequency * 180 / Math.PI)} * v.aim_dt;`,
        "v.aim_cos = math.cos(v.aim_phase);",
        `v.aim_sin = math.sin(v.aim_phase) / ${Number6(AimDampedFrequency)};`,
        ...SpringAxis("pitch"),
        ...SpringAxis("yaw"),
        "v.aim_ready = v.pointer_owner;",
        // The camera position is immediate. Both visuals use the same sprung direction in world axes.
        "v.beam_eye = q.distance_from_camera;",
        "v.beam_eye_h = v.beam_eye * math.cos(q.rotation_to_camera(0));",
        "v.beam_eye_x = -v.beam_eye_h * math.sin(q.rotation_to_camera(1));",
        "v.beam_eye_y = -v.beam_eye * math.sin(q.rotation_to_camera(0));",
        "v.beam_eye_z = v.beam_eye_h * math.cos(q.rotation_to_camera(1));",
        "v.beam_aim_h = math.cos(v.aim_pitch);",
        "v.beam_aim_x = -v.beam_aim_h * math.sin(v.aim_yaw);",
        "v.beam_aim_y = -math.sin(v.aim_pitch);",
        "v.beam_aim_z = v.beam_aim_h * math.cos(v.aim_yaw);",
        // The plane's facing, toward the viewer.
        `v.beam_normal_h = math.cos(${Pitch});`,
        `v.beam_normal_x = -v.beam_normal_h * math.sin(${Yaw});`,
        `v.beam_normal_y = -math.sin(${Pitch});`,
        `v.beam_normal_z = v.beam_normal_h * math.cos(${Yaw});`,
        "v.beam_facing = v.beam_normal_x * v.beam_aim_x + v.beam_normal_y * v.beam_aim_y + " +
            "v.beam_normal_z * v.beam_aim_z;",
        `v.beam_gap = q.property('${EntityProperty.BeamPlaneOffset}') - v.beam_normal_x * v.beam_eye_x - ` +
            "v.beam_normal_y * v.beam_eye_y - v.beam_normal_z * v.beam_eye_z;",
        "v.beam_divisor = math.min(v.beam_facing, -0.000001);",
        "v.beam_surface_depth = v.beam_gap / v.beam_divisor;",
        `v.beam_ring_depth = (v.beam_gap + ${Number6(Lift)}) / v.beam_divisor;`,
        "v.beam_hit = v.beam_facing < -0.000001 && v.beam_ring_depth > 0;",
        `v.cursor_wanted = v.pointer_owner && v.beam_hit && q.property('${EntityProperty.BeamRing}') && ` +
            `v.beam_surface_depth <= ${Raycasting.Range};`,
        `v.cursor_press = v.cursor_wanted && q.property('${EntityProperty.BeamPressed}');`,
        "v.cursor_progress = math.clamp(v.cursor_progress + q.delta_time * (v.cursor_press ? " +
            `${1 / Raycasting.Press} : -${1 / Raycasting.Release}), 0, 1);`,
        // The primary cursor uses the first interval and the decoration uses the second. Going
        // backward unwinds the decoration before fading the primary cursor.
        "v.cursor_visibility = v.pointer_owner ? math.clamp(v.cursor_visibility + " +
            `q.delta_time / ${FadeSeconds} * (v.cursor_wanted ? 1 : -1), 0, 2) : 0;`,
        "v.cursor_alpha = math.min(1, v.cursor_visibility);",
        "v.decoration_alpha = math.max(0, v.cursor_visibility - 1);",
        // Reproject the last hit into the current camera frame while the cursor fades.
        "v.cursor_world_x = v.cursor_wanted ? v.beam_eye_x + v.beam_ring_depth * v.beam_aim_x : " +
            "v.cursor_world_x;",
        "v.cursor_world_y = v.cursor_wanted ? v.beam_eye_y + v.beam_ring_depth * v.beam_aim_y : " +
            "v.cursor_world_y;",
        "v.cursor_world_z = v.cursor_wanted ? v.beam_eye_z + v.beam_ring_depth * v.beam_aim_z : " +
            "v.cursor_world_z;",
        `v.cursor_pitch = v.cursor_wanted ? ${Pitch} : v.cursor_pitch;`,
        `v.cursor_yaw = v.cursor_wanted ? ${Yaw} : v.cursor_yaw;`,
        "v.cursor_dx = v.cursor_world_x - v.beam_eye_x;",
        "v.cursor_dy = v.cursor_world_y - v.beam_eye_y;",
        "v.cursor_dz = v.cursor_world_z - v.beam_eye_z;",
        "v.cursor_x = v.cursor_dx * math.cos(v.aim_yaw) + v.cursor_dz * math.sin(v.aim_yaw);",
        "v.cursor_z = v.cursor_dx * v.beam_aim_x + v.cursor_dy * v.beam_aim_y + v.cursor_dz * v.beam_aim_z;",
        "v.cursor_y = v.cursor_dy * v.beam_aim_h + math.sin(v.aim_pitch) * " +
            "(-v.cursor_dx * math.sin(v.aim_yaw) + v.cursor_dz * math.cos(v.aim_yaw));",
        // The displayed opacity eases the fade and is quantized to a level of the textures. At the
        // last level the cursor is fully transparent, so its geometry collapses as well.
        "v.cursor_opacity = v.cursor_alpha * v.cursor_alpha * (3 - 2 * v.cursor_alpha);",
        `v.cursor_level = math.round((1 - v.cursor_opacity) * ${OpacityLevels - 1});`,
        // Constant angular size, shrinking linearly toward the selected size as the press progresses.
        // The pieces' size, stroke and depth follow, so all of them animate together.
        `v.cursor_size = math.max(0, v.cursor_z) / ${ReferenceDepth} * ` +
            `(1 - ${Number6(1 - Raycasting.SelectedRadius)} * v.cursor_progress);`,
        `v.cursor_scale = v.cursor_level < ${OpacityLevels - 1} ? v.cursor_size : 0;`,
        `v.cursor_half = ${Number6(Cursor.HalfSide)} * v.cursor_scale;`,
        `v.cursor_stroke = ${Number6(Cursor.Stroke)} * v.cursor_scale;`,
        `v.cursor_depth = ${Number6(Cursor.Depth)} * v.cursor_scale;`,
        "v.cursor_center = v.cursor_half - v.cursor_stroke / 2;",
        "v.cursor_span = 2 * (v.cursor_half - v.cursor_stroke);",
        "v.decoration_opacity = v.decoration_alpha * v.decoration_alpha * (3 - 2 * v.decoration_alpha);",
        `v.decoration_level = math.round((1 - v.decoration_opacity) * ${OpacityLevels - 1});`,
        `v.decoration_offset = ${Decoration.StartOffset} + ` +
            `${Number6(Decoration.EndOffset - Decoration.StartOffset)} * v.decoration_opacity;`,
        `v.decoration_scale = v.decoration_level < ${OpacityLevels - 1} ? v.cursor_size : 0;`,
        `v.decoration_half = ${Cursor.HalfSide} * v.decoration_scale * ` +
            `(1 + ${Number6((Decoration.SizeRatio - 1) / 2)} * (1 + v.decoration_opacity));`,
        `v.decoration_stroke = ${Number6(Cursor.Stroke * Decoration.StrokeRatio)} * v.decoration_scale;`,
        `v.decoration_depth = ${Cursor.Depth} * v.decoration_scale;`,
        "v.decoration_center = v.decoration_half - v.decoration_stroke / 2;",
        "v.decoration_span = 2 * (v.decoration_half - v.decoration_stroke);",
        // Keep the last hit's depth, so the beam can fade out along the aim once the ray leaves the
        // surface.
        `v.beam_wanted = v.pointer_owner && v.beam_hit && q.property('${EntityProperty.BeamLine}');`,
        "v.beam_depth = v.beam_wanted ? v.beam_ring_depth : v.beam_depth;",
        `v.beam_back = ${Forward} - v.beam_depth;`,
        `v.beam_span = math.sqrt(${Lateral} + v.beam_back * v.beam_back);`,
        // Like the Pointer's default line: from the hand, extended back toward the eye no further
        // than the eye's closest point, to the hit.
        `v.beam_extension = math.clamp((-${Lateral} - ${Forward} * v.beam_back) / v.beam_span, 0, ` +
            `${BackExtension});`,
        "v.beam_reach = 1 + v.beam_extension / v.beam_span;",
        "v.beam_length = v.beam_span + v.beam_extension;",
        "v.beam_alpha = v.pointer_owner ? math.clamp(v.beam_alpha + " +
            `q.delta_time / ${FadeSeconds} * (v.beam_wanted ? 1 : -1), 0, 1) : 0;`,
        "v.beam_opacity = v.beam_alpha * v.beam_alpha * (3 - 2 * v.beam_alpha) * " +
            `math.min(1, v.beam_length / ${Raycasting.BeamFadeLength});`,
        `v.beam_level = math.round((1 - v.beam_opacity) * ${OpacityLevels - 1});`,
        // The opaque end fades separately as a nearby hit brings it into view.
        `v.beam_tip_proximity = math.clamp((v.beam_depth - ${TipFade.HiddenAt}) / ` +
            `${Number6(TipFade.VisibleAt - TipFade.HiddenAt)}, 0, 1);`,
        "v.beam_tip_opacity = v.beam_opacity * v.beam_tip_proximity * v.beam_tip_proximity * " +
            "(3 - 2 * v.beam_tip_proximity);",
        `v.beam_tip_level = math.round((1 - v.beam_tip_opacity) * ${OpacityLevels - 1});`,
        // Collapse fully transparent geometry.
        `v.beam_tip_scale = v.beam_tip_level < ${OpacityLevels - 1} ? 1 : 0;`,
        `v.beam_scale = v.beam_level < ${OpacityLevels - 1} ? 1 : 0;`
    ])
});

/**
 * Index of the palette color nearest to a pointer color.
 *
 * @category Converting
 * @since 1.0.21
 */
export function ColorIndex(color: Rgba): number
{
    let best = 0;
    let bestDistance = Infinity;
    for (const [ index, hex ] of Palette.entries())
    {
        const [ red, green, blue ] = [ 1, 3, 5 ].map((offset: number): number =>
            parseInt(hex.slice(offset, offset + 2), 16) / 255);
        const distance = (red - color.red) ** 2 + (green - color.green) ** 2 + (blue - color.blue) ** 2;
        if (distance < bestDistance)
        {
            best = index;
            bestDistance = distance;
        }
    }

    return best;
}

/**
 * The property values that place a hit's plane relative to an actor.
 *
 * @category Model
 * @since 1.0.22
 */
export interface Plane
{
    readonly Pitch: number;
    readonly Yaw: number;
    readonly Offset: number;
}

/**
 * The painted hit surface's plane relative to the actor's anchor, facing the View's visible side.
 *
 * @category Geometry
 * @since 1.0.22
 */
export function PlaneOf(hit: Pick<Hit, "Item" | "Part" | "Position" | "View">, anchor: Vector3): Plane
{
    const origin = Layout.Project(hit.View, { X: 0,
        Y: 0 });
    const ahead = Layout.Project(hit.View, { X: 0,
        Y: 0 }, 1);
    const raw = { x: ahead.x - origin.x,
        y: ahead.y - origin.y,
        z: ahead.z - origin.z };
    const length = Math.hypot(raw.x, raw.y, raw.z);
    const normal = { x: raw.x / length,
        y: raw.y / length,
        z: raw.z / length };
    const depth = (hit.Part === "track" ? hit.Item.Scrollbar?.Depth : undefined) ?? hit.Item.Depth;
    const offset = normal.x * (hit.Position.x - anchor.x) + normal.y * (hit.Position.y - anchor.y) +
        normal.z * (hit.Position.z - anchor.z) + depth;
    return { Offset: offset,
        Pitch: Math.asin(-normal.y) * 180 / Math.PI,
        Yaw: Math.atan2(-normal.x, normal.z) * 180 / Math.PI };
}

/**
 * The color a pointer state shows: its line's color, or the default color when the line is not drawn.
 *
 * @category Getter
 * @since 1.0.22
 */
function ColorOf(state: State): Rgba
{
    return state.Line?.Color ?? Tint(DefaultColor(state.Eligible, state.Input));
}

/**
 * A player's actor and the values last sent for it.
 *
 * @category Model
 * @since 1.0.21
 */
interface Placement
{
    readonly Actor: Entity;
    readonly Anchor: Vector3;
    readonly Sent: Map<string, boolean | number>;
}

/**
 * Per-player beam actors.
 *
 * @category Interface
 * @since 1.0.21
 */
export interface Beams
{
    /** Shows each player's line and ring through their own actor, or hides them. */
    Sync(players: Iterable<Player>, states: ReadonlyMap<string, State>,
        router: Pick<Router, "Gesture" | "IsActionable" | "Registered">): void;
    /** Removes a departed player's actor. */
    Remove(playerId: string): void;
}

/**
 * Creates the actors lazily. Each dimension's saved actors are removed before its first spawn. Shown
 * reports whether a player wants their pointer drawn. Failures are reported per player, and the
 * other players continue.
 *
 * @category Factory
 * @since 1.0.21
 */
export function Create(shown: (player: Player) => boolean, report: (error: unknown) => void): Beams
{
    const placements = new Map<string, Placement>();
    const swept = new Set<string>();
    const remove = (placement: Placement | undefined): void =>
    {
        if (placement?.Actor.isValid)
        {
            placement.Actor.remove();
        }
    };

    const spawn = (dimension: Dimension, anchor: Vector3): Placement =>
    {
        if (!swept.has(dimension.id))
        {
            swept.add(dimension.id);
            for (const old of dimension.getEntities({ type: BeamEntity }))
            {
                old.remove();
            }
        }

        const actor = dimension.spawnEntity(BeamEntity, anchor);
        actor.setRotation({ x: 0,
            y: 0 });
        return { Actor: actor,
            Anchor: anchor,
            Sent: new Map() };
    };

    const send = (placement: Placement, key: string, value: boolean | number, owner?: Player): void =>
    {
        if (placement.Sent.get(key) !== value)
        {
            if (owner)
            {
                owner.setPropertyOverrideForEntity(placement.Actor, key, value);
            }
            else
            {
                placement.Actor.setProperty(key, value);
            }

            placement.Sent.set(key, value);
        }
    };

    return {
        Remove: (playerId: string): void =>
        {
            remove(placements.get(playerId));
            placements.delete(playerId);
        },
        Sync: (players: Iterable<Player>, states: ReadonlyMap<string, State>,
            router: Pick<Router, "Gesture" | "IsActionable" | "Registered">): void =>
        {
            for (const player of players)
            {
                try
                {
                    const state = states.get(player.id);
                    let placement = placements.get(player.id);
                    if (!shown(player) || !state?.Eligible || !router.IsActionable(player.id))
                    {
                        if (placement?.Actor.isValid && placement.Actor.dimension.id === player.dimension.id)
                        {
                            send(placement, EntityProperty.BeamRing, false, player);
                            send(placement, EntityProperty.BeamLine, false, player);
                            send(placement, EntityProperty.BeamPressed, false, player);
                            // Keep the private palette override so the client can finish fading out.
                        }

                        continue;
                    }

                    const feet = player.location;
                    if (!placement?.Actor.isValid || placement.Actor.dimension.id !== player.dimension.id ||
                        Math.hypot(feet.x - placement.Anchor.x, feet.y - placement.Anchor.y,
                            feet.z - placement.Anchor.z) > AnchorRadius)
                    {
                        remove(placement);
                        placement = spawn(player.dimension, { x: feet.x,
                            y: feet.y,
                            z: feet.z });
                        placements.set(player.id, placement);
                    }

                    const plane = PlaneOf(state.Hit, placement.Anchor);
                    send(placement, EntityProperty.BeamPlanePitch, plane.Pitch);
                    send(placement, EntityProperty.BeamPlaneYaw, plane.Yaw);
                    send(placement, EntityProperty.BeamPlaneOffset, plane.Offset);
                    send(placement, EntityProperty.BeamLine, state.Line !== undefined, player);
                    send(placement, EntityProperty.BeamRing, true, player);
                    const held = router.Gesture(player.id);
                    const tap = state.Input.Use && !router.Registered(state.Input.HeldItem);
                    const pressed = tap || (held?.Source === state.Hit.Source &&
                        held.TargetId === state.Hit.Control?.Id && held.Part === state.Hit.Part);
                    send(placement, EntityProperty.BeamPressed, pressed, player);
                    send(placement, EntityProperty.BeamColor, ColorIndex(ColorOf(state)), player);
                }
                catch (error)
                {
                    report(error);
                }
            }
        }
    };
}
