/**
 * Read-only Canvas particles for the original control polygon and its vertices.
 *
 * @module bedform/Spatial/Internal/CurveGuides
 *
 * @file      CurveGuides.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Canvas from "../../Canvas/Surface.js";
import * as Layout from "../Layout.js";
import type { BezierPoints, LocalPoint as Point, Vector } from "../ComponentTypes.js";

/**
 * One independently oriented Canvas emission on the widget's plane.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Guide
{
    readonly Content: ReadonlyArray<Canvas.Placed>;
    readonly Pose: Canvas.Pose;
}

/**
 * Builds a line per control-polygon segment and a square at each original control point.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Build(plane: Layout.View, points: BezierPoints, endpoint: Point, thickness: number,
    tint: Canvas.Rgba): ReadonlyArray<Guide>
{
    const polygon = [ ...points.slice(0, -1), endpoint ];
    const scale = 1 / plane.PixelsPerBlock;
    const depth = (thickness / 2 + 0.05) * scale;
    const position = Layout.Project(plane, { X: 0,
        Y: 0 }, depth);
    const direction = (X: number, Y: number): Vector =>
    {
        const point = Layout.Project(plane, { X,
            Y }, depth);
        return { x: (point.x - position.x) / scale,
            y: (point.y - position.y) / scale,
            z: (point.z - position.z) / scale };
    };

    const lines = polygon.slice(1).flatMap((end: Point, index: number): Array<Guide> =>
    {
        const start = polygon[index]!;
        const x = end.X - start.X;
        const y = end.Y - start.Y;
        const length = Math.hypot(x, y);
        if (length < 0.00001)
        {
            return [];
        }

        const width = Math.max(0.5, thickness / 3);
        return [ {
            Content: Canvas.Flatten(Canvas.Fill({ Height: width,
                Width: length,
                X: 0,
                Y: -width / 2 }, { ...tint,
                alpha: tint.alpha * 0.45 })),
            Pose: { Orientation: { Right: direction(x / length, y / length),
                Up: direction(y / length, -x / length) },
            Position: Layout.Project(plane, start, depth),
            Scale: scale }
        } ];
    });
    const size = Math.max(3, thickness * 1.75);
    const squares = polygon.flatMap((point: Point) => Canvas.Flatten(Canvas.Fill({ Height: size,
        Width: size,
        X: point.X - size / 2,
        Y: point.Y - size / 2 }, { ...tint,
        alpha: tint.alpha * 0.85 })));
    return [ ...lines, { Content: squares,
        Pose: { Orientation: { Right: direction(1, 0),
            Up: direction(0, -1) },
        Position: position,
        Scale: scale } } ];
}
