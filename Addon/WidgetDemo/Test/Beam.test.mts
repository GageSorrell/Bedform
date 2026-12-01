/**
 * Verifies the pointer beam's palette and evaluates its client MoLang pose without a client.
 *
 * @module @sorrell/widget-demo/Test/Beam.test
 *
 * @file      Beam.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Beam from "../Script/Beam.ts";
import type * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.ts";
import {
    DefaultColors, EstimateHand, type Hit, Raycasting
} from "../../../Package/Bedform/Source/Spatial/Pointer.ts";
import { DeniedColors } from "../Script/App.ts";
import { EntityProperty } from "../Script/Keys.ts";
import { Tint } from "../../../Package/Bedform/Source/Canvas/Surface.ts";
import assert from "node:assert/strict";
import test from "node:test";

type Vector = readonly [ number, number, number ];
type Script = (v: Record<string, number>, q: Queries, math: typeof MolangMath) => unknown;
type Matrix = readonly [ Vector, Vector, Vector ];

const Radians = Math.PI / 180;
const Degrees = 180 / Math.PI;

/**
 * The MoLang math functions the beam uses, in degrees.
 *
 * @category Constant
 * @since 1.0.21
 */
const MolangMath = Object.freeze({
    asin: (value: number): number => Math.asin(value) * Degrees,
    atan2: (y: number, x: number): number => Math.atan2(y, x) * Degrees,
    clamp: (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value)),
    cos: (value: number): number => Math.cos(value * Radians),
    exp: Math.exp,
    floor: Math.floor,
    max: Math.max,
    min: Math.min,
    min_angle: (value: number): number => value - 360 * Math.floor((value + 180) / 360),
    round: Math.round,
    sin: (value: number): number => Math.sin(value * Radians),
    sqrt: Math.sqrt
});

/**
 * The actor queries the beam reads.
 *
 * @category Model
 * @since 1.0.21
 */
interface Queries
{
    readonly distance_from_camera: number;
    readonly body_y_rotation: number;
    readonly delta_time: number;
    rotation_to_camera(axis: number): number;
    camera_rotation(axis: number): number;
    property(name: string): number;
}

/**
 * Runs MoLang statements; the beam's MoLang is also valid JavaScript.
 *
 * @category Converting
 * @since 1.0.21
 */
function Run(code: string, variables: Record<string, number>, query: Queries): unknown
{
    return (new Function("v", "q", "math", code) as Script)(variables, query, MolangMath);
}

/**
 * Evaluates a MoLang channel.
 *
 * @category Converting
 * @since 1.0.21
 */
function Evaluate(channel: Beam.Channel, variables: Record<string, number>, query: Queries): number
{
    return typeof channel === "number" ? channel : Number(Run(`return (${channel});`, variables, query));
}

const Add = (a: Vector, b: Vector, scale: number = 1): Vector => [ a[0] + b[0] * scale,
    a[1] + b[1] * scale, a[2] + b[2] * scale ];
const Dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const Length = (a: Vector): number => Math.sqrt(Dot(a, a));
const Apply = (m: Matrix, v: Vector): Vector => [ Dot(m[0], v), Dot(m[1], v), Dot(m[2], v) ];
const Cell = (a: Matrix, b: Matrix, row: number, column: number): number =>
    a[row][0] * b[0][column] + a[row][1] * b[1][column] + a[row][2] * b[2][column];
const Transpose = (m: Matrix): Matrix => [ 0, 1, 2 ].map((row: number): Vector =>
    [ m[0][row], m[1][row], m[2][row] ]) as unknown as Matrix;
const Multiply = (a: Matrix, b: Matrix): Matrix => [ 0, 1, 2 ].map((row: number): Vector =>
    [ 0, 1, 2 ].map((column: number): number => Cell(a, b, row, column)) as unknown as Vector) as
    unknown as Matrix;

/**
 * Right-handed rotation about one axis, in degrees.
 *
 * @category Geometry
 * @since 1.0.21
 */
