/**
 * Shared Canvas contract for the adaptive spatial curve actor and its Use target.
 *
 * @module bedform/Canvas/Public/Curve
 *
 * @file      Curve.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Canvas actors used for curve rendering and endpoint input.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CurveEntity = Object.freeze({
    Rig: "bedform_canvas:curve_rig",
    Target: "bedform_canvas:curve_target"
} as const);

/**
 * Segment counts in render-controller geometry order.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CurveSegments = Object.freeze([ 1, 4, 8, 12, 16, 24, 32, 48, 64 ] as const);

/**
 * Synchronized state for committed or camera-driven curve poses.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CurveProperty = Object.freeze({
    Alpha: "bedform_canvas:curve_alpha",
    Arrow: "bedform_canvas:curve_arrow",
    Blue: "bedform_canvas:curve_blue",
    Drag: "bedform_canvas:curve_drag",
    Green: "bedform_canvas:curve_green",
    Height: "bedform_canvas:curve_height",
    MinX: "bedform_canvas:curve_min_x",
    MinY: "bedform_canvas:curve_min_y",
    P0X: "bedform_canvas:curve_p0_x",
    P0Y: "bedform_canvas:curve_p0_y",
    P1X: "bedform_canvas:curve_p1_x",
    P1Y: "bedform_canvas:curve_p1_y",
    P2X: "bedform_canvas:curve_p2_x",
    P2Y: "bedform_canvas:curve_p2_y",
    P3X: "bedform_canvas:curve_p3_x",
    P3Y: "bedform_canvas:curve_p3_y",
    Reach: "bedform_canvas:curve_reach",
    Red: "bedform_canvas:curve_red",
    RotateX: "bedform_canvas:curve_rotate_x",
    RotateY: "bedform_canvas:curve_rotate_y",
    RotateZ: "bedform_canvas:curve_rotate_z",
    Thickness: "bedform_canvas:curve_thickness",
    Tier: "bedform_canvas:curve_tier",
    Visible: "bedform_canvas:curve_visible",
    Weight1: "bedform_canvas:curve_weight_1",
    Weight2: "bedform_canvas:curve_weight_2",
    Width: "bedform_canvas:curve_width"
} as const);

/**
 * Ordered coordinate properties in the rig's elevated cubic representation.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CurveCoordinates = Object.freeze([
    [ CurveProperty.P0X, CurveProperty.P0Y ],
    [ CurveProperty.P1X, CurveProperty.P1Y ],
    [ CurveProperty.P2X, CurveProperty.P2Y ],
    [ CurveProperty.P3X, CurveProperty.P3Y ]
] as const);

/**
 * Half the angle of the open chevron, in degrees.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CurveArrowAngle = 27 as const;
