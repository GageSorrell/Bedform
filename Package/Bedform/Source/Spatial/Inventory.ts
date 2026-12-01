/**
 * Private Canvas slot frames and transient native mainhand item presentations for spatial React.
 *
 * @module bedform/Spatial/Inventory
 *
 * @file      Inventory.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Canvas from "../Canvas/Surface.js";
import * as Layout from "./Layout.js";
import type * as Renderer from "./Renderer.js";
import type { BlockTypes, Dimension, Entity, ItemStack, Player } from "@minecraft/server";
import { EntityProperty, Inventory, InventoryAsset } from "./Internal/InventoryAssets.js";
import type { Quaternion, Vector } from "./ComponentTypes.js";
import { Kind } from "./Internal/ComponentKind.js";

/**
 * Explicit native services for the inventory surface. Use the spatial Text surface to draw counts.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Configuration {
    readonly BlockType: typeof BlockTypes.get;
    readonly CreateItem: (id: string) => Pick<ItemStack, "maxAmount" | "typeId">;
    readonly CreateVariables: () => Canvas.Variables;
    readonly DepthWrite?: () => boolean;
    readonly Dimension: (id: string) => Pick<Dimension, "spawnEntity">;
}

/**
 * One actor lease and the item and placement already transmitted to the client.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
interface Entry {
    readonly Actor: Entity;
    readonly Key: string;
    readonly MaxAmount: number;
    readonly Release: () => void;
}

/**
 * Converts the committed View quaternion to the Canvas rig's X/Y-negated ZYX Euler convention.
 *
 * @category Converting
 * @since 1.0.0
 */
function Angles({ x, y, z, w }: Quaternion): Vector
{
    const sine = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
    const degrees = 180 / Math.PI;
    if (Math.abs(sine) >= 1 - 1e-12)
    {
        return { x: 0,
            y: -Math.sign(sine) * 90,
            z: Math.atan2(2 * (w * z - x * y), 1 - 2 * (x * x + z * z)) * degrees };
    }

    return { x: -Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * degrees,
        y: -Math.asin(sine) * degrees,
        z: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * degrees };
}

/**
 * Orients the captured inventory frame on the same plane and at the same depth as its layout box.
 *
 * @category Constructor
 * @since 1.0.0
 */
function DrawSlot(viewer: Player, view: Layout.View, slot: Layout.Item,
    configuration: Configuration): void
{
    const origin = Layout.Project(view, { X: 0,
        Y: 0 }, slot.Depth);
    const right = Layout.Project(view, { X: view.PixelsPerBlock,
        Y: 0 }, slot.Depth);
    const up = Layout.Project(view, { X: 0,
        Y: -view.PixelsPerBlock }, slot.Depth);
    Canvas.Emit({
        Content: Canvas.Flatten({ Bounds: slot.Bounds,
            Kind: "sprite",
            Particle: InventoryAsset.Slot,
            Tint: "#FFFFFF",
            UV: { Height: Inventory.SlotPixels,
                Width: Inventory.SlotPixels,
                X: 0,
                Y: 0 } }, slot.Clip),
        CreateVariables: configuration.CreateVariables,
        Dimension: view.Dimension,
        Pose: { DepthWrite: configuration.DepthWrite?.() ?? true,
            Orientation: {
                Right: { x: right.x - origin.x,
                    y: right.y - origin.y,
                    z: right.z - origin.z },
                Up: { x: up.x - origin.x,
                    y: up.y - origin.y,
                    z: up.z - origin.z }
            },
            Position: origin,
            Scale: 1 / view.PixelsPerBlock },
        Viewers: [ viewer ]
    });
}

/**
 * Creates an inert per-viewer inventory surface. A holder is hidden by default and equipped with
 * one unit before its audience override is applied. Replacement, dimension exit and disposal
 * release the earlier lease. Canvas marks holders transient so chunks and worlds cannot save them.
 *
 * @category Factory
 * @since 1.0.0
 */