function Axis(axis: 0 | 1 | 2, degrees: number): Matrix
{
    const c = Math.cos(degrees * Radians);
    const s = Math.sin(degrees * Radians);
    return axis === 0
        ? [ [ 1, 0, 0 ], [ 0, c, -s ], [ 0, s, c ] ]
        : axis === 1
            ? [ [ c, 0, s ], [ 0, 1, 0 ], [ -s, 0, c ] ]
            : [ [ c, -s, 0 ], [ s, c, 0 ], [ 0, 0, 1 ] ];
}

/**
 * A bone rotation in the rig frame. Authored X is mirrored there, so X and Y turn the opposite way,
 * applied X first, then Y, then Z (Cinnabar's quat_from_euler([-x, -y, z])).
 *
 * @category Geometry
 * @since 1.0.21
 */
function Rotation([ x, y, z ]: Vector): Matrix
{
    return Multiply(Axis(2, z), Multiply(Axis(1, -y), Axis(0, -x)));
}

/**
 * An authored position in sixteenths of a block, in the rig frame's blocks.
 *
 * @category Geometry
 * @since 1.0.21
 */
function RigPosition([ x, y, z ]: Vector): Vector
{
    return [ -x / 16, y / 16, z / 16 ];
}

/**
 * The world offset of a rig-frame point for an actor whose body faces the given yaw. Yaw 0 faces
 * south (+Z), where the rig's front (-Z) and right (+X) become +Z and -X.
 *
 * @category Geometry
 * @since 1.0.21
 */
function World(rig: Vector, bodyYaw: number): Vector
{
    return Apply(Axis(1, -bodyYaw), [ -rig[0], rig[1], -rig[2] ]);
}

/**
 * A Minecraft view direction: pitch is positive downward and yaw 0 faces south.
 *
 * @category Geometry
 * @since 1.0.21
 */
function Direction(pitch: number, yaw: number): Vector
{
    const horizontal = Math.cos(pitch * Radians);
    return [ -horizontal * Math.sin(yaw * Radians), -Math.sin(pitch * Radians),
        horizontal * Math.cos(yaw * Radians) ];
}

/**
 * What the server sends and what the client sees: the camera relative to the actor, the view, the
 * hit's plane and the owner's switches.
 *
 * @category Model
 * @since 1.0.22
 */
interface Scene
{
    readonly Camera: Vector;
    readonly Pitch: number;
    readonly Yaw: number;
    readonly Plane: Beam.Plane;
    readonly Line?: boolean;
    readonly Ring?: boolean;
    readonly Pressed?: boolean;
    readonly Time?: number;
    readonly BodyYaw?: number;
}

/**
 * A cursor piece's box in the cursor bone's authored frame, in blocks.
 *
 * @category Model
 * @since 1.0.34
 */
interface Box
{
    readonly Piece: Beam.Piece;
    readonly Min: Vector;
    readonly Max: Vector;
}

/**
 * Where the bones put the beam and the cursor, in world offsets from the actor, the world direction
 * of the cursor's +Z, and the cursor's pieces and the camera in the cursor bone's authored frame.
 *
 * @category Model
 * @since 1.0.22
 */
interface Posed
{
    readonly Start: Vector;
    readonly End: Vector;
    readonly BeamScale: Vector;
    readonly CursorCenter: Vector;
    readonly Pieces: ReadonlyArray<Box>;
    readonly Camera: Vector;
    readonly Facing: Vector;
    readonly Variables: Record<string, number>;
}

/**
 * Evaluates the pre-animation scripts and composes the bones for a scene.
 *
 * @category Geometry
 * @since 1.0.21
 */
