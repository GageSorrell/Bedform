/**
 * Public option, status and callback types of phone input sessions, shared by the live keyboard and
 * the image request.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Types
 *
 * @file      Types.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { ImageMediaType, TerminationReason, Timing } from "./Protocol.Generated.js";
import type { NativeDimension, NativeEntity, NativePlayer, Point } from "./Services.js";
import type { ReactElement } from "react";

export type { ImageMediaType, TerminationReason, Timing };

export namespace Termination
{
    /**
     * Keeps the player within MaxDistance blocks of a fixed location in a dimension. DistanceGrace is
     * how many seconds the player may stay out of range; without it, leaving the range ends the
     * session at once. The grace restarts once the player is back in range.
     *
     * @category Configuration
     * @since 1.0.0
     */
    export interface LocationAnchor
    {
        readonly Dimension: NativeDimension;
        readonly Location: Point;
        readonly MaxDistance: number;
        readonly DistanceGrace?: number;
    }

    /**
     * Keeps the player within MaxDistance blocks of an entity, which may move. Removing the entity
     * ends the session; otherwise this behaves like {@link LocationAnchor}.
     *
     * @category Configuration
     * @since 1.0.0
     */
    export interface EntityAnchor
    {
        readonly Entity: NativeEntity;
        readonly MaxDistance: number;
        readonly DistanceGrace?: number;
    }

    /**
     * Where the player must stay while the session is open.
     *
     * @category Configuration
     * @since 1.0.0
     */
    export type Anchor = LocationAnchor | EntityAnchor;

    /**
     * Tighter limits for the relay's adaptive idle budget, in seconds. Initial is the budget at
     * approval (at most 120) and Max the most that input can grow it to (at most 600).
     *
     * @category Configuration
     * @since 1.0.0
     */
    export interface IdleBudget
    {
        readonly Initial?: number;
        readonly Max?: number;
    }
}

/**
 * When a session ends on its own. Durations are in seconds. Relay durations (DisconnectGrace,
 * MaxLifetime and IdleBudget) may only shorten the relay's ceilings; longer values are clamped.
 *
 * - DisconnectGrace: how long a player who leaves after approval may take to rejoin (default 60;
 *   0 ends the session as soon as the player leaves).
 * - AfkTimeout: how long the player may show neither in-game activity nor accepted phone input
 *   (default 300).
 * - MaxLifetime: the hard cap on an approved session (at most 1800).
 * - IdleBudget: tighter limits for the relay's idle budget.
 * - Anchor: where the player must stay.
 * - EndOnDeath: end the session when the player dies (default false).
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Termination
{
    readonly DisconnectGrace?: number;
    readonly AfkTimeout?: number;
    readonly MaxLifetime?: number;
    readonly IdleBudget?: Termination.IdleBudget;
    readonly Anchor?: Termination.Anchor;
    readonly EndOnDeath?: boolean;
}

/**
 * A session's lifecycle state. `waiting` shows the link and code; `claimed` a phone's proof awaiting
 * approval; `approved` accepts input; `paused` rejects it while the player is away or out of range;
 * `receiving` an image upload. `received`, `rejected`, `expired` and `closed` are terminal.
 *
 * @category Model
 * @since 1.0.0
 */
export type PhoneInputState =
    | "connecting"
    | "waiting"
    | "claimed"
    | "approved"
    | "paused"
    | "receiving"
    | "received"
    | "rejected"
    | "expired"
    | "closed";

/**
 * States after which a session never changes again and never resumes.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TerminalStates: ReadonlySet<PhoneInputState> = Object.freeze(new Set<PhoneInputState>([
    "received",
    "rejected",
    "expired",
    "closed"
]));

/**
 * Timers that warn in game during their last 30 seconds: the in-game AFK timer, the distance grace,
 * the relay's idle budget and the relay's reconnect grace.
 *
 * @category Model
 * @since 1.0.0
 */
export type CountdownKind = "afk" | "distance" | "idle" | "grace";

