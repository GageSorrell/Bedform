/**
 * World placement of the widget demonstration: one row of north-facing panels south of spawn.
 *
 * @module @sorrell/widget-demo/Script/Scene
 *
 * @file      Scene.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Pose } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";

/**
 * Air level of the flat world: the first block above the ground.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Floor = -60 as const;

/**
 * World Z of the panel row; panels face north (−Z), toward spawn.
 *
 * @category Constant
 * @since 1.0.0
 */
export const RowZ = 8 as const;

/**
 * Layout pixels per block shared by the demonstration Views and Gallery: 64 spatial UI pixels span
 * one block (one meter).
 *
 * @category Constant
 * @since 1.0.5
 */
export const PixelsPerBlock = 64 as const;

/**
 * Vanilla JSON UI sizes and spacing (client 1.26.65) in GUI pixels. A layout pixel is one GUI pixel:
 * one large-font pixel and one widget-art texel. Buttons follow `pause.pause_button_template` (28
 * tall) and the compact `common_buttons.light_text_form_fitting_button` (at least 22 tall). Panels
 * use the pause menu's 4-pixel background inset, its 3-pixel gap between stacked buttons and its
 * 2-pixel `horizontal_padding` between buttons in a row.
 *
 * @category Constant
 * @since 1.0.17
 */
export const Metric = Object.freeze({
    Button: 28,
    CompactButton: 22,
    Inset: 4,
    RowGap: 2,
    StackGap: 3
} as const);

/**
 * Layout width of each titled card in the panel row.
 *
 * @category Constant
 * @since 1.0.17
 */
export const CardWidth = 160 as const;

/**
 * Layout width available to a card's content inside its inset.
 *
 * @category Constant
 * @since 1.0.17
 */
export const CardContentWidth = CardWidth - 2 * Metric.Inset;

/**
 * World Y of a standing player's eye on the flat world: 1.62 blocks above the floor.
 *
 * @category Constant
 * @since 1.0.16
 */
export const EyeLevel = Floor + 1.62;

/**
 * World Y of each panel's vertical midpoint, just below a standing player's eye level.
 *
 * @category Constant
 * @since 1.0.16
 */
export const Midpoint = Floor + 1.5;

/**
 * Committed layout height in pixels of each panel in its initial state. The Gallery spans its
 * React title View and the Canvas surface hanging 24 pixels below that title's top edge.
 *
 * @category Constant
 * @since 1.0.16
 */
export const Height = Object.freeze({
    Access: 132,
    Controls: 132,
    Frame: 58,
    Gallery: 136,
    Practice: 40,
    Scroll: 142,
    Status: 92,
    Text: 144
} as const);

/**
 * World Y of the top edge that centers a panel of the given pixel height at the midpoint, or stands
 * it on the ground when centering it would sink its bottom edge below the floor.
 *
 * @category Getter
 * @since 1.0.16
 */
export function TopFor(height: number): number
{
    const blocks = height / PixelsPerBlock;
    return Math.max(Midpoint + blocks / 2, Floor + blocks);
}

/**
 * Near-spawn practice panel placement, within the native proxy reach from the start of the lane and
 * centered at a standing player's eye level. From spawn it covers the Access panel behind it.
 *
 * @category Constant
 * @since 1.0.2
 */
export const Practice = Object.freeze({ Top: EyeLevel + Height.Practice / PixelsPerBlock / 2,
    Width: 96,
    X: 0.5,
    Z: 2.5 } as const);

/**
 * Baked sRGB color of demo background quads.
 *
 * @category Constant
 * @since 1.0.4
 */
export const PanelColor = "#C6C6C6" as const;

/**
 * Layout size of the common backing plate behind each player's private status text.
 *
 * @category Constant
 * @since 1.0.4
 */
export const StatusPlate = Object.freeze({ Height: 92,
    Width: CardWidth } as const);

/**
 * Half a turn about +Y: a View's +Z front then faces north and its local +X runs west, which is the
 * right-hand side for a reader standing north of it and looking south.
 *
 * @category Constant
 * @since 1.0.0
 */
const FacingNorth = Object.freeze({
    w: 0,
    x: 0,
    y: 1,
    z: 0
});

/**
 * World Y of each row panel's top edge; panels size to their content and hang down from it, so each
 * edge centers its panel just below eye level without letting it reach into the ground.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Top = Object.freeze({
    Access: TopFor(Height.Access),
    Controls: TopFor(Height.Controls),
    Frame: TopFor(Height.Frame),
    Gallery: TopFor(Height.Gallery),
    Scroll: TopFor(Height.Scroll),
    Status: TopFor(Height.Status),
    Text: TopFor(Height.Text)
});

/**
 * The pose of a north-facing View of the given pixel width, centered at an X with its top edge at a
 * world Y.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Panel(centerX: number, width: number, top: number, z: number = RowZ): Pose
{
    return Object.freeze({
        position: Object.freeze({
            x: centerX + width / PixelsPerBlock / 2,
            y: top,
            z
        }),
        rotation: FacingNorth
    });
}

/**
 * Panel centers from west to east, as seen facing south from spawn (east is on the left).
 *
 * @category Constant
 * @since 1.0.0
 */
export const Center = Object.freeze({
    Access: 0,
    Controls: 9.5,
    Frame: 28.5,
    Gallery: 19,
    Scroll: -9.5,
    Status: -19,
    Text: -28.5
} as const);

/**
 * A two-block stone pillar in front of the Scroll panel, for trying world occlusion.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Pillar = Object.freeze({
    From: Object.freeze({
        x: -12,
        y: Floor,
        z: RowZ - 3
    }),
    To: Object.freeze({
        x: -12,
        y: Floor + 2,
        z: RowZ - 3
    })
});

/**
 * Ground strip under the panels, marking where to stand.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Strip = Object.freeze({
    From: Object.freeze({
        x: -32,
        y: Floor - 1,
        z: RowZ - 5
    }),
    To: Object.freeze({
        x: 32,
        y: Floor - 1,
        z: RowZ - 1
    })
});