function Pose(scene: Scene, variables: Record<string, number> = {}): Posed
{
    const bodyYaw = scene.BodyYaw ?? 0;
    const distance = Length(scene.Camera);
    const toCamera = [ Math.asin(-scene.Camera[1] / distance) * Degrees,
        Math.atan2(-scene.Camera[0], scene.Camera[2]) * Degrees ];
    const properties: Record<string, number> = {
        [EntityProperty.BeamColor]: 0,
        [EntityProperty.BeamPressed]: scene.Pressed ? 1 : 0,
        [EntityProperty.BeamLine]: scene.Line === false ? 0 : 1,
        [EntityProperty.BeamRing]: scene.Ring === false ? 0 : 1,
        [EntityProperty.BeamPlaneOffset]: scene.Plane.Offset,
        [EntityProperty.BeamPlanePitch]: scene.Plane.Pitch,
        [EntityProperty.BeamPlaneYaw]: scene.Plane.Yaw
    };
    const query: Queries = { body_y_rotation: bodyYaw,
        camera_rotation: (axis: number): number => (axis === 0 ? scene.Pitch : scene.Yaw),
        delta_time: scene.Time ?? 0.3,
        distance_from_camera: distance,
        property: (name: string): number => properties[name],
        rotation_to_camera: (axis: number): number => toCamera[axis] };
    const client = new Proxy(variables, {
        get: (target: Record<string, number>, key: string): number => target[key] ?? 0
    });
    for (const statement of Beam.Molang.PreAnimation)
    {
        Run(statement, client, query);
    }

    const channels = (values: ReadonlyArray<Beam.Channel> | undefined, fallback: number): Vector =>
        [ 0, 1, 2 ].map((axis: number): number =>
            (values ? Evaluate(values[axis], variables, query) : fallback)) as unknown as Vector;
    const { beam, cursor, eye, toward } = Beam.Molang.Bones;
    assert.deepEqual(eye.relative_to, { rotation: "entity" });
    const towardRotation = Rotation(channels(toward.rotation, 0));
    const eyePosition = Apply(towardRotation, RigPosition(channels(eye.position, 0)));
    // An entity-relative rotation keeps the parent's translation but not its basis.
    const eyeRotation = Rotation(channels(eye.rotation, 0));
    const beamPosition = Add(eyePosition, Apply(eyeRotation, RigPosition(channels(beam.position, 0))));
    const beamRotation = Multiply(eyeRotation, Rotation(channels(beam.rotation, 0)));
    const beamScale = channels(beam.scale, 1);
    const end = Add(beamPosition, Apply(beamRotation, [ 0, 0, -beamScale[2] ]));
    const cursorAuthored = channels(cursor.position, 0);
    const cursorPosition = Add(eyePosition, Apply(eyeRotation, RigPosition(cursorAuthored)));
    assert.deepEqual(cursor.relative_to, { rotation: "entity" });
    const cursorRotation = Rotation(channels(cursor.rotation, 0));
    // The eye bone sits at the camera. Rig and authored frames differ only in the sign of X.
    const camera = Apply(Transpose(cursorRotation), Add(eyePosition, cursorPosition, -1));
    // Authored positions are in sixteenths; each piece is a unit cube centred in X and Y that reaches
    // one block along +Z, out of the surface.
    const pieces = Beam.Pieces.map((piece: Beam.Piece): Box =>
    {
        const bone = Beam.Molang.Bones[Beam.BoneOf(piece, "front")];
        for (const surface of Beam.SurfacesOf(piece))
        {
            assert.equal(Beam.Molang.Bones[Beam.BoneOf(piece, surface)], bone);
        }

        const center = channels(bone.position, 0).map((value: number): number => value / 16);
        const size = channels(bone.scale, 1);
        return { Max: [ center[0] + size[0] / 2, center[1] + size[1] / 2, size[2] ],
            Min: [ center[0] - size[0] / 2, center[1] - size[1] / 2, 0 ],
            Piece: piece };
    });
    return { BeamScale: beamScale,
        Camera: [ -camera[0], camera[1], camera[2] ],
        CursorCenter: World(cursorPosition, bodyYaw),
        End: World(end, bodyYaw),
        Facing: World(Apply(cursorRotation, [ 0, 0, 1 ]), bodyYaw),
        Pieces: pieces,
        Start: World(beamPosition, bodyYaw),
        Variables: variables };
}

/**
 * Expected lifted hit and the line from the estimated hand, extended back toward the eye, to that hit.
 *
 * @category Geometry
 * @since 1.0.21
 */
