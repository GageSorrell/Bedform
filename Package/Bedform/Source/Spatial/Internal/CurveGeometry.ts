/**
 * Bézier elevation, segment selection and arrowhead geometry shared by spatial curve input and paint.
 *
 * @module bedform/Spatial/Internal/CurveGeometry
 *
 * @file      CurveGeometry.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { BezierPoints, LocalPoint as Point, Quaternion, Vector } from "../ComponentTypes.js";
import { CurveArrowAngle, CurveSegments } from "../../Canvas/Public/Curve.js";

/**
 * Four control points after exact degree elevation.
 *
 * @category Model
 * @since 1.0.0
 */
export type Cubic = Extract<BezierPoints, { readonly length: 4 }>;

/**
 * The original endpoint's contribution to each interior point after degree elevation.
 *
 * @category Constant
 * @since 1.0.0
 */
export const EndpointWeight = Object.freeze({
    2: [ 1 / 3, 2 / 3 ],
    3: [ 0, 1 / 3 ],
    4: [ 0, 0 ]
} as const);

/**
 * Interpolates two control points.
 *
 * @category Interpolating
 * @since 1.0.0
 */
function Mix(a: Point, b: Point, t: number): Point
{
    return { X: a.X + (b.X - a.X) * t,
        Y: a.Y + (b.Y - a.Y) * t };
}

/**
 * Expresses each supported Bézier degree as a cubic without changing the curve.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Elevate(points: BezierPoints, endpoint: Point): Cubic
{
    const [ start, control ] = points;
    switch (points.length)
    {
        case 2:
            return [ start, Mix(start, endpoint, 1 / 3), Mix(start, endpoint, 2 / 3), endpoint ];
        case 3:
            return [ start, Mix(start, control, 2 / 3), Mix(endpoint, control, 2 / 3), endpoint ];
        case 4:
            return [ start, control, points[2], endpoint ];
    }
}

/**
 * Evaluates an elevated cubic using de Casteljau interpolation.
 *
 * @category Geometry
 * @since 1.0.0
 */
export function Sample(points: Cubic, t: number): Point
{
    const a = Mix(points[0], points[1], t);
    const b = Mix(points[1], points[2], t);
    const c = Mix(points[2], points[3], t);
    return Mix(Mix(a, b, t), Mix(b, c, t), t);
}

/**
 * Checks the angle between neighboring nonzero chords of a candidate rig.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Smooth(points: Cubic, count: number, turning: number): boolean
{
    let old = points[0];
    let lastX = 0;
    let lastY = 0;
    let lastLength = 0;
    for (let i = 1; i <= count; i++)
    {
        const next = Sample(points, i / count);
        const x = next.X - old.X;
        const y = next.Y - old.Y;
        const length = Math.hypot(x, y);
        if (length > 0.00001)
        {
            if (lastLength && x * lastX + y * lastY < turning * length * lastLength)
            {
                return false;
            }

            lastX = x;
            lastY = y;
            lastLength = length;
        }

        old = next;
    }

    return true;
}

/**
 * Selects the first rig meeting both a chord error bound and a turning-angle limit. Candidate
 * endpoint curves reserve a finer rig before the preview moves. Linear curves always use one bone.
 *
 * @category Selection
 * @since 1.0.0
 */
export function Tier(curves: ReadonlyArray<Cubic>, linear: boolean, thickness: number,
    responsive: boolean, previous?: number): number
{
    if (linear)
    {
        return 0;
    }

    const tolerance = responsive ? Math.max(0.08, thickness * 0.08) : Math.max(0.35, thickness * 0.25);
    const error = Math.max(...curves.flatMap((points: Cubic) => [ 0, 1 ].map((i: number) =>
        Math.hypot(points[i]!.X - 2 * points[i + 1]!.X + points[i + 2]!.X,
            points[i]!.Y - 2 * points[i + 1]!.Y + points[i + 2]!.Y)))) * 0.75;
    const turning = Math.cos((responsive ? 9 : 22) * Math.PI / 180);
    const tier = CurveSegments.findIndex((count: number, index: number) =>
    {
        if (error / (count * count) > tolerance * (previous !== undefined && index < previous ? 0.65 : 1))
        {
            return false;
        }

        return curves.every((curve: Cubic) => Smooth(curve, count, turning));
    });
    return tier < 0 ? CurveSegments.length - 1 : tier;
}

/**
 * Returns true when a point falls on either rendered chevron arm, with a small aiming allowance.
 *
 * @category Predicate
 * @since 1.0.0
 */
export function OnArrow(point: Point, points: Cubic, size: number, allowance: number): boolean
{
    const end = points[3];
    const back = [ points[2], points[1], points[0] ].find((p: Point) =>
        Math.hypot(p.X - end.X, p.Y - end.Y) > 1e-5);
    if (!back || size <= 0)
    {
        return false;
    }

    const direction = Math.atan2(back.Y - end.Y, back.X - end.X);
    return [ -1, 1 ].some((side: number) =>
    {
        const angle = direction + side * CurveArrowAngle * Math.PI / 180;
        const x = point.X - end.X;
        const y = point.Y - end.Y;
        const along = x * Math.cos(angle) + y * Math.sin(angle);
        const across = y * Math.cos(angle) - x * Math.sin(angle);
        return along >= -allowance && along <= size + allowance && Math.abs(across) <= size * 0.1 + allowance;
    });
}

/**
 * Converts a rigid quaternion to the X, Y and Z angles used by the client plane. At gimbal lock
 * X is zero and Z absorbs the remaining in-plane rotation.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Angles({ x, y, z, w }: Quaternion): Vector
{
    const sinY = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
    const degrees = 180 / Math.PI;
    if (Math.abs(sinY) >= 1 - 1e-12)
    {
        return { x: 0,
            y: Math.sign(sinY) * 90,
            z: degrees * Math.atan2(2 * (w * z - x * y), 1 - 2 * (x * x + z * z)) };
    }

    return {
        x: degrees * Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
        y: degrees * Math.asin(sinY),
        z: degrees * Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
    };
}
