/**
 * The structural slices of `@minecraft/server` and `@bedform/server-net` that phone input sessions use,
 * and the clock that drives their timers. Bedrock supplies the real modules; tests supply fakes with a
 * simulated clock.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Services
 *
 * @file      Services.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * A point in a dimension.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Point
{
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/**
 * A two-component vector, such as a rotation or a movement vector.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Point2
{
    readonly x: number;
    readonly y: number;
}

/**
 * Anything identified by an entity ID.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Identified
{
    readonly id: string;
}

/**
 * A dimension, identified by its ID.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeDimension
{
    readonly id: string;
}

/**
 * The parts of a native entity that anchors read.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeEntity
{
    readonly id: string;
    readonly isValid: boolean;
    readonly location: Point;
    readonly dimension: NativeDimension;
}

export namespace NativePlayer
{
    /**
     * The parts of native input information that AFK sampling reads.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface InputInfo
    {
        readonly getMovementVector: () => Point2;
    }

    /**
     * The parts of the native screen display that countdown warnings use.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface OnScreenDisplay
    {
        readonly setActionBar: (text: string) => void;
    }
}

/**
 * The parts of a native player that sessions read.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativePlayer extends NativeEntity
{
    readonly name: string;
    readonly getRotation: () => Point2;
    readonly inputInfo?: NativePlayer.InputInfo;
    readonly onScreenDisplay?: NativePlayer.OnScreenDisplay;
}

/**
 * A native after-event or before-event signal.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Signal<Event>
{
    readonly subscribe: (callback: (event: Event) => void) => unknown;
    readonly unsubscribe: (callback: (event: Event) => void) => void;
}

export namespace NativeWorld
{
    /**
     * Player leave payload.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface PlayerLeave
    {
        readonly playerId: string;
    }

    /**
     * Player spawn payload.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface PlayerSpawn
    {
        readonly player: NativePlayer;
        readonly initialSpawn: boolean;
    }

    /**
     * Entity death payload.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface EntityDie
    {
        readonly deadEntity: Identified;
    }

    /**
     * The after-events sessions subscribe to.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface AfterEvents
    {
        readonly playerLeave: Signal<PlayerLeave>;
        readonly playerSpawn: Signal<PlayerSpawn>;
        readonly entityDie: Signal<EntityDie>;
    }
}

/**
 * The parts of the native world that sessions use.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeWorld
{
    readonly afterEvents: NativeWorld.AfterEvents;
}

export namespace NativeSystem
{
    /**
     * The before-events sessions subscribe to.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface BeforeEvents
    {
        readonly shutdown?: Signal<unknown>;
    }
}

/**
 * The parts of the native system that sessions use.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeSystem
{
    readonly beforeEvents?: NativeSystem.BeforeEvents;
    readonly runTimeout: (callback: () => void, tickDelay?: number) => number;
    readonly clearRun: (runId: number) => void;
}

export namespace NativeSocket
{
    /**
     * A received message.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Message
    {
        readonly message: string;
    }

    /**
     * A close notification; the reason is the native close-reason enum value.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Close
    {
        readonly reason: number;
    }

    /**
     * Socket after-events.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface AfterEvents
    {
        readonly message: Signal<Message>;
        readonly close: Signal<Close>;
    }
}

/**
 * An open `@bedform/server-net` WebSocket client.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeSocket
{
    readonly afterEvents: NativeSocket.AfterEvents;
    readonly isOpen: boolean;
    readonly close: () => void;
    readonly send: (payload: string) => void;
}

/**
 * The `@bedform/server-net` WebSocket connector.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NativeWebSocket
{
    readonly connect: (uri: string) => Promise<NativeSocket>;
}

/**
 * Wall time and cancellable timers in milliseconds.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Clock
{
    readonly Now: () => number;
    readonly Schedule: (delayMs: number, callback: () => void) => () => void;
}

/**
 * A clock on native ticks: wall time from `Date.now` and timers from `system.runTimeout`, rounded up to
 * whole 50-millisecond ticks.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function TickClock(System: NativeSystem): Clock
{
    return Object.freeze({
        Now: (): number => Date.now(),
        Schedule: (DelayMs: number, Callback: () => void): (() => void) =>
        {
            const id: number = System.runTimeout(Callback, Math.max(1, Math.ceil(DelayMs / 50)));
            return (): void => System.clearRun(id);
        }
    });
}

/**
 * Everything a phone input runtime needs from its host.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Host
{
    readonly World: NativeWorld;
    readonly System: NativeSystem;
    readonly WebSocket: NativeWebSocket;
    readonly Clock: Clock;
    readonly RelayUrl: string;
}