function Expected(scene: Scene): { Start: Vector;
    End: Vector;
    Depth: number;
    Hit: Vector }
{
    const aim = Direction(scene.Pitch, scene.Yaw);
    const normal = Direction(scene.Plane.Pitch, scene.Plane.Yaw);
    const depth = (scene.Plane.Offset - Dot(normal, scene.Camera)) / Dot(normal, aim);
    const end = Add(scene.Camera, aim, depth + 0.02 / Dot(normal, aim));
    const native = EstimateHand({ Direction: { x: aim[0],
        y: aim[1],
        z: aim[2] },
    Origin: { x: scene.Camera[0],
        y: scene.Camera[1],
        z: scene.Camera[2] } });
    const hand: Vector = [ native.x, native.y, native.z ];
    const back = Add(hand, end, -1);
    const backward: Vector = [ back[0] / Length(back), back[1] / Length(back), back[2] / Length(back) ];
    const extension = Math.max(0, Math.min(0.4, Dot(Add(scene.Camera, hand, -1), backward)));
    return { Depth: depth,
        End: end,
        Hit: end,
        Start: Add(hand, backward, extension) };
}

/**
 * Asserts two points agree to a micrometre.
 *
 * @category Assertion
 * @since 1.0.21
 */
function Near(actual: Vector, expected: Vector, message: string): void
{
    assert.ok(Length(Add(actual, expected, -1)) < 1e-6,
        `${message}: ${actual.join(", ")} != ${expected.join(", ")}`);
}

// A north-facing panel 3 blocks south of the actor, and a tilted plane facing north-east and up.
const North: Beam.Plane = { Offset: -3,
    Pitch: 0,
    Yaw: 180 };
const Tilted: Beam.Plane = { Offset: 1.5,
    Pitch: -25,
    Yaw: -130 };

test("the palette covers every pointer color once and maps tints to their own index", () =>
{
    const colors = [ ...Object.values(DefaultColors), ...Object.values(DeniedColors) ];
    assert.deepEqual([ ...Beam.Palette ].sort(), [ ...new Set(colors) ].sort());
    for (const [ index, hex ] of Beam.Palette.entries())
    {
        assert.equal(Beam.ColorIndex(Tint(hex)), index);
    }

    assert.equal(Beam.ColorIndex(Tint("#FE5656")), Beam.Palette.indexOf(DeniedColors.access));
    assert.equal(Beam.Hidden, -1);
});

test("the beam runs from behind the estimated hand to the hit", () =>
{
    const scenes: ReadonlyArray<Scene> = [
        { Camera: [ 0, 1.6, 0 ],
            Pitch: 0,
            Plane: North,
            Yaw: 0 },
        { Camera: [ 0.5, 1.6, 1 ],
            Pitch: 20,
            Plane: North,
            Yaw: -15 },
        { Camera: [ -4, 2, -4 ],
            Pitch: -10,
            Plane: North,
            Yaw: 30 },
        { Camera: [ 6, 3, -4 ],
            Pitch: 25,
            Plane: Tilted,
            Yaw: 50 },
        { Camera: [ 3, 0.5, -2 ],
            Pitch: 5,
            Plane: Tilted,
            Yaw: 75 },
        // A plane closer than the hand still draws back toward the hand.
        { Camera: [ 0, 1.6, 2.8 ],
            Pitch: 0,
            Plane: North,
            Yaw: 0 }
    ];
    for (const scene of scenes)
    {
        const actual = Pose(scene);
        const expected = Expected(scene);
        const label = `${scene.Camera.join(",")} at ${scene.Pitch}/${scene.Yaw}`;
        assert.ok(expected.Depth > 0, label);
        Near(actual.Start, expected.Start, `start for ${label}`);
        Near(actual.End, expected.End, `end for ${label}`);
    }
});

test("the beam hides just its player-side tip near a widget", () =>
{
    const scene: Scene = { Camera: [ 0, 1.6, 2.8 ],
        Pitch: 0,
        Plane: North,
        Yaw: 0 };
    const near = Pose(scene).Variables;
    const transition = Pose({ ...scene,
        Camera: [ 0, 1.6, 2.1 ] }).Variables;
    const far = Pose({ ...scene,
        Camera: [ 0, 1.6, 0 ] }).Variables;
    assert.equal(near.beam_tip_scale, 0);
    assert.equal(near.beam_scale, 1);
    assert.ok(transition.beam_tip_opacity > 0 && transition.beam_tip_opacity < transition.beam_opacity);
    assert.equal(far.beam_tip_level, far.beam_level);
});

