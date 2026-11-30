/**
 * BedformCanvas native collision shapes for the stationary widget target experiment.
 *
 * @module bedform-canvas/Public/WidgetTarget
 *
 * @file      WidgetTarget.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Inert experimental target types and their authored dimensions in blocks. Bedrock gives each box
 * the same depth as its width.
 *
 * @category Constant
 * @since 1.0.5
 */
export const WidgetTarget = Object.freeze({
    Cell: Object.freeze({
        Height: 0.25,
        Type: "bedform_canvas:widget_target_cell",
        Width: 0.25
    }),
    Panel: Object.freeze({
        Height: 0.875,
        Type: "bedform_canvas:widget_target_panel",
        Width: 2.75
    })
} as const);