export function CreateSurface(configuration: Configuration): Renderer.SurfaceFactory
{
    return {
        Create: (context: Renderer.SurfaceContext): Renderer.Surface =>
        {
            const viewer = context.Viewer as Player;
            const entries = new Map<number, Entry>();
            let layout: Layout.Result | undefined;
            const release = (id: number): void =>
            {
                const entry = entries.get(id);
                entries.delete(id);
                entry?.Release();
            };

            return {
                Commit: (frame: Renderer.SurfaceFrame): void =>
                {
                    layout = frame.Layout;
                },
                Dispose: (): void =>
                {
                    layout = undefined;
                    for (const id of entries.keys())
                    {
                        release(id);
                    }
                },
                Update: (): void =>
                {
                    const keep = new Set<number>();
                    for (const item of layout?.Items ?? [])
                    {
                        if (item.Hidden || (item.Type !== Kind.Slot && item.Type !== Kind.ItemStack))
                        {
                            continue;
                        }

                        const view = layout!.Views.find(
                            (candidate: Layout.View) => candidate.Id === item.ViewId
                        )!;
                        if (view.Dimension !== viewer.dimension.id ||
                            Math.min(item.Bounds.Width, item.Bounds.Height) <= 0)
                        {
                            continue;
                        }

                        if (item.Type === Kind.Slot)
                        {
                            DrawSlot(viewer, view, item, configuration);
                            continue;
                        }

                        const eye = viewer.getHeadLocation();
                        const location = Layout.Project(view, {
                            X: item.Bounds.X + item.Bounds.Width / 2,
                            Y: item.Bounds.Y + item.Bounds.Height / 2
                        }, item.Depth + Layout.InventoryHalfDepth(item, view.PixelsPerBlock));
                        if (Math.hypot(eye.x - location.x, eye.y - location.y, eye.z - location.z) >
                            Canvas.Defaults.MaxDistance)
                        {
                            continue;
                        }

                        keep.add(item.Id);
                        const request = item.Props.Item as string;
                        const quantity = (item.Props.Quantity as number | undefined) ?? 1;
                        const key = JSON.stringify([ request, item.Props.Presentation, view.Dimension,
                            location, view.Transform.rotation, item.Bounds.Width, item.Bounds.Height,
                            view.PixelsPerBlock ]);
                        const existing = entries.get(item.Id);
                        if (existing?.Key === key && existing.Actor.isValid && quantity <= existing.MaxAmount)
                        {
                            continue;
                        }

                        const { maxAmount, typeId } = configuration.CreateItem(request);
                        if (typeId === "minecraft:air" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/u.test(typeId) ||
                            quantity > maxAmount)
                        {
                            throw new RangeError(
                                `Cannot present ${quantity} × ${request} (native maximum ${maxAmount}).`
                            );
                        }

                        release(item.Id);
                        const presentation = item.Props.Presentation;
                        const block = presentation === "block" ||
                            (presentation === undefined && configuration.BlockType(typeId) !== undefined);
                        const scale = (block ? Inventory.BlockScale : Inventory.FlatScale) *
                            Math.min(item.Bounds.Width, item.Bounds.Height) /
                            (Inventory.IconPixels * view.PixelsPerBlock);
                        if (scale > 16.5)
                        {
                            throw new RangeError("Item is too large for the Canvas holder.");
                        }

                        const actor = configuration.Dimension(view.Dimension).spawnEntity(
                            InventoryAsset.Holder, location);
                        const remove = (): void =>
                        {
                            if (actor.isValid)
                            {
                                actor.remove();
                            }
                        };

                        try
                        {
                            const owned = context.Own(remove);
                            entries.set(item.Id, { Actor: actor,
                                Key: key,
                                MaxAmount: maxAmount,
                                Release: owned });
                            actor.setRotation({ x: 0,
                                y: 180 });
                            const angles = Angles(view.Transform.rotation);
                            actor.setProperty(EntityProperty.Block, block);
                            actor.setProperty(EntityProperty.Pitch, angles.x);
                            actor.setProperty(EntityProperty.Yaw, angles.y);
                            actor.setProperty(EntityProperty.Roll, angles.z);
                            actor.setProperty(EntityProperty.Scale, scale);
                            if (actor.runCommand(`replaceitem entity @s slot.weapon.mainhand 0 ${typeId} 1`)
                                .successCount !== 1)
                            {
                                throw new Error(`Could not equip inventory holder with ${typeId}.`);
                            }

                            viewer.setPropertyOverrideForEntity(actor, EntityProperty.Visible, true);
                        }
                        catch (error)
                        {
                            if (entries.has(item.Id))
                            {
                                release(item.Id);
                            }
                            else
                            {
                                remove();
                            }

                            throw error;
                        }
                    }

                    for (const id of entries.keys())
                    {
                        if (!keep.has(id))
                        {
                            release(id);
                        }
                    }
                }
            };
        }
    };
}