/**
 * The cursor's half side, stroke and depth divided by the camera's depth to the hit.
 *
 * @category Geometry
 * @since 1.0.34
 */
function Angular(posed: Posed, depth: number): Vector
{
    const v = posed.Variables;
    return [ v.cursor_half / depth, v.cursor_stroke / depth, v.cursor_depth / depth ];
}

test("the cursor keeps its angular size and shrinks to the selected size over a press", () =>
{
    const scene: Scene = { Camera: [ 0, 1.6, 1 ],
        Pitch: 10,
        Plane: North,
        Yaw: 20 };
    const expected = Expected(scene);
    const depth = Length(Add(expected.Hit, scene.Camera, -1));
    const nominal: Vector = [ Beam.Cursor.HalfSide / Beam.ReferenceDepth,
        Beam.Cursor.Stroke / Beam.ReferenceDepth, Beam.Cursor.Depth / Beam.ReferenceDepth ];
    const initial = Pose(scene);
    Near(initial.CursorCenter, expected.Hit, "cursor center");
    Near(Angular(initial, depth), nominal, "hovering size");
    const v = initial.Variables;
    assert.equal(v.cursor_alpha, 1);
    const sizes: Array<number> = [];
    for (let step = 0; step < 4; step++)
    {
        sizes.push(Angular(Pose({ ...scene,
            Pressed: true,
            Time: Raycasting.Press / 4 }, v), depth)[0] / nominal[0]);
    }

    // Size, stroke and depth shrink together, linearly in the press, to the selected size.
    assert.deepEqual(sizes.map((size: number): number => Number(size.toFixed(6))),
        [ 1, 2, 3, 4 ].map((step: number): number =>
            Number((1 - (1 - Raycasting.SelectedRadius) * step / 4).toFixed(6))));
    Near(Angular(Pose({ ...scene,
        Pressed: true,
        Time: 0 }, v), depth).map((value: number): number => value / Raycasting.SelectedRadius) as
        unknown as Vector, nominal, "selected proportions");
    Pose({ ...scene,
        Time: Raycasting.Release / 2 }, v);
    assert.ok(Math.abs(v.cursor_progress - 0.5) < 1e-9);
});

/**
 * A drawn face: the axis it is perpendicular to, its coordinate on that axis and the sign of its
 * outward normal along it.
 *
 * @category Model
 * @since 1.0.34
 */
interface Face
{
    readonly Surface: Beam.Piece.Surface;
    readonly Axis: 0 | 1 | 2;
    readonly At: number;
    readonly Normal: number;
}

/**
 * The faces of a piece that bound the cursor, in the cursor bone's authored frame, where south
 * faces +Z, west +X and east -X.
 *
 * @category Geometry
 * @since 1.0.34
 */
function FacesOf(box: Box): Array<Face>
{
    const faces: Record<Beam.Piece.Face, [ 0 | 1 | 2, number, number ]> = { down: [ 1, box.Min[1], -1 ],
        east: [ 0, box.Min[0], -1 ],
        south: [ 2, box.Max[2], 1 ],
        up: [ 1, box.Max[1], 1 ],
        west: [ 0, box.Max[0], 1 ] };
    return Object.entries(box.Piece.Faces).map(([ face, surface ]: [ string, Beam.Piece.Surface ]): Face =>
    {
        const [ axis, at, normal ] = faces[face as Beam.Piece.Face];
        return { At: at,
            Axis: axis,
            Normal: normal,
            Surface: surface };
    });
}

/**
 * Casts rays from the camera through the cursor to its surface and asserts that each passes through
 * at most one drawn face. Only faces that face the camera draw, one surface per pass in pass order,
 * and each pass draws only where no earlier pass did. Head-on, it also asserts that exactly the fronts
 * and the faces inside the hole face the camera. Returns how many rays show a face inside the hole.
 *
 * @category Assertion
 * @since 1.0.35
 */
