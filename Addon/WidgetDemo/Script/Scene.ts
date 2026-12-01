/**
 * World placement of the showcase and the original widget demonstration.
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
 * Distance separating the original demonstration from the showcase.
 *
 * @category Constant
 * @since 1.0.31
 */
export const OriginalOffset = 100 as const;

/**
 * World Z of the original panel row, north of the showcase.
 *
 * @category Constant
 * @since 1.0.0
 */
export const RowZ = -(OriginalOffset + 8);

/**
 * Includes only viewers near enough to visit the relocated exhibits.
 *
 * @category Predicate
 * @since 1.0.32
 */
export function NearOriginal(dimension: string, z: number): boolean
{
    return dimension === "minecraft:overworld" && Math.abs(z - RowZ) <= 24;
}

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
 * one large-font pixel and one widget-art texel. Heights come from `pause.pause_button_template`
 * and the 22-pixel minimum on the form-fitting dressing-room button. Insets and gaps follow
 * the pause menu and the scrollbar sizing follows `common.scrolling_panel`.
 *
 * @category Constant
 * @since 1.0.17
 */
export const Metric = Object.freeze({
    Button: 28,
    CompactButton: 22,
    Inset: 4,
    RowGap: 2,
    ScrollbarInset: 2,
    ScrollbarWidth: 4,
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
 * @since 1.0.17
 */
export const Height = Object.freeze({
    Access: 159,
    Bars: 175,
    Controls: 135,
    Frame: 58,
    Gallery: 136,
    Inventory: 75,
    Practice: 2 * Metric.Inset + 12 + Metric.StackGap + Metric.Button,
    Scroll: 166,
    Status: 92,
    Text: 138
} as const);

/**
 * Panel width leaving space for labels beside native-width HUD tracks.
 *
 * @category Constant
 * @since 1.0.24
 */
export const BarsWidth = 240 as const;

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
 * Near-spawn practice panel placement, centered at a standing player's eye level and offset to
 * keep the sightline to the Access panel clear from the start of the lane.
 *
 * @category Constant
 * @since 1.0.17
 */
export const Practice = Object.freeze({ Top: EyeLevel + Height.Practice / PixelsPerBlock / 2,
    Width: 96,
    X: -1,
    Z: -(OriginalOffset + 2.5) } as const);

/**
 * Baked sRGB color of demo background quads.
 *
 * @category Constant
 * @since 1.0.4
 */
export const PanelColor = "#C6C6C6" as const;

/**
 * Placement shared by every crafting-style tab strip in the demo. Centering keeps the 15-pixel help
 * and close squares level with the 27-pixel recipe tab, the padding keeps every tab inside the
 * backing's beveled edges, and the overlap seats the recipe tab on the frame's top edge.
 *
 * @category Constant
 * @since 1.0.32
 */
export const Toolbar = Object.freeze({ Align: "center",
    Overlap: 4,
    Padding: Object.freeze({ Left: 8,
        Right: 6,
        Top: 1 } as const) } as const);

/**
 * View layer spacing, in blocks, for a frame that carries a Toolbar. It keeps the strip's backing
 * just behind the frame's top edge so the two read as one flush surface from an angle.
 *
 * @category Constant
 * @since 1.0.32
 */
export const ToolbarLayerDepth = 0.006 as const;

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
    Bars: TopFor(Height.Bars),
    Controls: TopFor(Height.Controls),
    Frame: TopFor(Height.Frame),
    Gallery: TopFor(Height.Gallery),
    Inventory: TopFor(Height.Inventory),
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
    Bars: 38,
    Controls: 9.5,
    Frame: 28.5,
    Gallery: 19,
    Inventory: 4.75,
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
        z: RowZ + 3
    }),
    To: Object.freeze({
        x: -12,
        y: Floor + 2,
        z: RowZ + 3
    })
});

/**
 * The existing ground strip at spawn, now used by the showcase.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Strip = Object.freeze({
    From: Object.freeze({
        x: -32,
        y: Floor - 1,
        z: 3
    }),
    To: Object.freeze({
        x: 41,
        y: Floor - 1,
        z: 7
    })
});

/**
 * The relocated demonstration's matching standing strip.
 *
 * @category Constant
 * @since 1.0.31
 */
export const OriginalStrip = Object.freeze({
    From: Object.freeze({ ...Strip.From,
        z: -(Strip.To.z + OriginalOffset) }),
    To: Object.freeze({ ...Strip.To,
        z: -(Strip.From.z + OriginalOffset) })
});
