/**
 * Checks curve tier selection and camera-driven poses using the generated Canvas expressions.
 *
 * @module bedform-canvas/Test/CurveRig.test
 *
 * @file      CurveRig.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { Angles, Elevate, EndpointWeight, OnArrow, Sample, Tier }
    from "../../../Package/Bedform/Source/Spatial/Internal/CurveGeometry.js";
import type { BezierPoints, Quaternion, Vector }
    from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";
import { CurveCoordinates, CurveSegments, CurveProperty as Prop }
    from "../../../Package/Bedform/Source/Canvas/Public/Curve.js";
import { AddCurveRig } from "../Tool/CurveRig.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const Molang = (await import(import.meta.resolve("molangjs/dist/molang.esm.js")))
    .default as typeof import("molangjs").default;

const Resource: Record<string, Uint8Array> = {};
AddCurveRig({}, Resource);
const ClientDocument = JSON.parse(Buffer.from(Resource["entity/curve_rig.entity.json"]).toString());
const Client = ClientDocument["minecraft:client_entity"].description;
const GeometryDocument = JSON.parse(Buffer.from(Resource["models/entity/curve_rig.geo.json"]).toString());
const Models = GeometryDocument["minecraft:geometry"];
const AnimationDocument = JSON.parse(Buffer.from(Resource["animations/curve_rig.animation.json"]).toString());
const Animations = AnimationDocument.animations;

/**
 * Checks agreement to the tolerance used for the render-frame coordinate calculations.
 *
 * @category Testing
 * @since 1.0.25
 */
function Near(actual: number, expected: number): void
{
    assert.ok(Math.abs(actual - expected) < 1e-6, `Expected ${expected}, got ${actual}`);
}

test("rig tiers match generated cuboid counts and ease off for settled paths", () =>
{
    for (const [ index, n ] of CurveSegments.entries())
    {
        const segments = Models[index].bones.filter((bone: { name: string }) =>
            bone.name.startsWith("segment_"));
        assert.equal(segments.length, n);
        assert.equal(Object.keys(Animations[`animation.bedform_canvas.chain_${n}`].bones).length, n + 4);
    }

    const points = [ { X: 0,
        Y: 0 }, { X: 128,
        Y: 0 }, { X: 0,
        Y: 128 } ] as const;
    const curve = Elevate(points, points[2]);
    assert.equal(Tier([ curve ], true, 2, true), 0);
    assert.ok(Tier([ curve ], false, 2, true) > Tier([ curve ], false, 2, false));
    assert.ok(OnArrow({ X: 3,
        Y: 125 }, curve, 8, 2));
    assert.ok(!OnArrow({ X: 25,
        Y: 125 }, curve, 8, 2));

    const short = [ { X: 0,
        Y: 0 }, { X: 1,
        Y: 0 }, { X: 0,
        Y: 1 } ] as const;
    const candidate = Elevate(short, short[2]);
    const straight = Elevate([ short[0], short[2] ], short[2]);
    assert.equal(Tier([ straight, candidate ], false, 2, true), Tier([ candidate ], false, 2, true));
});

test("animated bones follow changing camera rays with the same synced properties", () =>
{
    const points: BezierPoints = [ { X: 0.2,
        Y: 0.4 }, { X: 0.4,
        Y: 0.1 }, { X: 0.8,
        Y: 0.7 } ];
    const base = Elevate(points, points[2]);
    const [ w1, w2 ] = EndpointWeight[points.length];
    const q: Quaternion = { w: Math.SQRT1_2,
        x: 0,
        y: Math.SQRT1_2,
        z: 0 };
    const { x, y, z } = Angles(q);
    const props: Record<string, number> = {
        [Prop.Arrow]: 0.1,
        [Prop.Drag]: 1,
        [Prop.Height]: 1,
        [Prop.Reach]: 3,
        [Prop.RotateX]: x,
        [Prop.RotateY]: y,
        [Prop.RotateZ]: z,
        [Prop.Thickness]: 0.02,
        [Prop.Tier]: 2,
        [Prop.Weight1]: w1,
        [Prop.Weight2]: w2,
        [Prop.Width]: 1
    };
    for (const [ i, [ px, py ] ] of CurveCoordinates.entries())
    {
        props[px] = base[i]!.X;
        props[py] = base[i]!.Y;
    }

    const eye: Vector = { x: 2,
        y: -0.5,
        z: -0.5 };
    let direction: Vector;
    const degrees = 180 / Math.PI;
    const parser = new Molang();
    parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>): number =>
    {
        if (key === "query.property")
        {
            return props[String(args?.[0])] ?? 0;
        }

        if (key === "query.distance_from_camera")
        {
            return Math.hypot(eye.x, eye.y, eye.z);
        }

        const vector = key === "query.rotation_to_camera" ? eye : direction;
        return degrees * (Number(args?.[0]) === 0
            ? -Math.atan2(vector.y, Math.hypot(vector.x, vector.z))
            : -Math.atan2(vector.x, vector.z));
    };

    const animation = Animations["animation.bedform_canvas.chain_8"].bones;
    let expected = base[3];
    for (const aim of [ { X: 0.7,
        Y: 0.45 }, { X: 0.1,
        Y: 0.1 }, { X: 1.5,
        Y: 0.3 } ])
    {
        // The plane is rotated +90 degrees around Y, mapping local right to world -Z.
        direction = { x: -eye.x,
            y: -aim.Y - eye.y,
            z: -aim.X - eye.z };
        for (const expression of Client.scripts.pre_animation)
        {
            parser.parse(expression);
        }

        if (aim.X <= 1)
        {
            expected = aim;
        }

        const curve = Elevate(points, expected);
        Near(parser.parse(animation.arrow.position[0]), 16 * expected.X);
        Near(parser.parse(animation.arrow.position[1]), -16 * expected.Y);
        const start = Sample(curve, 2 / 8);
        const end = Sample(curve, 3 / 8);
        Near(parser.parse(animation.segment_2.position[0]), 8 * (start.X + end.X));
        Near(parser.parse(animation.segment_2.position[1]), -8 * (start.Y + end.Y));
        assert.ok(parser.parse(animation.segment_2.scale[0]) > 0);
    }
});