function AssertSingleCrossings(posed: Posed, headOn: boolean): number
{
    const camera = posed.Camera;
    const half = posed.Variables.cursor_half;
    let insideHits = 0;
    const steps = 80;
    for (let i = 0; i <= steps; i++)
    {
        for (let j = 0; j <= steps; j++)
        {
            // A ray from the camera to a point on the hit plane, past the cursor's edge.
            const target: Vector = [ 1.3 * half * (2 * i / steps - 1), 1.3 * half * (2 * j / steps - 1), 0 ];
            const ray = Add(target, camera, -1);
            const crossed: Record<Beam.Piece.Surface, number> = { front: 0,
                inner: 0,
                outer: 0 };
            const nearest: Record<Beam.Piece.Surface, number> = { front: Infinity,
                inner: Infinity,
                outer: Infinity };
            for (const box of posed.Pieces)
            {
                for (const face of FacesOf(box))
                {
                    const facing = face.Normal * (camera[face.Axis] - face.At) > 0;
                    if (headOn)
                    {
                        assert.equal(facing, face.Surface !== "outer", `${box.Piece.Name} ${face.Surface}`);
                    }

                    const t = (face.At - camera[face.Axis]) / ray[face.Axis];
                    if (!facing || !Number.isFinite(t) || t <= 0 || t > 1)
                    {
                        continue;
                    }

                    const point = Add(camera, ray, t);
                    const within = [ 0, 1, 2 ].every((axis: number): boolean => axis === face.Axis ||
                        (point[axis] > box.Min[axis] + 1e-9 && point[axis] < box.Max[axis] - 1e-9));
                    if (within)
                    {
                        crossed[face.Surface]++;
                        nearest[face.Surface] = Math.min(nearest[face.Surface], t);
                    }
                }
            }

            const pass = Beam.Passes.find((surface: Beam.Piece.Surface): boolean => crossed[surface] > 0);
            const drawn = pass ? crossed[pass] : 0;
            // The pass that draws is the face nearest the camera along the ray.
            assert.ok(!pass || nearest[pass] <= Math.min(...Object.values(nearest)) + 1e-12,
                `ray to ${target.join(", ")} shows a farther face`);
            assert.ok(drawn <= 1, `ray to ${target.join(", ")} shows ${drawn} faces`);
            insideHits += pass === "inner" ? 1 : 0;
        }
    }

    return insideHits;
}

test("the cursor's pieces tile a hollow square whose camera-facing faces never overlap", () =>
{
    // Looking straight at the panel.
    const posed = Pose({ Camera: [ 0, 1.6, 1 ],
        Pitch: 0,
        Plane: North,
        Yaw: 0 });
    const { cursor_depth: depth, cursor_half: half, cursor_stroke: stroke } = posed.Variables;
    const inner = half - stroke;
    assert.equal(posed.Pieces.length, 8);
    let area = 0;
    for (const [ index, box ] of posed.Pieces.entries())
    {
        assert.ok(box.Min[0] >= -half - 1e-9 && box.Max[0] <= half + 1e-9, box.Piece.Name);
        assert.ok(box.Min[1] >= -half - 1e-9 && box.Max[1] <= half + 1e-9, box.Piece.Name);
        assert.ok(Math.abs(box.Max[2] - depth) < 1e-9 && box.Min[2] === 0, box.Piece.Name);
        area += (box.Max[0] - box.Min[0]) * (box.Max[1] - box.Min[1]);
        for (const other of posed.Pieces.slice(index + 1))
        {
            const span = (axis: 0 | 1): number => Math.max(0,
                Math.min(box.Max[axis], other.Max[axis]) - Math.max(box.Min[axis], other.Min[axis]));
            const overlap = span(0) * span(1);
            assert.ok(overlap < 1e-12, `${box.Piece.Name} overlaps ${other.Piece.Name}`);
        }
    }

    assert.ok(Math.abs(area - (4 * half * half - 4 * inner * inner)) < 1e-12, "frame area");
    const camera = posed.Camera;
    assert.ok(Math.hypot(camera[0], camera[1]) < 1e-9 && camera[2] > depth);
    AssertSingleCrossings(posed, true);
});

