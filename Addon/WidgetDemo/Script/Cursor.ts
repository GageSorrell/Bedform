/**
 * Encodes widget pointer colors for the demo's private HUD cursor.
 *
 * @module @sorrell/widget-demo/Script/Cursor
 *
 * @file      Cursor.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Rgba } from "../../../Package/Bedform/Source/Canvas/Surface.js";

/**
 * Prefix reserved for the demo's private HUD cursor messages.
 *
 * @category Constant
 * @since 1.0.20
 */
export const TitlePrefix = "widget_demo:cursor:" as const;

/**
 * Message that clears the cursor without displaying a title.
 *
 * @category Constant
 * @since 1.0.20
 */
export const HiddenTitle = `${TitlePrefix}hidden` as const;

/**
 * Encodes an RGB color or the hidden state for a single player's HUD.
 *
 * @category Encoding
 * @since 1.0.20
 */
export function TitleOf(color: Rgba | undefined): string
{
    if (color === undefined)
    {
        return HiddenTitle;
    }

    const hex = [ color.red, color.green, color.blue ]
        .map((channel: number): string => Math.round(channel * 255).toString(16).padStart(2, "0"))
        .join("");
    return TitlePrefix + hex;
}
