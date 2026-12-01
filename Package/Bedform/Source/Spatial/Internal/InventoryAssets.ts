/**
 * Client-synced entity properties and inventory dimensions for Canvas item holders.
 *
 * @module bedform/Spatial/Internal/InventoryAssets
 *
 * @file      InventoryAssets.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Property identifiers shared by the actor generator and the spatial renderer.
 *
 * @category Constant
 * @since 1.0.0
 */
export const EntityProperty = Object.freeze({
    Block: "bedform_canvas:inventory_block",
    Pitch: "bedform_canvas:inventory_pitch",
    Roll: "bedform_canvas:inventory_roll",
    Scale: "bedform_canvas:inventory_scale",
    Visible: "bedform_canvas:inventory_visible",
    Yaw: "bedform_canvas:inventory_yaw"
} as const);

/**
 * Bedrock GUI item dimensions and hand-to-GUI scale ratios for a 16-pixel well.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Inventory = Object.freeze({
    BlockScale: 10 / 0.375,
    FlatScale: 16 / 0.5625,
    IconPixels: 16,
    SlotPixels: 18
} as const);

/**
 * Canvas pack content identifiers shared with the inventory surface.
 *
 * @category Constant
 * @since 1.0.0
 */
export const InventoryAsset = Object.freeze({
    Holder: "bedform_canvas:item_holder",
    Slot: "bedform_canvas:widget_slot_normal"
} as const);