/**
 * The most urgent active countdown warning; RemainingMs is measured when the status was published.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Countdown
{
    readonly Kind: CountdownKind;
    readonly RemainingMs: number;
}

/**
 * Upload progress in chunks.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Progress
{
    readonly Received: number;
    readonly Total: number;
}

/**
 * An immutable snapshot of a session. Code and Url are present from `waiting` on, Proof while
 * `claimed`, PauseCause while `paused`, Progress while `receiving`, and Reason in every terminal
 * state. Countdown is the most urgent active warning.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PhoneInputStatus
{
    readonly State: PhoneInputState;
    readonly Code?: string;
    readonly Url?: string;
    readonly Proof?: string;
    readonly PauseCause?: "player_left" | "out_of_area";
    readonly Countdown?: Countdown;
    readonly Progress?: Progress;
    readonly Reason?: TerminationReason;
}

/**
 * A disposable phone input session or request. Status is the latest snapshot and Subscribe calls the
 * listener after every change until the returned function is called. Prompt is a framed panel to
 * mount as a top-level child of a spatial View. Timing holds the relay's effective durations once the
 * session opens. Dispose ends the session; it is idempotent.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PhoneInputHandle
{
    readonly AddonId: string;
    readonly PlayerId: string;
    readonly Status: PhoneInputStatus;
    readonly Timing: Timing | undefined;
    readonly Prompt: ReactElement;
    readonly Subscribe: (listener: (status: PhoneInputStatus) => void) => () => void;
    readonly Dispose: () => void;
}

/**
 * Something whose removal ends the session, such as a spatial Renderer root.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Widget
{
    readonly Disposed: boolean;
}

/**
 * Options shared by both kinds. AddonId is the stable, canonical add-on ID that keys the shared relay
 * connection and quotas; DisplayName is shown to the player on the phone and in the prompt. Widget,
 * when given, ends the session once it reports Disposed. OnEnd is called exactly once, with the
 * termination reason.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface PhoneInputOptions
{
    readonly Player: NativePlayer;
    readonly AddonId: string;
    readonly DisplayName: string;
    readonly Termination?: Termination;
    readonly Widget?: Widget;
    readonly OnEnd?: (reason: TerminationReason) => void;
}

/**
 * Live text from the phone: the whole current draft.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TextInput
{
    readonly Kind: "text";
    readonly Text: string;
}

/**
 * A named key action, such as Enter or ArrowUp, or with terminal controls a Ctrl or Alt chord.
 * Text is the draft at the time of the action; every earlier snapshot has already been delivered.
 *
 * @category Model
 * @since 1.0.0
 */
export interface KeyInput
{
    readonly Kind: "key";
    readonly Key: string;
    readonly Ctrl: boolean;
    readonly Alt: boolean;
    readonly Text: string;
}

/**
 * One keyboard input event.
 *
 * @category Model
 * @since 1.0.0
 */
export type KeyboardInput = TextInput | KeyInput;

/**
 * Live keyboard options. InitialText seeds the draft that snapshots are compared with.
 * TerminalControls allows Ctrl and Alt chords (default false). OnInput receives each change.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface LiveKeyboardOptions extends PhoneInputOptions
{
    readonly InitialText?: string;
    readonly TerminalControls?: boolean;
    readonly OnInput: (input: KeyboardInput) => void;
}

/**
 * A verified still image from the phone: encoded bytes, ready to pass as a spatial Image Source.
 * Treat it as untrusted user content; on-device screening can be bypassed by a modified client.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PhoneImage
{
    readonly Bytes: Uint8Array;
    readonly MediaType: ImageMediaType;
    readonly Width: number;
    readonly Height: number;
}

/**
 * Image request options. Purpose is an optional line, at most 80 characters, shown on the phone and in
 * the prompt. MaxEdge bounds the longest edge in pixels (default 1024, at most 2048). OnImage is
 * called exactly once, after every check passes.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface PhoneImageOptions extends PhoneInputOptions
{
    readonly Purpose?: string;
    readonly MaxEdge?: number;
    readonly OnImage: (image: PhoneImage) => void;
}
