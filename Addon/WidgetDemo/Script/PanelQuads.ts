/**
 * Persistent, north-facing background plates for the WidgetDemo scene.
 *
 * @module @sorrell/widget-demo/Script/PanelQuads
 *
 * @file      PanelQuads.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import { Center, PanelColor, PixelsPerBlock, RowZ, StatusPlate, Top } from "./Scene.js";
import type { Dimension, Entity, Vector3 } from "@minecraft/server";
import { EntityProperty, PanelEntity } from "./Keys.js";
import { GalleryPlate } from "./Gallery.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";

/**
 * World position and independent width and height of a panel quad.
 *
 * @category Model
 * @since 1.0.4
 */
interface Plate
{
    readonly Position: Vector3;
    readonly Width: number;
    readonly Height: number;
}

const Status: Plate = { Height: StatusPlate.Height / PixelsPerBlock,
    Position: { x: Center.Status,
        y: Top.Status - StatusPlate.Height / PixelsPerBlock / 2,
        z: RowZ - 0.03 },
    Width: StatusPlate.Width / PixelsPerBlock };

/**
 * Removes saved quads once the scene is loaded. Reconciles one actor per background on layout
 * changes, retaining the same entities across ordinary updates.
 *
 * @category Factory
 * @since 1.0.4
 */
export function Create(dimension: Dimension): (layout: Layout.Result) => void
{
    for (const old of dimension.getEntities({ type: PanelEntity }))
    {
        old.remove();
    }

    const actors = new Map<number | string, Entity>();
    let current: Layout.Result | undefined;
    return (layout: Layout.Result): void =>
    {
        if (layout === current && [ ...actors.values() ].every((actor: Entity) => actor.isValid))
        {
            return;
        }

        const plates = new Map<number | string, Plate>([ [ "gallery", GalleryPlate ], [ "status", Status ] ]);
        for (const item of layout.Items)
        {
            if (item.Hidden || item.Type !== Kind.Panel || item.Props.BackgroundColor !== PanelColor)
            {
                continue;
            }

            const view = layout.Views.find((candidate: Layout.View) => candidate.Id === item.ViewId)!;
            plates.set(item.Id, { Height: item.Bounds.Height / view.PixelsPerBlock,
                Position: Layout.Project(view, { X: item.Bounds.X + item.Bounds.Width / 2,
                    Y: item.Bounds.Y + item.Bounds.Height / 2 }, item.Depth),
                Width: item.Bounds.Width / view.PixelsPerBlock });
        }

        for (const [ key, plate ] of plates)
        {
            let actor = actors.get(key);
            if (!actor?.isValid)
            {
                actor = dimension.spawnEntity(PanelEntity, plate.Position);
                actors.set(key, actor);
                actor.setRotation({ x: 0,
                    y: 0 });
            }

            const { x, y, z } = actor.location;
            if (Math.hypot(x - plate.Position.x, y - plate.Position.y, z - plate.Position.z) > 0.0001)
            {
                actor.teleport(plate.Position, { rotation: { x: 0,
                    y: 0 } });
            }

            if (Math.abs(Number(actor.getProperty(EntityProperty.Width)) - plate.Width) > 0.0001)
            {
                actor.setProperty(EntityProperty.Width, plate.Width);
            }

            if (Math.abs(Number(actor.getProperty(EntityProperty.Height)) - plate.Height) > 0.0001)
            {
                actor.setProperty(EntityProperty.Height, plate.Height);
            }
        }

        for (const [ key, actor ] of actors)
        {
            if (!plates.has(key))
            {
                if (actor.isValid)
                {
                    actor.remove();
                }

                actors.delete(key);
            }
        }

        current = layout;
    };
}