test("the cursor lies in the hit surface and extrudes out of it toward the viewer", () =>
{
    const scenes: ReadonlyArray<Scene> = [
        { Camera: [ 0.5, 1.6, 1 ],
            Pitch: 10,
            Plane: North,
            Yaw: 20 },
        { Camera: [ 6, 3, -4 ],
            Pitch: 25,
            Plane: Tilted,
            Yaw: 50 },
        { BodyYaw: -120,
            Camera: [ 3, 0.5, -2 ],
            Pitch: 5,
            Plane: Tilted,
            Yaw: 75 },
        // 55 degrees off the panel's normal.
        { Camera: [ 0, 1.6, 1 ],
            Pitch: 0,
            Plane: North,
            Yaw: 55 }
    ];
    for (const scene of scenes)
    {
        const posed = Pose(scene);
        const label = `${scene.Camera.join(",")} at ${scene.Pitch}/${scene.Yaw}`;
        Near(posed.Facing, Direction(scene.Plane.Pitch, scene.Plane.Yaw), `facing for ${label}`);
        Near(posed.CursorCenter, Expected(scene).Hit, `center for ${label}`);
        assert.ok(posed.Camera[2] > posed.Variables.cursor_depth, `viewer in front for ${label}`);
        const shown = AssertSingleCrossings(posed, false);
        // Viewed off the normal, the depth shows inside the hole.
        const oblique = Math.hypot(posed.Camera[0], posed.Camera[1]) > 0.1 * posed.Camera[2];
        assert.ok(!oblique || shown > 0, `faces inside the hole show for ${label}`);
    }
});

test("the cursor stays at its last hit while the decoration and cursor fade out in order", () =>
{
    const scene: Scene = { Camera: [ 0, 1.6, -1 ],
        Pitch: 0,
        Plane: North,
        Yaw: 0 };
    const { Variables: v, CursorCenter } = Pose(scene);
    assert.equal(v.beam_opacity, 1);
    const away: Scene = { ...scene,
        Camera: [ 0.25, 1.5, -1 ],
        Line: false,
        Pitch: 10,
        Ring: false,
        Time: Beam.FadeSeconds * 1.5,
        Yaw: 20 };
    const faded = Pose(away, v);
    assert.equal(v.beam_opacity, 0);
    assert.equal(v.decoration_alpha, 0);
    assert.equal(v.cursor_alpha, 0.5);
    Near(faded.CursorCenter, CursorCenter, "fading cursor remains at its last hit");
    Pose(away, v);
    assert.equal(v.cursor_alpha, 0);
    // The cursor is limited to its range, but the beam still reaches a farther hit.
    const far = Pose({ ...scene,
        Plane: { ...North,
            Offset: -(Raycasting.Range + 2) } }).Variables;
    assert.equal(far.cursor_alpha, 0);
    assert.equal(far.beam_opacity, 1);
});

