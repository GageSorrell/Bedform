/**
 * Script-owned identifiers of the spatial widget demonstration.
 *
 * @module @sorrell/widget-demo/Script/Keys
 *
 * @file      Keys.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Script events a player can send from chat.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ScriptEvent = Object.freeze({
    Activate: "widget_demo:activate",
    Depth: "widget_demo:depth",
    Latency: "widget_demo:latency",
    Targets: "widget_demo:targets",
    TextFlip: "widget_demo:text_flip",
    Visuals: "widget_demo:visuals"
} as const);

/**
 * Custom slash command and its action parameter registration.
 *
 * @category Constant
 * @since 1.0.5
 */
export const CommandId = Object.freeze({ Widget: "widget_demo:widget",
    WidgetAction: "widget_demo:widget_action" } as const);

/**
 * Demonstration items and vanilla equipment for testing held gestures. The key satisfies the
 * required-item control.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Item = Object.freeze({
    Arrow: "minecraft:arrow",
    Bow: "minecraft:bow",
    Key: "widget_demo:key",
    Wand: "widget_demo:wand"
} as const);

/**
 * Owned saved properties for the scene version and each player's cursor preference.
 *
 * @category Constant
 * @since 1.0.5
 */
export const DynamicProperty = Object.freeze({ CursorVisible: "widget_demo:cursor_visible",
    FocusCamera: "widget_demo:focus_camera",
    Scene: "widget_demo:scene" } as const);

/**
 * Dimensions, in blocks, of the synchronized panel geometry.
 *
 * @category Constant
 * @since 1.0.4
 */
export const EntityProperty = Object.freeze({ Height: "widget_demo:panel_height",
    Width: "widget_demo:panel_width" } as const);

/**
 * Content identifier of the collision-free panel actor.
 *
 * @category Constant
 * @since 1.0.4
 */
export const PanelEntity = "widget_demo:panel_quad" as const;

/**
 * Base identifier of the one-tick fill particle used for animated toggle artwork.
 *
 * @category Constant
 * @since 1.0.6
 */
export const ToggleFill = "widget_demo:toggle_fill" as const;

/**
 * Ticking area keeping the scene loaded while no player is nearby.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TickingArea = "widget_demo" as const;

/**
 * Console markers read by the demonstration launcher and smoke checks.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Marker = Object.freeze({
    CameraFocus: "WIDGET_DEMO_CAMERA_FOCUS",
    Evidence: "WIDGET_DEMO_EVIDENCE",
    Fail: "WIDGET_DEMO_FAIL",
    Latency: "WIDGET_DEMO_LATENCY",
    Proxy: "WIDGET_DEMO_PROXY",
    Ready: "WIDGET_DEMO_READY",
    Targets: "WIDGET_DEMO_TARGETS"
} as const);
