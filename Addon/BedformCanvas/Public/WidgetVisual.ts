/**
 * Synced resource contract for Canvas's experimental entity-backed widgets.
 *
 * @module bedform-canvas/Public/WidgetVisual
 *
 * @file      WidgetVisual.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Visual-only actor types. Input routing is owned by the host view.
 *
 * @category Constant
 * @since 1.0.3
 */
export const WidgetVisualEntity = Object.freeze({
    Button: "bedform_canvas:widget_visual_button",
    Toggle: "bedform_canvas:widget_visual_toggle"
} as const);

/**
 * Committed dimensions and authoritative visual inputs synchronized to the resource pack.
 *
 * @category Constant
 * @since 1.0.3
 */
export const EntityProperty = Object.freeze({
    Checked: "bedform_canvas:widget_checked",
    Disabled: "bedform_canvas:widget_disabled",
    Height: "bedform_canvas:widget_height",
    Hovered: "bedform_canvas:widget_hovered",
    Pressed: "bedform_canvas:widget_pressed",
    Ready: "bedform_canvas:widget_ready",
    Width: "bedform_canvas:widget_width"
} as const);

/**
 * Optional Button focus inputs. Depth is the northward offset from the hit plane to the actor.
 *
 * @category Constant
 * @since 1.0.4
 */
export const FocusProperty = Object.freeze({
    Depth: "bedform_canvas:widget_focus_depth",
    Local: "bedform_canvas:widget_focus_local",
    Reach: "bedform_canvas:widget_focus_reach"
} as const);
