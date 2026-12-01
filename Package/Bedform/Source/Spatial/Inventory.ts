/**
 * Private Canvas slot frames, native item holders and registered mob previews for spatial React.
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
 * A pack-provided, inert actor with a default-hidden client model and a per-viewer visibility
 * property. Dimensions are the model's extents in blocks at scale one. The actor renders upright.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface MobModel {
    readonly Actor: string;
    readonly Height: number;
    readonly Width: number;
    readonly HalfDepth: number;
    readonly ScaleProperty: string;
    readonly VisibleProperty: string;
}

/**
 * Explicit services and optional mob type registrations. Use the spatial Text surface to draw counts.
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
    readonly MobModels?: Readonly<Record<string, MobModel>>;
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
    Location: Vector;
}

/**
 * A visible actor and the resources needed to present it during this update.
 *
 * @category Model
 * @since 1.0.0
 */
interface Placement {
    readonly Item: Layout.Item;
    readonly View: Layout.View;
    readonly Location: Vector;
    readonly Mob?: MobPlacement;
}

/**
 * Resolved native scale and rotation for a registered mob preview.
 *
 * @category Model
 * @since 1.0.0
 */
interface MobPlacement {
    readonly Model: MobModel;
    readonly Scale: number;
    readonly Yaw: number;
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
    const opacity = slot.Motion?.Opacity ?? 1;
    if (opacity === 0)
    {
        return;
    }