test("the beam and both cursor layers fade through opacity levels and vanish when transparent", () =>
{
    const last = Beam.OpacityLevels - 1;
    const scene: Scene = { Camera: [ 0, 1.6, -1 ],
        Pitch: 0,
        Plane: North,
        Time: 0,
        Yaw: 0 };
    const v: Record<string, number> = {};
    const step = (from: Scene, time: number): Posed => Pose({ ...from,
        Time: time }, v);

    // Hidden before the first frame.
    let posed = step(scene, 0);
    assert.equal(v.cursor_level, last);
    assert.equal(v.beam_level, last);
    assert.equal(v.cursor_half, 0, "the transparent cursor collapses");
    assert.equal(posed.BeamScale[2], 0, "the transparent beam collapses");

    // Fading in, the levels fall steadily to opaque, eased at both ends.
    const cursorLevels: Array<number> = [];
    const beamLevels: Array<number> = [];
    for (let frame = 0; frame < 20; frame++)
    {
        step(scene, Beam.FadeSeconds / 20);
        cursorLevels.push(v.cursor_level);
        beamLevels.push(v.beam_level);
    }

    for (const levels of [ cursorLevels, beamLevels ])
    {
        assert.ok(levels.every((level: number, index: number): boolean =>
            index === 0 || level <= levels[index - 1]), levels.join(","));
        assert.equal(levels.at(-1), 0);
        assert.ok(levels[1] - levels[2] < levels[9] - levels[10] || levels[1] === last, levels.join(","));
    }

    assert.equal(v.decoration_level, last, "the decoration waits for the cursor");
    posed = step(scene, 0);
    assert.ok(v.cursor_half > 0 && posed.BeamScale[2] > 0);

    step(scene, Beam.FadeSeconds / 2);
    assert.ok(v.decoration_level > 0 && v.decoration_level < last);
    const halfway = v.decoration_half;
    const halfwayOffset = v.decoration_offset;
    step(scene, Beam.FadeSeconds / 2);
    assert.equal(v.decoration_level, 0);
    assert.ok(Math.abs(v.decoration_half / v.cursor_half - Beam.Decoration.SizeRatio) < 1e-6);
    assert.ok(Math.abs(v.decoration_stroke / v.cursor_stroke - Beam.Decoration.StrokeRatio) < 1e-6);
    assert.ok(Math.abs(v.decoration_offset - Beam.Decoration.EndOffset) < 1e-6);

    // The decoration reverses its travel before the primary cursor fades.
    const away: Scene = { ...scene,
        Line: false,
        Ring: false,
        Yaw: 20 };
    posed = step(away, Beam.FadeSeconds / 2);
    assert.ok(v.beam_level > 0 && v.beam_level < last && posed.BeamScale[2] > 0, "the beam fades out");
    assert.equal(v.cursor_level, 0);
    assert.ok(Math.abs(v.decoration_half - halfway) < 1e-6);
    assert.ok(Math.abs(v.decoration_offset - halfwayOffset) < 1e-6);
    step(away, Beam.FadeSeconds);
    assert.ok(v.cursor_level > 0 && v.cursor_level < last && v.cursor_half > 0, "the cursor fades out");
    assert.equal(v.decoration_level, last);
    posed = step(away, Beam.FadeSeconds);
    assert.equal(v.beam_level, last);
    assert.equal(v.cursor_level, last);
    assert.equal(posed.BeamScale[2], 0);
    assert.equal(v.cursor_half, 0);

    // With the ray off the surface entirely, the beam still fades out along the aim at its last depth.
    step(scene, Beam.FadeSeconds);
    const depth = v.beam_depth;
    posed = step({ ...away,
        Yaw: 180 }, Beam.FadeSeconds / 2);
    assert.equal(v.beam_hit, 0);
    assert.equal(v.beam_depth, depth);
    assert.ok(v.beam_level > 0 && v.beam_level < last && posed.BeamScale[2] > 0, "the beam fades out");
});

test("the pose ignores the actor's body yaw", () =>
{
    for (const bodyYaw of [ 30, -120 ])
    {
        const scene: Scene = { BodyYaw: bodyYaw,
            Camera: [ 1, 1, -4 ],
            Pitch: 12,
            Plane: Tilted,
            Yaw: 25 };
        const actual = Pose(scene);
        const expected = Expected({ ...scene,
            BodyYaw: 0 });
        Near(actual.Start, expected.Start, `start at body yaw ${bodyYaw}`);
        Near(actual.End, expected.End, `end at body yaw ${bodyYaw}`);
        Near(actual.CursorCenter, expected.Hit, `cursor at body yaw ${bodyYaw}`);
    }
});

test("a hit's plane accounts for the painted item's depth along the View's facing", () =>
{
    const half = Math.SQRT1_2;
    // A View turned a quarter about Y, so its visible +Z side faces east (+X).
    const view = { PixelsPerBlock: 16,
        Transform: { position: { x: 10,
            y: 64,
            z: 5 },
        rotation: { w: half,
            x: 0,
            y: half,
            z: 0 } } } as unknown as Layout.View;
    const hit = { Item: { Depth: 0.03 } as Layout.Item,
        Part: "content",
        Position: { x: 10,
            y: 65,
            z: 4 },
        View: view } as unknown as Pick<Hit, "Item" | "Part" | "Position" | "View">;
    const plane = Beam.PlaneOf(hit, { x: 7,
        y: 64,
        z: 0 });
    Near(Direction(plane.Pitch, plane.Yaw), [ 1, 0, 0 ], "normal");
    assert.ok(Math.abs(plane.Offset - (3 + 0.03)) < 1e-9, `offset ${plane.Offset}`);
});
