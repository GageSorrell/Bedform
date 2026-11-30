/**
 * Reconciles inert Canvas actors for WidgetDemo's selected, unclipped shared controls.
 *
 * @module @sorrell/widget-demo/Script/WidgetActors
 *
 * @file      WidgetActors.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import { Center, RowZ } from "./Scene.js";
import type { Dimension, Entity } from "@minecraft/server";
import { EntityProperty, FocusProperty, WidgetVisualEntity }
    from "../../BedformCanvas/Public/WidgetVisual.js";
import { Defaults as InteractionDefaults } from "../../../Package/Bedform/Source/Spatial/Interaction.js";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";

/**
 * Inputs sampled from the same tracker and router as the particle renderer.
 *
 * @category Model
 * @since 1.0.7
 */
export interface Input {
    readonly CameraFocus?: ReadonlySet<number>;
    readonly Hovered?: number;
    readonly Pressed: (item: number) => boolean;
}

/**
 * An actor and its last successfully requested values.
 *
 * @category Model
 * @since 1.0.7
 */
interface Placement {
    readonly Actor: Entity;
    readonly Properties: Map<string, boolean | number>;
    Position: Vector;
}

/**
 * Joint reconciliation and visibility state used by the demo scene and the particle backend.
 *
 * @category Model
 * @since 1.0.7
 */
export interface Visuals {
    readonly Has: (item: number) => boolean;
    readonly Sync: (layout?: Layout.Result, input?: Input) => void;
}

/**
 * Restricts the trial to the north-facing Controls buttons and Toggle and Access's disabled button.
 *
 * @category Filtering
 * @since 1.0.7
 */
function Specimen(view: Layout.View, item: Layout.Item): string | undefined
{
    const { position, rotation } = view.Transform;
    if (item.Hidden || item.Clip || position.z !== RowZ || rotation.x !== 0 ||
        Math.abs(rotation.y) !== 1 || rotation.z !== 0 || rotation.w !== 0)
    {
        return undefined;
    }

    const x = Layout.Project(view, { X: view.Bounds.Width / 2,
        Y: 0 }).x;
    if (x === Center.Controls)
    {
        if (item.Type === Kind.Toggle)
        {
            return WidgetVisualEntity.Toggle;
        }

        if (item.Type === Kind.Button && typeof item.Props.OnActivate === "function")
        {
            return WidgetVisualEntity.Button;
        }
    }

    return x === Center.Access && item.Type === Kind.Button && item.Props.Disabled === true
        ? WidgetVisualEntity.Button : undefined;
}

/**
 * Starts a reconciler after the demo chunks load. Passing no layout retires all actors. Invalid
 * actors are recreated with the current committed pose and are shown only after initialization.
 *
 * @category Factory
 * @since 1.0.7
 */
export function Create(dimension: Pick<Dimension, "getEntities" | "id" | "spawnEntity">): Visuals
{
    for (const type of Object.values(WidgetVisualEntity))
    {
        for (const stale of dimension.getEntities({ type }))
        {
            stale.remove();
        }
    }

    const placements = new Map<number, Placement>();
    const sync = (layout?: Layout.Result, input?: Input): void =>
    {
        const live = new Set<number>();
        if (layout && input)
        {
            for (const item of layout.Items)
            {
                const view = layout.Views.find((candidate: Layout.View) => candidate.Id === item.ViewId);
                const local = input.CameraFocus?.has(item.Id) === true;
                const type = view?.Dimension === dimension.id ? (local ? WidgetVisualEntity.Button :
                    input.CameraFocus ? undefined : Specimen(view, item)) : undefined;
                if (!view || !type)
                {
                    continue;
                }

                const { X, Y, Width, Height } = item.Bounds;
                const toggle = type === WidgetVisualEntity.Toggle;
                const scale = Math.min(1, Width / 30, Height / 16);
                const width = (toggle ? 16 * scale : Width) / view.PixelsPerBlock;
                const height = (toggle ? 16 * scale : Height) / view.PixelsPerBlock;
                if (width < 0.0001 || height < 0.0001 || width > 32.5 || height > 32.5)
                {
                    continue;
                }

                const left = toggle ? Math.min(3, (Width - 30 * scale) / 2) : 0;
                const position = Layout.Project(view, { X: X + (toggle ? left + 15 * scale : Width / 2),
                    Y: Y + Height / 2 }, item.Depth + 0.002);
                let placement = placements.get(item.Id);
                if (!placement?.Actor.isValid)
                {
                    const actor = dimension.spawnEntity(type, position);
                    placement = { Actor: actor,
                        Position: position,
                        Properties: new Map() };
                    placements.set(item.Id, placement);
                    actor.setRotation({ x: 0,
                        y: 0 });
                }

                const last = placement.Position;
                if (last.x !== position.x || last.y !== position.y || last.z !== position.z)
                {
                    placement.Actor.teleport(position, { rotation: { x: 0,
                        y: 0 } });
                    placement.Position = position;
                }

                const write = (key: string, value: boolean | number): void =>
                {
                    if (placement.Properties.get(key) !== value)
                    {
                        placement.Actor.setProperty(key, value);
                        placement.Properties.set(key, value);
                    }
                };

                const disabled = item.Props.Disabled === true;
                write(EntityProperty.Width, width);
                write(EntityProperty.Height, height);
                write(EntityProperty.Disabled, disabled);
                write(EntityProperty.Hovered, !disabled && item.Id === input.Hovered);
                write(EntityProperty.Pressed, !disabled && input.Pressed(item.Id));
                if (toggle)
                {
                    write(EntityProperty.Checked, item.Props.Checked === true);
                }
                else if (local)
                {
                    write(FocusProperty.Depth, item.Depth + 0.002);
                    write(FocusProperty.Reach, Math.min(InteractionDefaults.Reach,
                        item.Pointer.MaxDistance ?? Infinity));
                    write(FocusProperty.Local, true);
                }

                write(EntityProperty.Ready, true);
                live.add(item.Id);
            }
        }

        for (const [ id, placement ] of placements)
        {
            if (!live.has(id))
            {
                if (placement.Actor.isValid)
                {
                    placement.Actor.remove();
                }

                placements.delete(id);
            }
        }
    };

    return { Has: (item: number): boolean =>
    {
        const placement = placements.get(item);
        return placement?.Actor.isValid === true && placement.Properties.get(EntityProperty.Ready) === true;
    },
    Sync: sync };
}
