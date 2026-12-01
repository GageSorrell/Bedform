/**
 * Native input routing for spatial widgets: invisible interaction proxies placed at eligible hit
 * points for ordinary Use, explicitly registered items whose native start/release lifecycle drives
 * held gestures, per-player gesture state, revalidation of targeting and access on every native
 * interaction, and cancellation of gestures that lose their item, requirement, access, player,
 * dimension or target, and modal text editors opened from Input and TextArea fields. Imports are
 * inert; Start subscribes and spawns nothing until players aim.
 *
 * @module bedform/Spatial/Interaction
 *
 * @file      Interaction.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "./Layout.js";
import * as Pointer from "./Pointer.js";
import * as Slider from "./Internal/Slider.js";
import * as TextEditor from "./TextEditor.js";
import type * as Types from "./ComponentTypes.js";
import type {
    EntityRaycastHit, HudElement, HudVisibility, Player as NativePlayer, ScreenDisplay
} from "@minecraft/server";
import { Kind } from "./Internal/ComponentKind.js";

/**
 * Interaction value contracts shared with component callback props.
 *
 * @category Model
 * @since 1.0.0
 */
export type { Activation, CancelReason, LocalPoint } from "./ComponentTypes.js";

/**
 * The BedformCanvas entity spawned as an interaction proxy: invisible, noncolliding, gravity-free and
 * damage-immune, with a 0.1-block collision box whose location is its bottom centre.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ProxyType = "bedform_canvas:interaction_proxy" as const;

/**
 * Default router values. Reach is the native entity-interaction reach in blocks from the eye that
 * limits proxy (ordinary Use) activation; it awaits native qualification. PressTicks is how long
 * activation feedback is reported as pressed. ProxyInset moves the proxy from the surface toward the
 * eye, ProxyHalfHeight centres its collision box on the hit point and ProxyTolerance is how far the
 * hit point may move before the proxy is teleported. StopGraceTicks is how many updates a stopped or
 * completed item use waits for a matching release before it is treated as a cancellation.
 *
 * @category Configuration
 * @since 1.0.0
 */
export const Defaults = Object.freeze({
    PressTicks: 4,
    ProxyHalfHeight: 0.05,
    ProxyInset: 0.05,
    ProxyTolerance: 0.01,
    Reach: 3,
    StopGraceTicks: 1
} as const);

/**
 * Dimensions swept at startup for proxies left behind by an earlier session.
 *
 * @category Constant
 * @since 1.0.0
 */
export const SweptDimensions = Object.freeze([
    "minecraft:overworld",
    "minecraft:nether",
    "minecraft:the_end"
] as const);

/**
 * A native item stack; only its type identifier is read.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ItemStack {
    readonly typeId: string;
}

/**
 * The native Entity capabilities used for proxies.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Entity {
    readonly id: string;
    readonly typeId: string;
    readonly isValid: boolean;
    teleport(location: Types.Vector): void;
    remove(): void;
}

/**
 * An entity query by type, as accepted by the native Dimension.getEntities.
 *
 * @category Model
 * @since 1.0.0
 */
export interface EntityQuery {
    readonly type: string;
}

/**
 * The native Dimension capabilities used to spawn proxies and sweep stale ones.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Dimension extends Pointer.Dimension {
    spawnEntity?(identifier: string, location: Types.Vector): Entity;
    getEntities?(query: EntityQuery): ReadonlyArray<Entity>;
}

/**
 * The native Player capabilities used by the router, beyond those of the pointer tracker.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Player extends Pointer.Player {
    readonly dimension: Dimension;
    readonly getEntitiesFromViewDirection?: NativePlayer["getEntitiesFromViewDirection"];
    readonly getGameMode?: NativePlayer["getGameMode"];
    readonly onScreenDisplay?: Pick<ScreenDisplay, "isForcedHidden" | "setHudVisibility">;
}

/**
 * A native event signal.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface Signal<E> {
    subscribe(callback: (event: E) => void): unknown;
    unsubscribe(callback: (event: E) => void): void;
}

/**
 * The native before-event of a player using an entity; setting cancel suppresses native handling.
 *
 * @category Model
 * @since 1.0.0
 */
export interface InteractEvent {
    readonly player: Player;
    readonly target: Entity;
    readonly itemStack?: ItemStack;
    cancel: boolean;
}

/**
 * The native item-use lifecycle after-events: start, release, stop and complete.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ItemUseEvent {
    readonly source: Player;
    readonly itemStack?: ItemStack;
}

/**
 * The native after-event of a player leaving.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LeaveEvent {
    readonly playerId: string;
}

/**
 * The native after-event of a player changing dimension.
 *
 * @category Model
 * @since 1.0.0
 */
export interface DimensionEvent {
    readonly player: Player;
}

export namespace DieEvent
{
    /**
     * The entity that died.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface DeadEntity
    {
        readonly id: string;
        readonly typeId: string;
    }
}

/**
 * The native after-event of an entity dying.
 *
 * @category Model
 * @since 1.0.0
 */
export interface DieEvent {
    readonly deadEntity: DieEvent.DeadEntity;
}

export namespace World
{
    /**
     * Native before-events used by the router.
     *
     * @category Interface
     * @since 1.0.0
     */
    export interface BeforeEvents
    {
        readonly playerInteractWithEntity: Signal<InteractEvent>;
    }

