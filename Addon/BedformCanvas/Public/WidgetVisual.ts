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
    Skin: "bedform_canvas:widget_visual_skin",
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
 * Optional client-local focus inputs for every visual actor. While Local is set, each client
 * derives hover from its own camera ray every frame and ignores the synced Hovered property.
 * Depth is the northward offset from the hit plane to the actor. Width and Height give the
 * committed hit rectangle in blocks, and OffsetX and OffsetY give its center relative to the actor
 * in world X and Y.
 *
 * @category Constant
 * @since 1.0.4
 */
export const FocusProperty = Object.freeze({
    Depth: "bedform_canvas:widget_focus_depth",
    Height: "bedform_canvas:widget_focus_height",
    Local: "bedform_canvas:widget_focus_local",
    OffsetX: "bedform_canvas:widget_focus_offset_x",
    OffsetY: "bedform_canvas:widget_focus_offset_y",
    Reach: "bedform_canvas:widget_focus_reach",
    Width: "bedform_canvas:widget_focus_width"
} as const);

/**
 * Nine-slice inputs for the generic skin actor. BorderX and BorderY give the drawn border thickness
 * in blocks on the left and right and on the top and bottom. Each skin field holds a WidgetSkin
 * index for that state, where a negative index hides the actor.
 *
 * @category Constant
 * @since 1.0.10
 */
export const SkinProperty = Object.freeze({
    BorderX: "bedform_canvas:widget_border_x",
    BorderY: "bedform_canvas:widget_border_y",
    Disabled: "bedform_canvas:widget_skin_disabled",
    Hover: "bedform_canvas:widget_skin_hover",
    Normal: "bedform_canvas:widget_skin_normal",
    Pressed: "bedform_canvas:widget_skin_pressed"
} as const);

/**
 * Client-synced motion inputs for a slider skin. Travel is the thumb's full travel in blocks.
 *
 * @category Constant
 * @since 1.0.24
 */
export const SliderProperty = Object.freeze({
    Mode: "bedform_canvas:widget_slider_mode",
    Target: "bedform_canvas:widget_slider_target",
    Travel: "bedform_canvas:widget_slider_travel"
} as const);

/**
 * Selects the animated slider part. The default mode leaves ordinary skin actors static.
 *
 * @category Constant
 * @since 1.0.24
 */
export const SliderMode = Object.freeze({
    Fill: 2,
    Static: 0,
    Thumb: 1
} as const);

/**
 * Widget art preloaded by the skin actor, keyed by its Widget.Generated name. Index selects the
 * texture, and Border gives the nine-slice border in source texels along X and along Y. A zero
 * border stretches the whole image, as a picture does.
 *
 * @category Constant
 * @since 1.0.10
 */
export const WidgetSkin = Object.freeze({
    ButtonBlueHover: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 19 }),
    ButtonBluePressed: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 20 }),
    ButtonDarkPressed: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 25 }),
    ButtonDisabled: Object.freeze({ Border: Object.freeze([ 0, 0 ] as const),
        Index: 3 }),
    ButtonLightHover: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 1 }),
    ButtonLightNormal: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 0 }),
    ButtonLightPressed: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 2 }),
    ButtonPurpleHover: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 22 }),
    ButtonPurpleNormal: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 21 }),
    ButtonPurplePressed: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 23 }),
    FrameOpaque: Object.freeze({ Border: Object.freeze([ 4, 4 ] as const),
        Index: 24 }),
    ScrollArrowDown: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 14 }),
    ScrollArrowLeft: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 15 }),
    ScrollArrowRight: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 16 }),
    ScrollArrowUp: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 13 }),
    ScrollGutter: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 10 }),
    ScrollThumb: Object.freeze({ Border: Object.freeze([ 1, 2 ] as const),
        Index: 11 }),
    ScrollThumbHorizontal: Object.freeze({ Border: Object.freeze([ 2, 1 ] as const),
        Index: 17 }),
    ScrollThumbHorizontalHover: Object.freeze({ Border: Object.freeze([ 2, 1 ] as const),
        Index: 18 }),
    ScrollThumbHover: Object.freeze({ Border: Object.freeze([ 1, 2 ] as const),
        Index: 12 }),
    SliderFill: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 30 }),
    SliderFillHover: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 31 }),
    SliderHandle: Object.freeze({ Border: Object.freeze([ 3, 3 ] as const),
        Index: 32 }),
    SliderHandleHover: Object.freeze({ Border: Object.freeze([ 3, 3 ] as const),
        Index: 33 }),
    SliderMark: Object.freeze({ Border: Object.freeze([ 0, 0 ] as const),
        Index: 34 }),
    SliderProgress: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 6 }),
    SliderProgressHover: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 7 }),
    SliderRail: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 28 }),
    SliderRailHover: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 29 }),
    SliderThumb: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 8 }),
    SliderThumbHover: Object.freeze({ Border: Object.freeze([ 2, 2 ] as const),
        Index: 9 }),
    SliderTrack: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 4 }),
    SliderTrackHover: Object.freeze({ Border: Object.freeze([ 1, 1 ] as const),
        Index: 5 }),
    SubtleTabHover: Object.freeze({ Border: Object.freeze([ 0, 0 ] as const),
        Index: 26 }),
    SubtleTabPressed: Object.freeze({ Border: Object.freeze([ 0, 0 ] as const),
        Index: 27 })
} as const);

/**
 * A skin index that hides the skin actor, used for idle hover-revealed scrollbars.
 *
 * @category Constant
 * @since 1.0.10
 */
export const HiddenSkin = -1 as const;