    const origin = Layout.Project(view, { X: 0,
        Y: 0 }, slot.Depth);
    const right = Layout.Project(view, { X: view.PixelsPerBlock,
        Y: 0 }, slot.Depth);
    const up = Layout.Project(view, { X: 0,
        Y: -view.PixelsPerBlock }, slot.Depth);
    Canvas.Emit({
        Content: Canvas.Flatten({ Bounds: slot.Bounds,
            ...(slot.Motion ? { DepthWrite: false } : {}),
            Kind: "sprite",
            Particle: InventoryAsset.Slot,
            Tint: { alpha: opacity, blue: 1, green: 1, red: 1 },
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
 * Computes the final world pose from the renderer's already translated box and committed depth.
 *
 * @category Converting
 * @since 1.0.0
 */
function PlacementOf(item: Layout.Item, view: Layout.View, configuration: Configuration): Placement | undefined
{
    const bounds = item.Bounds;
    const x = bounds.X + bounds.Width / 2;
    const y = bounds.Y + bounds.Height / 2;
    if (item.Type === Kind.ItemStack)
    {
        return { Item: item, View: view, Location: Layout.Project(view, { X: x, Y: y },
            item.Depth + Layout.InventoryHalfDepth(item, view.PixelsPerBlock)) };
    }

    const model = configuration.MobModels?.[item.Props.Type as string];
    if (!model || !Object.hasOwn(configuration.MobModels!, item.Props.Type as string))
    {
        return undefined;
    }

    const rotation = view.Transform.rotation;
    if (Math.abs(rotation.x) > 1e-12 || Math.abs(rotation.z) > 1e-12)
    {
        return undefined;
    }

    const scale = Math.min(bounds.Width / model.Width, bounds.Height / model.Height) / view.PixelsPerBlock;
    if (!Number.isFinite(scale) || scale <= 0 || scale > 16.5)
    {
        return undefined;
    }

    const feet = Layout.Project(view, { X: x, Y: y + model.Height * scale * view.PixelsPerBlock / 2 },
        item.Depth + model.HalfDepth * scale);
    return { Item: item, View: view, Location: feet,
        Mob: { Model: model, Scale: scale, Yaw: -Math.atan2(rotation.y, rotation.w) * 360 / Math.PI } };
}

/**
 * Creates an inert per-viewer surface for slots and native models. Actors are initialized while
 * hidden and made visible with a viewer override. The update retires outgoing models before
 * showing any incoming model. Dimension exit and disposal release the active leases.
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
            let active = true;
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
                    active = false;
                    layout = undefined;
                    for (const id of entries.keys())
                    {
                        release(id);
                    }
                },
                Update: (): void =>
                {
                    if (!active)
                    {
                        return;
                    }

                    const desired = new Map<number, Placement>();
                    const views = new Map(layout?.Views.map((view: Layout.View) => [ view.Id, view ] as const));
                    for (const item of layout?.Items ?? [])
                    {
                        if (item.Hidden ||
                            (item.Type !== Kind.Slot && item.Type !== Kind.ItemStack && item.Type !== Kind.Mob))
                        {
                            continue;
                        }

                        const view = views.get(item.ViewId)!;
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

                        const plan = Layout.NativeModelVisible(item) ? PlacementOf(item, view, configuration)
                            : undefined;
                        if (!plan)
                        {
                            continue;
                        }

                        const eye = viewer.getHeadLocation();
                        const { Location: location } = plan;
                        if (Math.hypot(eye.x - location.x, eye.y - location.y, eye.z - location.z) >
                            Canvas.Defaults.MaxDistance)
                        {
                            continue;
                        }

                        desired.set(item.Id, plan);
                    }

                    for (const id of entries.keys())
                    {
                        if (!desired.has(id))
                        {
                            release(id);
                        }
                    }

                    for (const { Item: item, View: view, Location: location, Mob: mob } of desired.values())
                    {
                        if (!active)
                        {
                            return;
                        }

                        const request = (mob ? item.Props.Type : item.Props.Item) as string;
                        const quantity = (item.Props.Quantity as number | undefined) ?? 1;
                        const key = JSON.stringify([ request, item.Props.Presentation, view.Dimension,
                            view.Transform.rotation, item.Bounds.Width, item.Bounds.Height,
                            view.PixelsPerBlock, mob?.Model.Actor ]);
                        const existing = entries.get(item.Id);
                        if (existing?.Key === key && existing.Actor.isValid && quantity <= existing.MaxAmount)
                        {
                            const previous = existing.Location;
                            if (previous.x !== location.x || previous.y !== location.y || previous.z !== location.z)
                            {
                                existing.Actor.teleport(location);
                                existing.Location = location;
                            }

                            continue;
                        }

                        const native = mob ? undefined : configuration.CreateItem(request);
                        if (native && (native.typeId === "minecraft:air" ||
                            !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/u.test(native.typeId) || quantity > native.maxAmount))
                        {
                            throw new RangeError(
                                `Cannot present ${quantity} × ${request} (native maximum ${native.maxAmount}).`
                            );
                        }

                        release(item.Id);
                        const presentation = item.Props.Presentation;
                        const block = native && (presentation === "block" ||
                            (presentation === undefined && configuration.BlockType(native.typeId) !== undefined));
                        const scale = mob?.Scale ?? (block ? Inventory.BlockScale : Inventory.FlatScale) *
                            Math.min(item.Bounds.Width, item.Bounds.Height) /
                            (Inventory.IconPixels * view.PixelsPerBlock);
                        if (scale > 16.5)
                        {
                            throw new RangeError("Item is too large for the Canvas holder.");
                        }

                        const actor = configuration.Dimension(view.Dimension).spawnEntity(
                            mob?.Model.Actor ?? InventoryAsset.Holder, location);
                        const remove = (): void =>
                        {
                            if (actor.isValid)
                            {
                                actor.remove();
                            }
                        };

                        try
                        {
                            if (!active)
                            {
                                remove();
                                return;
                            }

                            const owned = context.Own(remove);
                            entries.set(item.Id, { Actor: actor,
                                Key: key,
                                Location: location,
                                MaxAmount: native?.maxAmount ?? Infinity,
                                Release: owned });
                            if (mob)
                            {
                                actor.setRotation({ x: 0, y: mob.Yaw });
                                actor.setProperty(mob.Model.ScaleProperty, scale);
                                viewer.setPropertyOverrideForEntity(actor, mob.Model.VisibleProperty, true);
                                continue;
                            }

                            const typeId = native!.typeId;
                            actor.setRotation({ x: 0,
                                y: 180 });
                            const angles = Angles(view.Transform.rotation);
                            actor.setProperty(EntityProperty.Block, block === true);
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

                }
            };
        }
    };
}