    /**
     * Native after-events used by the router; entityDie is optional.
     *
     * @category Interface
     * @since 1.0.0
     */
    export interface AfterEvents
    {
        readonly itemStartUse: Signal<ItemUseEvent>;
        readonly itemReleaseUse: Signal<ItemUseEvent>;
        readonly itemStopUse: Signal<ItemUseEvent>;
        readonly itemCompleteUse: Signal<ItemUseEvent>;
        readonly playerLeave: Signal<LeaveEvent>;
        readonly playerDimensionChange: Signal<DimensionEvent>;
        readonly playerSpawn?: Signal<DimensionEvent>;
        readonly entityDie?: Signal<DieEvent>;
    }
}

/**
 * The native World capabilities used by the router; native World satisfies it.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface World {
    readonly getAllPlayers: () => ReadonlyArray<Player>;
    readonly getDimension?: (identifier: string) => Dimension | undefined;
    readonly beforeEvents: World.BeforeEvents;
    readonly afterEvents: World.AfterEvents;
}

/**
 * Deferred scheduling; native System satisfies it.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface System {
    readonly run: (callback: () => void) => number;
    readonly clearRun: (id: number) => void;
}

/**
 * Spawns one proxy entity for a player at a location in the player's dimension. The default spawns
 * ProxyType through the player's Dimension.spawnEntity.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface ProxyBackend {
    readonly Spawn: (player: Player, location: Types.Vector) => Entity;
}

/**
 * The committed source and widget ids covered by a stationary native interaction target.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeTarget {
    readonly Source: Pointer.Source;
    readonly Items: ReadonlySet<number>;
}

/**
 * Router configuration. Pointer is a started tracker over the same sources; the router follows its
 * updates. Items are the initially registered gesture items. Reach limits ordinary (proxy) activation
 * and may depend on the player. HeldItem should match the tracker's held-item reader. Proxies false
 * disables following proxy placement. Sweep lists the
 * dimensions searched once at startup for stale proxies; an empty list disables it.
 * FollowProxy can suppress the crosshair-following proxy for a sampled hit supplied by another
 * native targeting backend. It leaves the gesture routes and direct activation available.
 * ResolveTarget maps a stationary native target to its current coverage. Return null for a managed
 * target that is no longer usable, or undefined for an ordinary entity. The resolver must be
 * read-only and is called at capture and dispatch. SuppressCrosshair can keep the native HUD
 * visible when a consumer has turned off its replacement cursor. TextEditor opens the modal editor of
 * an activated Input or TextArea, usually `TextEditor.Create(ServerUI)`; without it, text fields only
 * report OnActivate and the router reports one error.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Configuration {
    readonly World: World;
    readonly System: System;
    readonly Pointer: Pointer.Tracker;
    readonly Items?: Iterable<string>;
    readonly Reach?: number | ((player: Player) => number);
    readonly PressTicks?: number;
    readonly HeldItem?: (player: Player) => string | undefined;
    readonly FollowProxy?: (state: Pointer.State) => boolean;
    readonly Proxies?: false | ProxyBackend;
    readonly ProxyType?: string;
    readonly ResolveTarget?: (entity: Entity) => NativeTarget | null | undefined;
    readonly SuppressCrosshair?: (player: Player) => boolean;
    readonly Sweep?: ReadonlyArray<string>;
    readonly TextEditor?: TextEditor.Editor;
    readonly OnError?: (error: Error) => void;
}

/**
 * One player's active held gesture: the source and control it began on, the gesture item, and the
 * latest local point aimed at on the control's View.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Gesture {
    readonly ViewerId: string;
    readonly Source: Pointer.Source;
    readonly TargetId: number;
    readonly Type: string;
    readonly Part: "content" | "track";
    readonly Item: string;
    readonly Point?: Types.LocalPoint;
}

/**
 * A routed control event as observed by router listeners, with its source and the control's type.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Event extends Types.Activation {
    readonly Source: Pointer.Source;
    readonly Type: string;
}

/**
 * A running interaction router.
 *
 * - Register adds a gesture item (reference counted) and returns its unregistration; unregistering
 *   the item of an active gesture cancels it. Registered answers whether an item is registered.
 * - Gesture and Gestures report active gestures per player.
 * - Pressed lists the players showing pressed feedback on a control: briefly after an activation, and
 *   throughout a held gesture until it is released, stopping or cancelled.
 * - IsActionable reports whether the latest update found a usable control under the crosshair.
 * - Proxy returns a player's current proxy entity.
 * - Activate routes an ordinary Use by a player now, revalidated exactly like a proxy interaction,
 *   and returns whether a control was activated.
 * - Subscribe observes every routed event. Dispose cancels every gesture, removes every proxy,
 *   releases native crosshair suppression and unsubscribes; later Register, Activate and Subscribe throw.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface Router {
    readonly Disposed: boolean;
    readonly Register: (itemType: string) => () => void;
    readonly Registered: (itemType: string | undefined) => boolean;
    readonly Gesture: (viewerId: string) => Gesture | undefined;
    readonly Gestures: () => ReadonlyMap<string, Gesture>;
    readonly IsActionable: (viewerId: string) => boolean;
    readonly Pressed: (source: Pointer.Source, itemId: number) => ReadonlyArray<string>;
    readonly Proxy: (viewerId: string) => Entity | undefined;
    readonly Editing: (viewerId: string) => Editing | undefined;
    readonly Activate: (player: Player) => boolean;
    readonly Subscribe: (listener: (event: Event) => void) => () => void;
    readonly Dispose: () => void;
}

/**
 * Internal state of one active gesture.
 *
 * @category Model
 * @since 1.0.0
 */
interface Active {
    readonly Viewer: Player;
    readonly ViewerId: string;
    readonly Source: Pointer.Source;
    readonly TargetId: number;
    readonly Type: string;
    readonly Part: "content" | "track";
    readonly Item: string;
    readonly Start: Types.Activation;
    readonly ScrollGrab?: number;
    readonly ScrollHorizontal?: boolean;
    Props: Readonly<Record<string, unknown>>;
    Point: Types.LocalPoint | undefined;
    Last: number | Types.LocalPoint | undefined;
    Stopping: number | undefined;
    Release: (() => void) | undefined;
}

/**
 * The text field whose modal editor a player has open: its source and committed layout item.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Editing {
    readonly ViewerId: string;
    readonly Source: Pointer.Source;
    readonly TargetId: number;
    readonly Type: string;
}

/**
 * Internal state of one open text editor; Props follows the field's latest committed props.
 *
 * @category Model
 * @since 1.0.0
 */
interface Edit {
    readonly ViewerId: string;
    readonly Source: Pointer.Source;
    readonly TargetId: number;
    readonly Type: string;
    readonly Activation: Types.Activation;
    Props: Readonly<Record<string, unknown>>;
    Session: TextEditor.Session | undefined;
}

/**
 * Checks whether a component kind is a text field that opens a modal editor.
 *
 * @category Predicate
 * @since 1.0.0
 */
function IsTextField(type: string): boolean
{
    return type === Kind.Input || type === Kind.TextArea;
}

/**
 * One player's proxy and where it was last placed.
 *
 * @category Model
 * @since 1.0.0
 */
interface Placement {
    readonly Entity: Entity;
    readonly Dimension: string;
    Hit: Pointer.Hit;
    Location: Types.Vector;
}

/**
 * Brief pressed feedback of one player on one control.
 *
 * @category Model
 * @since 1.0.0
 */
interface Press {
    readonly Source: Pointer.Source;
    readonly ItemId: number;
    readonly ViewerId: string;
    Until: number;
}

/**
 * Restricts a number to the unit interval.
 *
 * @category Arithmetic
 * @since 1.0.0
 */
function Unit(value: number): number
{
    return Math.min(1, Math.max(0, value));
}

/**
 * Returns a frozen local point.
 *
 * @category Constructor
 * @since 1.0.0
 */
function PointOf(point: Types.LocalPoint): Types.LocalPoint
{
    return Object.freeze({
        X: point.X,
        Y: point.Y
    });
}

/**
 * The value a Slider takes at a local point, clamped at both ends. Stepped sliders align their stops
 * with the thumb's travel. Returns undefined when the slider has no width or valid range.
 *
 * @category Getter
 * @since 1.0.0
 */
export function SliderValue(item: Layout.Item, point: Types.LocalPoint): number | undefined
{
    const minimum = (item.Props.Min as number | undefined) ?? 0;
    const maximum = (item.Props.Max as number | undefined) ?? 1;
    const box = item.Content.Width > 0 ? item.Content : item.Bounds;
    if (!(box.Width > 0) || !Number.isFinite(minimum) || !Number.isFinite(maximum) || !(maximum > minimum))
    {
        return undefined;
    }

    const step = item.Props.Step as number | undefined;
    const inset = step === undefined ? 0 : Slider.Inset(box.Width, box.Height);
    const travel = box.Width - 2 * inset;
    const fraction = travel > 0 ? (point.X - box.X - inset) / travel
        : Number(point.X >= box.X + inset);
    return Slider.ValueAt(minimum, maximum, fraction, step);
}

/**
 * Returns the scroll offset requested by a click. An arrow moves 16 pixels, a rail click centers the
 * thumb on the point, and a thumb click keeps the committed offset. A held gesture instead supplies
 * its grab point on the thumb so movement preserves where it was grabbed.
 *
 * @category Getter
 * @since 1.0.0
 */
export function ScrollOffset(
    item: Layout.Item,
    point: Types.LocalPoint,
    grab?: number
): Types.LocalPoint | undefined
{
    const bar = item.Scrollbar;
    const range = item.ScrollRange;
    const scroll = item.Scroll;
    if (!bar || !range || !scroll)
    {
        return undefined;
    }

    const horizontal = item.Props.Orientation === "horizontal";
    const axis = horizontal ? "X" : "Y";
    const size = horizontal ? "Width" : "Height";
    const relative = point[axis] - bar.Rail[axis];
    const length = bar.Thumb[size];
    const travel = bar.Rail[size] - length;
    let next: number;
    if (grab === undefined && bar.Start && (relative < 0 || relative >= bar.Rail[size]))
    {
        next = scroll[axis] + (relative < 0 ? -16 : 16);
    }
    else if (travel <= 0)
    {
        next = range[axis] * Unit(relative / bar.Rail[size]);
    }
    else if (grab === undefined && point[axis] >= bar.Thumb[axis] && point[axis] < bar.Thumb[axis] + length)
    {
        next = scroll[axis];
    }
    else
    {
        next = range[axis] * Unit((relative - Math.min(length, grab ?? length / 2)) / travel);
    }

    return PointOf({ ...scroll,
        [axis]: Math.min(range[axis], Math.max(0, next)) });
}

/**
 * Captures the cursor's thumb-relative grab point. A rail press grabs the center after moving there;
 * arrow presses apply a single step and never turn into drags.
 *
 * @category Getter
 * @since 1.0.0
 */
function ScrollGrab(item: Layout.Item, point: Types.LocalPoint): number | undefined
{
    const bar = item.Scrollbar;
    if (!bar)
    {
        return undefined;
    }

    const horizontal = item.Props.Orientation === "horizontal";
    const axis = horizontal ? "X" : "Y";
    const size = horizontal ? "Width" : "Height";
    if (point[axis] < bar.Rail[axis] || point[axis] >= bar.Rail[axis] + bar.Rail[size])
    {
        return undefined;
    }

    const grab = point[axis] - bar.Thumb[axis];
    return grab >= 0 && grab < bar.Thumb[size] ? grab : bar.Thumb[size] / 2;
}

/**
 * Checks whether a committed item has been clipped entirely out of its ScrollView viewport.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Clipped(item: Layout.Item, part: "content" | "track"): boolean
{
    const box = part === "track" && item.Track ? item.Track : item.Bounds;
    const clip = item.Clip;
    if (!clip)
    {
        return false;
    }

    const width = Math.min(box.X + box.Width, clip.X + clip.Width) - Math.max(box.X, clip.X);
    const height = Math.min(box.Y + box.Height, clip.Y + clip.Height) - Math.max(box.Y, clip.Y);
    return !(width > 0 && height > 0);
}

/**
 * Checks whether a gesture continuously sets a value while dragged.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Drags(type: string, part: "content" | "track"): boolean
{
    return part === "track" || type === Kind.Slider;
}

/**
 * Checks two change values for equality.
 *
 * @category Predicate
 * @since 1.0.0
 */
function Same(a: number | Types.LocalPoint | undefined, b: number | Types.LocalPoint | undefined): boolean
{
    if (typeof a === "object" && typeof b === "object")
    {
        return a.X === b.X && a.Y === b.Y;
    }

    return a === b;
}

/**
 * Evaluates whether access policies still permit a player who is not currently aiming at the
 * control: a lock to another player, a zero player limit or a rejecting predicate deny. Controllers
 * report the settings currently in effect, which the tracker's admission has already applied.
 *
 * @category Validation
 * @since 1.0.0
 */
function Permitted(policies: ReadonlyArray<Types.AccessPolicy>, viewerId: string): boolean
{
    for (const policy of policies)
    {
        if ((policy.LockedTo !== undefined && policy.LockedTo !== viewerId) || policy.MaxPlayers === 0)
        {
            return false;
        }

        if (typeof policy.Allows === "function")
        {
            try
            {
                if (policy.Allows(viewerId) !== true)
                {
                    return false;
                }
            }
            catch
            {
                return false;
            }
        }
    }

    return true;
}

/**
 * Starts an interaction router over a started pointer tracker.
 *
 * Ordinary Use: after every tracker update, each player aiming at an eligible control within reach,
 * holding no registered gesture item and not in a gesture gets one proxy entity on the hit point.
 * The native event captures the ray, widget identity and local point within the native target's
 * committed coverage. Dispatch revalidates that hit from the current eye and reserves admission.
 * A valid Use activates the control: OnActivate, then the control's change callback
 * (Toggle OnChange with the inverted Checked, Slider OnChange with the value at the hit point, or a
 * ScrollView track's OnScroll), with brief pressed feedback and an observed-Use pointer press. It never
 * reports a release.
 *
 * Text fields: activating an Input or TextArea, by Use or by a registered item's release over it,
 * opens the configured TextEditor for that player instead, unless the player already has one open.
 * The field receives OnFocus, then OnInput for each draft, OnChange with a confirmed value, and
 * OnBlur with the outcome. Every update closes an editor whose player left ("disconnect") or whose
 * field was removed, hidden, disabled, pointer-disabled or lost the player's audience ("removed");
 * Dispose closes the rest ("disposed").
 *
 * Registered items: the native item-use start of a registered item on an eligible control (no reach
 * limit, no proxy) begins that player's gesture with OnUseStart. Sliders and ScrollView tracks set
 * their value at the start and follow the ray across the control's plane on every update. OnUseMove
 * receives changed points for any opted-in control while the gesture is held. A track
 * gesture keeps a hover scrollbar shown. The native release ends it with OnUseRelease and, for other
 * controls still aimed at and eligible, an activation. A stop or completion that no release follows
 * within StopGraceTicks updates is a cancellation. Each player's gesture is independent and changes
 * are delivered in update order, gesture by gesture.
 *
 * Every update revalidates each gesture and cancels it with OnCancel when the player left, died or
 * changed dimension, lost the root's audience, the control was removed, hidden, clipped out or lost
 * its track, the held item changed, a required item no longer matches, the control was disabled, or
 * access is lost (admission while aimed at, otherwise locks, predicates and zero limits).
 *
 * @throws { TypeError } If required services or options are invalid.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Start(configuration: Configuration): Router
{
    const world = configuration?.World;
    if (
        !configuration ||
        typeof world?.getAllPlayers !== "function" ||
        typeof world.beforeEvents?.playerInteractWithEntity?.subscribe !== "function" ||
        typeof world.afterEvents?.itemStartUse?.subscribe !== "function" ||
        typeof configuration.System?.run !== "function" ||
        typeof configuration.System.clearRun !== "function" ||
        !configuration.Pointer ||
        configuration.Pointer.Disposed ||
        typeof configuration.Pointer.Subscribe !== "function" ||
        typeof configuration.Pointer.Probe !== "function" ||
        typeof configuration.Pointer.CaptureUse !== "function" ||
        typeof configuration.Pointer.RevalidateUse !== "function" ||
        typeof configuration.Pointer.AdmitUse !== "function"
    )
    {
        throw new TypeError("Interaction.Start requires World events, System and a running Pointer tracker.");
    }

    for (const key of [ "HeldItem", "OnError" ] as const)
    {
        if (configuration[key] !== undefined && typeof configuration[key] !== "function")
        {
            throw new TypeError(`Interaction ${key} must be a function.`);
        }
    }

    const reachOption = configuration.Reach ?? Defaults.Reach;
    if (typeof reachOption !== "function" && !(typeof reachOption === "number" && reachOption > 0))
    {
        throw new TypeError("Interaction Reach must be a positive number or a function.");
    }

    const pressTicks = configuration.PressTicks ?? Defaults.PressTicks;
    if (!Number.isSafeInteger(pressTicks) || pressTicks <= 0)
    {
        throw new TypeError("Interaction PressTicks must be a positive integer.");
    }

    const backend = configuration.Proxies;
    if (backend !== undefined && backend !== false && typeof backend?.Spawn !== "function")
    {
        throw new TypeError("Interaction Proxies must be false or a backend with Spawn.");
    }

    for (const key of [ "FollowProxy", "ResolveTarget" ] as const)
    {
        if (configuration[key] !== undefined && typeof configuration[key] !== "function")
        {
            throw new TypeError(`Interaction ${key} must be a function.`);
        }
    }

    const proxyType = configuration.ProxyType ?? ProxyType;
    if (typeof proxyType !== "string" || !proxyType)
    {
        throw new TypeError("Interaction ProxyType must be a nonempty string.");
    }

    if (configuration.TextEditor !== undefined && typeof configuration.TextEditor !== "function")
    {
        throw new TypeError("Interaction TextEditor must be a function.");
    }

    const options = Object.freeze({ ...configuration });
    const tracker = options.Pointer;
    const registry = new Map<string, number>();
    const gestures = new Map<string, Active>();
    const edits = new Map<string, Edit>();
    const proxies = new Map<string, Placement>();
    const actionableViewers = new Set<string>();
    const hiddenCrosshairs = new Map<string, Player>();
    const dead = new Set<string>();
    // Use the native enum values without loading the Bedrock-only module in Node consumers.
    const crosshair: HudElement.Crosshair = 4;
    const hide: HudVisibility.Hide = 0;
    const reset: HudVisibility.Reset = 1;
    const pending = new Map<string, Set<Pointer.State>>();
    const presses = new Map<string, Press>();
    const listeners = new Set<(event: Event) => void>();
    const reported = new Set<string>();
    const unsubscribers: Array<() => void> = [];
    let active = new Set<string>();
    let tick = 0;
    let closed = false;

    const raise = (key: string, error: unknown): void =>
    {
        active.add(key);
        if (reported.has(key))
        {
            return;
        }

        reported.add(key);
        try
        {
            options.OnError?.(error instanceof Error ? error : new Error(String(error)));
        }
        catch
        {
            /* Diagnostics cannot interrupt input routing. */
        }
    };

    const report = (error: unknown): void =>
    {
        try
        {
            options.OnError?.(error instanceof Error ? error : new Error(String(error)));
        }
        catch
        {
            /* Diagnostics cannot interrupt input routing. */
        }
    };

    const reach = (player: Player): number =>
    {
        const value = typeof reachOption === "function" ? reachOption(player) : reachOption;
        return typeof value === "number" && value > 0 ? value : 0;
    };

    const held = (player: Player): string | undefined =>
    {
        const value = (options.HeldItem ?? Pointer.HeldItem)(player);
        return typeof value === "string" ? value : undefined;
    };

    const registered = (itemType: string | undefined): boolean =>
        itemType !== undefined && (registry.get(itemType) ?? 0) > 0;

    for (const item of options.Items ?? [])
    {
        if (typeof item !== "string" || !item)
        {
            throw new TypeError("Interaction Items must be nonempty item type identifiers.");
        }

        registry.set(item, (registry.get(item) ?? 0) + 1);
    }

    /* Calls one control callback, isolating its failure. */
    const call = (props: Readonly<Record<string, unknown>>, key: string, ...values: Array<unknown>): void =>
    {
        const callback = props[key];
        if (typeof callback !== "function")
        {
            return;
        }

        try
        {
            (callback as (...values: Array<unknown>) => void)(...values);
        }
        catch (error)
        {
            report(new Error(`Spatial ${key} callback failed.`, { cause: error }));
        }
    };

    const emit = (event: Event): void =>
    {
        for (const listener of [ ...listeners ])
        {
            try
            {
                listener(event);
            }
            catch (error)
            {
                report(new Error("Interaction listener failed.", { cause: error }));
            }
        }
    };

    /* Builds a frozen activation and its listener event. */
    const eventOf = (
        kind: Types.Activation["Kind"],
        viewerId: string,
        source: Pointer.Source,
        target: Pick<Layout.Item, "Id" | "Type">,
        part: "content" | "track",
        extra: Partial<Pick<Types.Activation, "Point" | "Item" | "Reason">> = {}
    ): Event => Object.freeze({
        Kind: kind,
        Part: part,
        Source: source,
        TargetId: target.Id,
        Type: target.Type,
        ViewerId: viewerId,
        ...(extra.Point ? { Point: PointOf(extra.Point) } : {}),
        ...(extra.Item === undefined ? {} : { Item: extra.Item }),
        ...(extra.Reason === undefined ? {} : { Reason: extra.Reason })
    });

    /* Strips the listener-only fields from an event before it reaches a component callback. */
    const activationOf = (event: Event): Types.Activation => Object.freeze({
        Kind: event.Kind,
        TargetId: event.TargetId,
        ViewerId: event.ViewerId,
        ...(event.Part === undefined ? {} : { Part: event.Part }),
        ...(event.Point === undefined ? {} : { Point: event.Point }),
        ...(event.Item === undefined ? {} : { Item: event.Item }),
        ...(event.Reason === undefined ? {} : { Reason: event.Reason })
    });

    /* Delivers a control's value change for a point: slider value, scroll offset or toggle inversion. */
    const change = (
        item: Layout.Item,
        part: "content" | "track",
        point: Types.LocalPoint | undefined,
        activation: Types.Activation
    ): number | Types.LocalPoint | undefined =>
    {
        if (part === "track")
        {
            const offset = point && ScrollOffset(item, point);
            if (offset)
            {
                call(item.Props, "OnScroll", offset, activation);
            }

            return offset;
        }

        if (item.Type === Kind.Slider)
        {
            const value = point && SliderValue(item, point);
            if (value !== undefined)
            {
                call(item.Props, "OnChange", value, activation);
            }

            return value;
        }

        if (item.Type === Kind.Toggle)
        {
            call(item.Props, "OnChange", item.Props.Checked !== true, activation);
        }

        return undefined;
    };

    const press = (hit: Pointer.Hit, viewerId: string): void =>
    {
        const source = hit.Source;
        const itemId = hit.Control!.Id;
        const key = `${viewerId}\u0000${itemId}`;
        const existing = presses.get(key);
        if (existing && existing.Source === source)
        {
            existing.Until = tick + pressTicks;
        }
        else
        {
            presses.set(key, {
                ItemId: itemId,
                Source: source,
                Until: tick + pressTicks,
                ViewerId: viewerId
            });
        }

        try
        {
            tracker.Press(viewerId, hit);
        }
        catch
        {
            /* A disposed tracker shows no line feedback. */
        }
    };

    /* Ends an open editor once, reporting its outcome to the field's latest OnBlur. */
    const finish = (entry: Edit, outcome: Types.EditOutcome): void =>
    {
        if (edits.get(entry.ViewerId) !== entry)
        {
            return;
        }

        edits.delete(entry.ViewerId);
        call(entry.Props, "OnBlur", outcome, entry.Activation);
    };

    /* Ends an open editor from the server side and dismisses its form. */
    const abort = (entry: Edit, outcome: Types.EditOutcome): void =>
    {
        finish(entry, outcome);
        try
        {
            entry.Session?.Close();
        }
        catch (error)
        {
            report(new Error(`Interaction could not close the editor of ${entry.ViewerId}.`,
                { cause: error }));
        }
    };

    /* Resolves the editor's current field before publishing drafts or a result. */
    const editTarget = (entry: Edit): Layout.Item | undefined =>
    {
        const layout = entry.Source.Layout;
        const item = layout && tracker.Sources().includes(entry.Source)
            ? layout.Items.find((candidate: Layout.Item) => candidate.Id === entry.TargetId)
            : undefined;
        return item && Layout.InputAvailable(item) && item.Type === entry.Type &&
            item.Props.Disabled !== true && item.Pointer.Enabled !== false &&
            Array.isArray(entry.Source.Audience) && entry.Source.Audience.includes(entry.ViewerId)
            ? item
            : undefined;
    };

    /* Opens the modal editor of an activated text field, at most one per player. */
    const edit = (state: Pointer.State, control: Layout.Item, activation: Types.Activation): void =>
    {
        const viewerId = state.ViewerId;
        const editor = options.TextEditor;
        if (!editor)
        {
            raise("editor", new Error("Text fields need an Interaction TextEditor to open an editor."));
            return;
        }

        const player = players().get(viewerId);
        if (!player || edits.has(viewerId))
        {
            return;
        }

        const props = control.Props;
        const entry: Edit = {
            Activation: activation,
            Props: props,
            Session: undefined,
            Source: state.Hit.Source,
            TargetId: control.Id,
            Type: control.Type,
            ViewerId: viewerId
        };
        edits.set(viewerId, entry);
        call(props, "OnFocus", activation);
        if (edits.get(viewerId) !== entry)
        {
            return;
        }

        const placeholder = typeof props.Placeholder === "string" && props.Placeholder
            ? props.Placeholder : undefined;
        try
        {
            entry.Session = editor(Object.freeze({
                Label: (props.EditorLabel as string | undefined) || placeholder ||
                    TextEditor.DefaultText.Label,
                Multiline: control.Type === Kind.TextArea,
                OnInput: (value: string): void =>
                {
                    const target = edits.get(viewerId) === entry ? editTarget(entry) : undefined;
                    if (target)
                    {
                        entry.Props = target.Props;
                        call(entry.Props, "OnInput", value, activation);
                    }
                },
                Player: player,
                Title: (props.EditorTitle as string | undefined) || TextEditor.DefaultText.Title,
                Value: props.Value as string,
                ...(placeholder === undefined ? {} : { Placeholder: placeholder }),
                ...(typeof props.MaxLength === "number" ? { MaxLength: props.MaxLength } : {})
            }));
        }
        catch (error)
        {
            report(new Error(`Interaction could not open the editor of ${viewerId}.`, { cause: error }));
            finish(entry, "error");
            return;
        }

        entry.Session.Result.then((result: TextEditor.Result): void =>
        {
            if (edits.get(viewerId) !== entry)
            {
                return;
            }

            const target = editTarget(entry);
            if (!target)
            {
                finish(entry, "removed");
                return;
            }

            entry.Props = target.Props;
            if (result.Outcome === "confirm")
            {
                call(entry.Props, "OnChange", result.Value, activation);
            }
            else if (result.Outcome === "error")
            {
                report(new Error(`The editor of ${viewerId} failed.`, { cause: result.Error }));
            }

            finish(entry, result.Outcome);
        }, (error: unknown): void =>
        {
            report(new Error(`The editor of ${viewerId} failed.`, { cause: error }));
            finish(entry, "error");
        });
    };

    /* Activates the eligible control of a fresh probe. */
    const activate = (state: Pointer.State, point: Types.LocalPoint = state.Hit.Point): void =>
    {
        const control = state.Hit.Control!;
        const event = eventOf("activate", state.ViewerId, state.Hit.Source, control, state.Hit.Part,
            { Point: point });
        const activation = activationOf(event);
        press(state.Hit, state.ViewerId);
        emit(event);
        call(control.Props, "OnActivate", activation);
        if (IsTextField(control.Type))
        {
            edit(state, control, activation);
        }
        else
        {
            change(control, state.Hit.Part, point, activation);
        }
    };

    const removeProxy = (viewerId: string): void =>
    {
        const placement = proxies.get(viewerId);
        if (!placement)
        {
            return;
        }

        proxies.delete(viewerId);
        try
        {
            if (placement.Entity.isValid)
            {
                placement.Entity.remove();
            }
        }
        catch (error)
        {
            report(new Error(`Interaction could not remove the proxy of ${viewerId}.`, { cause: error }));
        }
    };

    const cancel = (gesture: Active, reason: Types.CancelReason): void =>
    {
        if (gestures.get(gesture.ViewerId) !== gesture)
        {
            return;
        }

        gestures.delete(gesture.ViewerId);
        gesture.Release?.();
        const event = eventOf("cancel", gesture.ViewerId, gesture.Source, {
            Id: gesture.TargetId,
            Type: gesture.Type
        }, gesture.Part, {
            Item: gesture.Item,
            Point: gesture.Point,
            Reason: reason
        });
        emit(event);
        call(gesture.Props, "OnCancel", activationOf(event));
    };

    const cancelPlayer = (viewerId: string, reason: Types.CancelReason): void =>
    {
        const gesture = gestures.get(viewerId);
        if (gesture)
        {
            cancel(gesture, reason);
        }
    };

    /* Finds a gesture's control in its source's current layout, or why it is gone. */
    const locate = (gesture: Active): Layout.Item | Types.CancelReason =>
    {
        const source = gesture.Source;
        const layout = source.Layout;
        if (!layout || !tracker.Sources().includes(source))
        {
            return "removed";
        }

        if (!Array.isArray(source.Audience) || !source.Audience.includes(gesture.ViewerId))
        {
            return "audience";
        }

        const item = layout.Items.find((entry: Layout.Item) => entry.Id === gesture.TargetId);
        if (
            !item ||
            !Layout.InputAvailable(item) ||
            item.Type !== gesture.Type ||
            (gesture.Part === "track" && (!item.Track ||
                (item.Props.Orientation === "horizontal") !== gesture.ScrollHorizontal)) ||
            Clipped(item, gesture.Part)
        )
        {
            return "removed";
        }

        return item;
    };

    /* Revalidates one gesture; returns its control, or the reason it must be cancelled. */
    const validate = (
        gesture: Active,
        player: Player | undefined,
        state: Pointer.State | undefined
    ): Layout.Item | Types.CancelReason =>
    {
        if (!player || player.isValid !== true)
        {
            return "disconnect";
        }

        const item = locate(gesture);
        if (typeof item === "string")
        {
            return item;
        }

        gesture.Props = item.Props;
        const view = gesture.Source.Layout!.Views.find((entry: Layout.View) => entry.Id === item.ViewId);
        if (!view || view.Dimension !== player.dimension.id)
        {
            return "dimension";
        }

        const holding = held(player);
        if (holding !== gesture.Item || !registered(holding))
        {
            return "item";
        }

        if (item.Pointer.Enabled === false || item.Props.Disabled === true)
        {
            return "disabled";
        }

        if (item.RequiredItems.some((required: string) => required !== holding))
        {
            return "requirement";
        }

        const aiming =
            !!state && state.Hit.Source === gesture.Source && Pointer.SubjectOf(state.Hit).Id === item.Id;
        if (aiming)
        {
            if (state.Denial === "access" || state.Denial === "distance")
            {
                return state.Denial;
            }
        }
        else if (!Permitted(item.Access, gesture.ViewerId))
        {
            return "access";
        }

        return item;
    };

    /* Follows a drag gesture's ray across its control's plane and delivers changed values. */
    const drag = (gesture: Active, item: Layout.Item): void =>
    {
        const ray = tracker.Ray(gesture.Viewer);
        const view = gesture.Source.Layout?.Views.find((entry: Layout.View) => entry.Id === item.ViewId);
        const intersection = ray && view ? Pointer.Intersect(view, ray, true) : undefined;
        if (!intersection)
        {
            return;
        }

        const previous = gesture.Point;
        gesture.Point = PointOf(intersection.Point);
        if (previous?.X !== gesture.Point.X || previous.Y !== gesture.Point.Y)
        {
            const activation: Types.Activation = Object.freeze({ ...gesture.Start,
                Kind: "useMove",
                Point: gesture.Point });
            call(item.Props, "OnUseMove", activation);
            if (gestures.get(gesture.ViewerId) !== gesture)
            {
                return;
            }
        }
        const ungrabbed = gesture.Part === "track" && gesture.ScrollGrab === undefined;
        if (!Drags(gesture.Type, gesture.Part) || ungrabbed)
        {
            return;
        }

        const value =
            gesture.Part === "track"
                ? ScrollOffset(item, gesture.Point, gesture.ScrollGrab)
                : SliderValue(item, gesture.Point);
        if (value === undefined || Same(value, gesture.Last))
        {
            return;
        }

        gesture.Last = value;
        const activation = Object.freeze({ ...gesture.Start,
            Point: gesture.Point });
        call(item.Props, gesture.Part === "track" ? "OnScroll" : "OnChange", value, activation);
    };

    const players = (): Map<string, Player> =>
    {
        const online = new Map<string, Player>();
        try
        {
            for (const player of world.getAllPlayers())
            {
                if (player && player.isValid === true && typeof player.id === "string" && player.id)
                {
                    online.set(player.id, player);
                }
            }
        }
        catch (error)
        {
            raise("players", new Error("Interaction could not read players.", { cause: error }));
        }

        return online;
    };

    /* Places, moves or removes each player's proxy to match its current eligible hit. */
    const place = (online: ReadonlyMap<string, Player>, states: ReadonlyMap<string, Pointer.State>): void =>
    {
        for (const id of [ ...proxies.keys() ])
        {
            if (!online.has(id))
            {
                removeProxy(id);
            }
        }

        if (backend === false)
        {
            return;
        }

        for (const [ id, player ] of online)
        {
            try
            {
                const state = states.get(id);
                const wanted =
                    !!state &&
                    state.Eligible &&
                    !gestures.has(id) &&
                    !registered(state.Input.HeldItem) &&
                    state.Hit.Distance <= reach(player) &&
                    options.FollowProxy?.(state) !== false;
                if (!wanted)
                {
                    removeProxy(id);
                    continue;
                }

                const direction = state.Ray.Direction;
                const length = Math.hypot(direction.x, direction.y, direction.z);
                const inset = Math.min(Defaults.ProxyInset, state.Hit.Distance) / length;
                const location = Object.freeze({
                    x: state.Hit.Position.x - direction.x * inset,
                    y: state.Hit.Position.y - direction.y * inset - Defaults.ProxyHalfHeight,
                    z: state.Hit.Position.z - direction.z * inset
                });
                const existing = proxies.get(id);
                if (existing && (!existing.Entity.isValid || existing.Dimension !== player.dimension.id))
                {
                    removeProxy(id);
                }

                const current = proxies.get(id);
                if (current)
                {
                    const moved = Math.hypot(
                        current.Location.x - location.x,
                        current.Location.y - location.y,
                        current.Location.z - location.z
                    );
                    if (moved > Defaults.ProxyTolerance)
                    {
                        current.Entity.teleport(location);
                        current.Location = location;
                    }

                    current.Hit = state.Hit;
                    continue;
                }

                const entity = backend
                    ? backend.Spawn(player, location)
                    : player.dimension.spawnEntity?.(proxyType, location);
                if (!entity)
                {
                    throw new Error(`Dimension ${player.dimension.id} cannot spawn ${proxyType}.`);
                }

                proxies.set(id, {
                    Dimension: player.dimension.id,
                    Entity: entity,
                    Hit: state.Hit,
                    Location: location
                });
            }
            catch (error)
            {
                raise(`proxy:${id}`, new Error(`Interaction could not place the proxy of ${id}.`,
                    { cause: error }));
            }
        }
    };

    const update = (states: ReadonlyMap<string, Pointer.State>): void =>
    {
        if (closed)
        {
            return;
        }

        tick++;
        active = new Set();
        const online = players();
        for (const gesture of [ ...gestures.values() ])
        {
            try
            {
                if (gesture.Stopping !== undefined && tick > gesture.Stopping + Defaults.StopGraceTicks)
                {
                    cancel(gesture, "stop");
                    continue;
                }

                const result = validate(gesture, online.get(gesture.ViewerId), states.get(gesture.ViewerId));
                if (typeof result === "string")
                {
                    cancel(gesture, result);
                }
                else if (gesture.Stopping === undefined)
                {
                    drag(gesture, result);
                }
            }
            catch (error)
            {
                report(new Error(`Interaction could not update the gesture of ${gesture.ViewerId}.`,
                    { cause: error }));
                cancel(gesture, "removed");
            }
        }

        for (const entry of [ ...edits.values() ])
        {
            if (!online.has(entry.ViewerId))
            {
                abort(entry, "disconnect");
                continue;
            }

            const item = editTarget(entry);
            if (!item)
            {
                abort(entry, "removed");
                continue;
            }

            entry.Props = item.Props;
        }

        for (const [ key, entry ] of presses)
        {
            if (entry.Until <= tick || !online.has(entry.ViewerId))
            {
                presses.delete(key);
            }
        }

        place(online, states);
        actionableViewers.clear();
        for (const [ id, player ] of online)
        {
            try
            {
                const state = states.get(id);
                const display = player.onScreenDisplay;
                const canUse = actionable(player, state);
                if (canUse)
                {
                    actionableViewers.add(id);
                }

                if (display && canUse && options.SuppressCrosshair?.(player) !== false)
                {
                    if (!display.isForcedHidden(crosshair))
                    {
                        display.setHudVisibility(hide, [ crosshair ]);
                        hiddenCrosshairs.set(id, player);
                    }
                }
                else
                {
                    restoreCrosshair(id);
                }
            }
            catch (error)
            {
                restoreCrosshair(id);
                raise(`crosshair:${id}`, new Error(`Interaction could not update the crosshair of ${id}.`,
                    { cause: error }));
            }
        }

        for (const key of [ ...reported ])
        {
            if (!active.has(key))
            {
                reported.delete(key);
            }
        }
    };

    const eligible = (state: Pointer.State | undefined, player: Player): state is Pointer.State =>
        state?.Eligible === true && state.Hit.Distance <= reach(player);

    const use = (player: Player, state: Pointer.State | undefined, point?: Types.LocalPoint): boolean =>
    {
        if (closed || !eligible(state, player) || !tracker.AdmitUse(state))
        {
            return false;
        }

        activate(state, point);
        return true;
    };

    const covers = (player: Player, entity: Entity, hit: Pointer.Hit,
        anchor: NativeTarget | null | undefined): boolean =>
    {
        const control = hit.Control;
        if (!control || !entity.isValid)
        {
            return false;
        }

        if (entity.typeId !== proxyType)
        {
            return anchor?.Source === hit.Source && anchor.Items.has(control.Id);
        }

        const proxy = proxies.get(player.id);
        return proxy !== undefined && proxy.Entity.id === entity.id &&
            proxy.Dimension === player.dimension.id && proxy.Hit.Source === hit.Source &&
            proxy.Hit.View.Id === hit.View.Id && proxy.Hit.Control?.Id === control.Id &&
            proxy.Hit.Control.Type === control.Type && proxy.Hit.Part === hit.Part;
    };

    const actionable = (player: Player, state: Pointer.State | undefined): boolean =>
    {
        const control = state?.Hit.Control;
        if (!state?.Eligible || !control || dead.has(player.id) ||
            player.getGameMode?.() === "Spectator")
        {
            return false;
        }

        const hit = state.Hit;
        const gesture = gestures.get(player.id);
        if (gesture)
        {
            return gesture.Stopping === undefined && gesture.Source === hit.Source &&
                gesture.TargetId === control.Id && gesture.Part === hit.Part;
        }

        if (registered(state.Input.HeldItem))
        {
            return true;
        }

        const distance = reach(player);
        if (hit.Distance > distance)
        {
            return false;
        }

        const hits = player.getEntitiesFromViewDirection?.({ maxDistance: distance });
        const nativeHit = hits?.sort((left: EntityRaycastHit, right: EntityRaycastHit) =>
            left.distance - right.distance)[0]?.entity;
        return nativeHit !== undefined && covers(player, nativeHit, hit,
            nativeHit.typeId === proxyType ? undefined : options.ResolveTarget?.(nativeHit));
    };

    const restoreCrosshair = (id: string): void =>
    {
        const player = hiddenCrosshairs.get(id);
        if (!player)
        {
            return;
        }

        try
        {
            if (player.isValid)
            {
                player.onScreenDisplay?.setHudVisibility(reset, [ crosshair ]);
            }

            hiddenCrosshairs.delete(id);
        }
        catch (error)
        {
            raise(`crosshair:${id}`, new Error(`Interaction could not restore the crosshair of ${id}.`,
                { cause: error }));
        }
    };

    const startUse = (event: ItemUseEvent): void =>
    {
        const player = event.source;
        const item = event.itemStack?.typeId;
        if (closed || !player || player.isValid !== true)
        {
            return;
        }

        cancelPlayer(player.id, "replaced");
        if (!registered(item))
        {
            return;
        }

        const state = tracker.Probe(player);
        const control = state?.Hit.Control;
        if (!state || !state.Eligible || !control)
        {
            return;
        }

        const part = state.Hit.Part;
        const start = eventOf("useStart", player.id, state.Hit.Source, control, part, {
            Item: item,
            Point: state.Hit.Point
        });
        const gesture: Active = {
            Item: item!,
            Last: undefined,
            Part: part,
            Point: PointOf(state.Hit.Point),
            Props: control.Props,
            Release: undefined,
            ...(part === "track" ? { ScrollGrab: ScrollGrab(control, state.Hit.Point),
                ScrollHorizontal: control.Props.Orientation === "horizontal" } : {}),
            Source: state.Hit.Source,
            Start: activationOf(start),
            Stopping: undefined,
            TargetId: control.Id,
            Type: control.Type,
            Viewer: player,
            ViewerId: player.id
        };
        gestures.set(player.id, gesture);
        removeProxy(player.id);
        if (part === "track")
        {
            try
            {
                gesture.Release = tracker.Retain(player.id, state.Hit.Source, control.Id);
            }
            catch (error)
            {
                report(new Error("Interaction could not retain the hover scrollbar.", { cause: error }));
            }
        }

        emit(start);
        call(control.Props, "OnUseStart", gesture.Start);
        if (gestures.get(player.id) === gesture && Drags(control.Type, part))
        {
            gesture.Last = change(control, part, state.Hit.Point, gesture.Start);
        }
    };

    const releaseUse = (event: ItemUseEvent): void =>
    {
        const player = event.source;
        const gesture = player ? gestures.get(player.id) : undefined;
        if (closed || !gesture)
        {
            return;
        }

        if (event.itemStack !== undefined && event.itemStack.typeId !== gesture.Item)
        {
            cancel(gesture, "item");
            return;
        }

        const result = validate(gesture, player, tracker.Get(player.id));
        if (typeof result === "string")
        {
            cancel(gesture, result);
            return;
        }

        drag(gesture, result);
        if (gestures.get(player.id) !== gesture)
        {
            return;
        }

        gestures.delete(player.id);
        gesture.Release?.();
        const release = eventOf("useRelease", player.id, gesture.Source, result, gesture.Part, {
            Item: gesture.Item,
            Point: gesture.Point
        });
        emit(release);
        call(result.Props, "OnUseRelease", activationOf(release));
        if (!Drags(gesture.Type, gesture.Part))
        {
            const state = tracker.Probe(player);
            if (
                state?.Eligible &&
                state.Hit.Source === gesture.Source &&
                state.Hit.Control?.Id === gesture.TargetId &&
                state.Hit.Part === gesture.Part
            )
            {
                activate(state);
            }
        }
    };

    const stopUse = (event: ItemUseEvent): void =>
    {
        const gesture = event.source ? gestures.get(event.source.id) : undefined;
        if (closed || !gesture)
        {
            return;
        }

        if (event.itemStack !== undefined && event.itemStack.typeId !== gesture.Item)
        {
            cancel(gesture, "item");
        }
        else
        {
            gesture.Stopping ??= tick;
        }
    };

    const listen = <E>(signal: Signal<E> | undefined, callback: (event: E) => void): void =>
    {
        if (!signal)
        {
            return;
        }

        const guarded = (event: E): void =>
        {
            try
            {
                callback(event);
            }
            catch (error)
            {
                report(new Error("Interaction event handling failed.", { cause: error }));
            }
        };

        signal.subscribe(guarded);
        unsubscribers.push(() => signal.unsubscribe(guarded));
    };

    const owned = (entity: Entity): boolean =>
        [ ...proxies.values() ].some((placement: Placement) => placement.Entity === entity ||
            placement.Entity.id === entity.id);

    const discard = (entity: Entity): void =>
    {
        try
        {
            if (entity.isValid && entity.typeId === proxyType && !owned(entity))
            {
                entity.remove();
            }
        }
        catch (error)
        {
            report(new Error("Interaction could not remove a stale proxy.", { cause: error }));
        }
    };

    const deferUse = (callback: () => void): void =>
    {
        options.System.run(() =>
        {
            if (!closed)
            {
                try
                {
                    callback();
                }
                catch (error)
                {
                    report(new Error("Interaction could not route a Use.", { cause: error }));
                }
            }
        });
    };

    const dispose = (): void =>
    {
        if (closed)
        {
            return;
        }

        for (const gesture of [ ...gestures.values() ])
        {
            cancel(gesture, "disposed");
        }

        for (const entry of [ ...edits.values() ])
        {
            abort(entry, "disposed");
        }

        closed = true;
        for (const id of hiddenCrosshairs.keys())
        {
            restoreCrosshair(id);
        }

        actionableViewers.clear();
        dead.clear();
        for (const id of [ ...proxies.keys() ])
        {
            removeProxy(id);
        }

        for (const unsubscribe of unsubscribers.splice(0))
        {
            try
            {
                unsubscribe();
            }
            catch (error)
            {
                report(new Error("Interaction could not unsubscribe.", { cause: error }));
            }
        }

        if (sweep !== undefined)
        {
            try
            {
                options.System.clearRun(sweep);
            }
            catch
            {
                /* The sweep may already have run. */
            }
        }

        presses.clear();
        registry.clear();
        pending.clear();
        listeners.clear();
    };

    const check = (): void =>
    {
        if (closed)
        {
            throw new Error("Interaction router is disposed.");
        }
    };

    let sweep: number | undefined;
    try
    {
        listen(world.beforeEvents.playerInteractWithEntity, (event: InteractEvent) =>
        {
            const target = event.target;
            if (closed || event.cancel || !target)
            {
                return;
            }

            const following = target.typeId === proxyType;
            const anchor = following ? undefined : options.ResolveTarget?.(target);
            if (!following && anchor === undefined)
            {
                return;
            }

            const player = event.player;
            if (registered(event.itemStack?.typeId ?? held(player)) || gestures.has(player.id))
            {
                return;
            }

            event.cancel = true;
            const captured = tracker.CaptureUse(player);
            if (!eligible(captured, player) || !covers(player, target, captured.Hit, anchor))
            {
                if (following)
                {
                    deferUse(() => discard(target));
                }

                return;
            }

            const viewerId = player.id;
            const queued = pending.get(viewerId) ?? new Set<Pointer.State>();
            pending.set(viewerId, queued);
            queued.add(captured);
            deferUse(() =>
            {
                if (pending.get(viewerId) !== queued || !queued.delete(captured))
                {
                    return;
                }

                if (!queued.size)
                {
                    pending.delete(viewerId);
                }

                const online = players().get(viewerId);
                if (!online || registered(held(online)) || gestures.has(viewerId))
                {
                    return;
                }

                const state = tracker.RevalidateUse(online, captured);
                const current = following ? undefined : options.ResolveTarget?.(target);
                if (state?.Eligible && covers(online, target, state.Hit, current))
                {
                    use(online, state, captured.Hit.Point);
                }
            });
        });
        listen(world.afterEvents.itemStartUse, startUse);
        listen(world.afterEvents.itemReleaseUse, releaseUse);
        listen(world.afterEvents.itemStopUse, stopUse);
        listen(world.afterEvents.itemCompleteUse, stopUse);
        listen(world.afterEvents.playerLeave, (event: LeaveEvent) =>
        {
            actionableViewers.delete(event.playerId);
            hiddenCrosshairs.delete(event.playerId);
            dead.delete(event.playerId);
            pending.delete(event.playerId);
            cancelPlayer(event.playerId, "disconnect");
            const editing = edits.get(event.playerId);
            if (editing)
            {
                abort(editing, "disconnect");
            }

            removeProxy(event.playerId);
        });
        listen(world.afterEvents.playerDimensionChange, (event: DimensionEvent) =>
        {
            actionableViewers.delete(event.player.id);
            restoreCrosshair(event.player.id);
            pending.delete(event.player.id);
            cancelPlayer(event.player.id, "dimension");
            removeProxy(event.player.id);
        });
        listen(world.afterEvents.playerSpawn, (event: DimensionEvent) => dead.delete(event.player.id));
        listen(world.afterEvents.entityDie, (event: DieEvent) =>
        {
            if (event.deadEntity?.typeId === "minecraft:player")
            {
                if (world.afterEvents.playerSpawn)
                {
                    dead.add(event.deadEntity.id);
                }

                actionableViewers.delete(event.deadEntity.id);
                restoreCrosshair(event.deadEntity.id);
                pending.delete(event.deadEntity.id);
                cancelPlayer(event.deadEntity.id, "death");
                removeProxy(event.deadEntity.id);
            }
        });
        unsubscribers.push(tracker.Subscribe(update));
        const dimensions = options.Sweep ?? SweptDimensions;
        if (dimensions.length && typeof world.getDimension === "function")
        {
            sweep = options.System.run(() =>
            {
                sweep = undefined;
                for (const identifier of dimensions)
                {
                    try
                    {
                        const found = world.getDimension!(identifier)?.getEntities?.({ type: proxyType });
                        for (const entity of found ?? [])
                        {
                            discard(entity);
                        }
                    }
                    catch (error)
                    {
                        report(new Error(`Interaction could not sweep ${identifier} for stale proxies.`,
                            { cause: error }));
                    }
                }
            });
        }
    }
    catch (error)
    {
        dispose();
        throw error;
    }

    return Object.freeze({
        Activate: (player: Player): boolean =>
        {
            check();
            return use(player, tracker.CaptureUse(player));
        },
        Dispose: dispose,
        get Disposed(): boolean
        {
            return closed;
        },
        Editing: (viewerId: string): Editing | undefined =>
        {
            const entry = edits.get(viewerId);
            return entry
                ? Object.freeze({
                    Source: entry.Source,
                    TargetId: entry.TargetId,
                    Type: entry.Type,
                    ViewerId: entry.ViewerId
                })
                : undefined;
        },
        Gesture: (viewerId: string): Gesture | undefined =>
        {
            const gesture = gestures.get(viewerId);
            return gesture
                ? Object.freeze({
                    Item: gesture.Item,
                    Part: gesture.Part,
                    Source: gesture.Source,
                    TargetId: gesture.TargetId,
                    Type: gesture.Type,
                    ViewerId: gesture.ViewerId,
                    ...(gesture.Point ? { Point: gesture.Point } : {})
                })
                : undefined;
        },
        Gestures: (): ReadonlyMap<string, Gesture> =>
        {
            const result = new Map<string, Gesture>();
            for (const id of gestures.keys())
            {
                const gesture = gestures.get(id)!;
                result.set(id, Object.freeze({
                    Item: gesture.Item,
                    Part: gesture.Part,
                    Source: gesture.Source,
                    TargetId: gesture.TargetId,
                    Type: gesture.Type,
                    ViewerId: gesture.ViewerId,
                    ...(gesture.Point ? { Point: gesture.Point } : {})
                }));
            }

            return Object.freeze(result);
        },
        IsActionable: (viewerId: string): boolean => actionableViewers.has(viewerId),
        Pressed: (source: Pointer.Source, itemId: number): ReadonlyArray<string> =>
        {
            const viewers = new Set<string>();
            for (const entry of presses.values())
            {
                if (entry.Source === source && entry.ItemId === itemId && entry.Until > tick)
                {
                    viewers.add(entry.ViewerId);
                }
            }

            for (const gesture of gestures.values())
            {
                if (
                    gesture.Source === source &&
                    gesture.TargetId === itemId &&
                    gesture.Stopping === undefined
                )
                {
                    viewers.add(gesture.ViewerId);
                }
            }

            return Object.freeze([ ...viewers ]);
        },
        Proxy: (viewerId: string): Entity | undefined => proxies.get(viewerId)?.Entity,
        Register: (itemType: string): (() => void) =>
        {
            check();
            if (typeof itemType !== "string" || !itemType)
            {
                throw new TypeError("Gesture items must be nonempty item type identifiers.");
            }

            registry.set(itemType, (registry.get(itemType) ?? 0) + 1);
            let released = false;
            return (): void =>
            {
                if (released || closed)
                {
                    return;
                }

                released = true;
                const count = (registry.get(itemType) ?? 0) - 1;
                if (count > 0)
                {
                    registry.set(itemType, count);
                    return;
                }

                registry.delete(itemType);
                for (const gesture of [ ...gestures.values() ])
                {
                    if (gesture.Item === itemType)
                    {
                        cancel(gesture, "item");
                    }
                }
            };
        },
        Registered: registered,
        Subscribe: (listener: (event: Event) => void): (() => void) =>
        {
            check();
            if (typeof listener !== "function")
            {
                throw new TypeError("Interaction listeners must be functions.");
            }

            listeners.add(listener);
            return (): void =>
            {
                listeners.delete(listener);
            };
        }
    });
}
