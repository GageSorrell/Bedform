/**
 * Opt-in phone input for spatial add-ons: a live keyboard session or a single image request for one
 * player, paired through bedform.dev, with framed in-game prompts. Configure it once with the native
 * `@minecraft/server` and `@bedform/server-net` modules; importing it starts nothing.
 *
 * @module bedform/Spatial/PhoneInput
 *
 * @file      PhoneInput.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Types from "./Internal/PhoneInput/Types.js";
import type { ImageSession, KeyboardSession, Session } from "./Internal/PhoneInput/Session.js";
import {
    type NativeSystem,
    type NativeWebSocket,
    type NativeWorld,
    TickClock
} from "./Internal/PhoneInput/Services.js";
import { Core } from "./Internal/React/Core.js";
import { PhonePrompt } from "./Internal/PhoneInput/Prompt.js";
import type { ReactElement } from "react";
import { Runtime } from "./Internal/PhoneInput/Runtime.js";
import { TerminationReason } from "./Internal/PhoneInput/Protocol.generated.js";

export type {
    Countdown,
    CountdownKind,
    ImageMediaType,
    KeyInput,
    KeyboardInput,
    LiveKeyboardOptions,
    PhoneImage,
    PhoneImageOptions,
    PhoneInputOptions,
    PhoneInputState,
    PhoneInputStatus,
    Progress,
    Termination,
    TextInput,
    Timing,
    Widget
} from "./Internal/PhoneInput/Types.js";

/**
 * Stable reasons a session ends, reported on every terminal status and to OnEnd.
 *
 * @category Constant
 * @since 1.0.0
 */
export { TerminationReason } from "./Internal/PhoneInput/Protocol.generated.js";

/**
 * Plain-language explanations of each termination reason, as the prompt shows them.
 *
 * @category Constant
 * @since 1.0.0
 */
export { ReasonText } from "./Internal/PhoneInput/Prompt.js";

/**
 * The hosted relay's BDS endpoint.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultRelayUrl = "wss://nkwnabzhcopbhfjjocib.supabase.co/functions/v1/phone-input/bds" as const;

/**
 * The `@minecraft/server` slice phone input uses: pass the module itself.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface ServerModule
{
    readonly world: NativeWorld;
    readonly system: NativeSystem;
}

/**
 * The `@bedform/server-net` slice phone input uses: pass the module itself.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface NetModule
{
    readonly websocket: NativeWebSocket;
}

/**
 * Native services for {@link Configure}. RelayUrl overrides the hosted relay, for self-hosting and
 * tests.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Services
{
    readonly Server: ServerModule;
    readonly Net: NetModule;
    readonly RelayUrl?: string;
}

/**
 * A live keyboard session.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LiveKeyboardSession extends Types.PhoneInputHandle
{
    readonly Kind: "keyboard";
}

/**
 * A one-image request.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PhoneImageRequest extends Types.PhoneInputHandle
{
    readonly Kind: "image";
}

/**
 * Props of {@link LiveKeyboardPrompt}.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LiveKeyboardPromptProps
{
    readonly Session: LiveKeyboardSession;
}

/**
 * Props of {@link PhoneImagePrompt}.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PhoneImagePromptProps
{
    readonly Session: PhoneImageRequest;
}

let runtime: Runtime | undefined;
const Internal: WeakMap<Types.PhoneInputHandle, Session> = new WeakMap();

/**
 * Supplies the native modules, once, before any session opens:
 * `Configure({ Net: ServerNet, Server })` with `import * as Server from "@minecraft/server"` and
 * `import * as ServerNet from "@bedform/server-net"`. The add-on's manifest must depend on
 * `@minecraft/server-net`, which only dedicated servers load.
 *
 * @throws { Error } If sessions are open under an earlier configuration.
 *
 * @category Configuration
 * @since 1.0.0
 */
export function Configure(Options: Services): void
{
    if (runtime !== undefined && runtime.Open > 0)
    {
        throw new Error("Phone input cannot be reconfigured while sessions are open.");
    }

    runtime = new Runtime(Object.freeze({
        Clock: TickClock(Options.Server.system),
        RelayUrl: Options.RelayUrl ?? DefaultRelayUrl,
        System: Options.Server.system,
        WebSocket: Options.Net.websocket,
        World: Options.Server.world
    }));
}

/**
 * Replaces the runtime, for tests that supply a simulated host.
 *
 * @category Testing
 * @since 1.0.0
 */
export function UseRuntime(Replacement: Runtime | undefined): void
{
    runtime = Replacement;
}

/**
 * The configured runtime.
 *
 * @throws { Error } If Configure has not been called.
 *
 * @category Getter
 * @since 1.0.0
 */
function Current(): Runtime
{
    if (runtime === undefined)
    {
        throw new Error("Call PhoneInput.Configure with @minecraft/server and @bedform/server-net first.");
    }

    return runtime;
}

/**
 * Wraps an internal session in its public handle.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Handle<Kind extends "keyboard" | "image">(Created: Session, Kind: Kind,
    Prompt: (handle: never) => ReactElement):
    Types.PhoneInputHandle & { readonly Kind: Kind }
{
    let prompt: ReactElement | undefined;
    const handle: Types.PhoneInputHandle & { readonly Kind: Kind } = Object.freeze({
        AddonId: Created.AddonId,
        Dispose: (): void => Created.End(TerminationReason.SessionDisposed),
        Kind,
        PlayerId: Created.PlayerId,
        get Prompt(): ReactElement
        {
            prompt ??= Prompt(handle as never);
            return prompt;
        },
        get Status(): Types.PhoneInputStatus
        {
            return Created.Status;
        },
        Subscribe: (Listener: (status: Types.PhoneInputStatus) => void): (() => void) =>
            Created.Subscribe(Listener),
        get Timing(): Types.Timing | undefined
        {
            return Created.Timing;
        }
    });
    Internal.set(handle, Created);
    return handle;
}

/**
 * Opens a live keyboard session for one player. The player scans the prompt's QR code or enters its
 * code at bedform.dev, approves the phone's proof in game, and then each text change and named key
 * action arrives in OnInput, in order. Opening another session for the same player and add-on ends
 * this one.
 *
 * @throws { TypeError } If an option is invalid.
 * @throws { RangeError } If a Termination duration is invalid.
 * @throws { Error } If Configure has not been called.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function CreateLiveKeyboardSession(Options: Types.LiveKeyboardOptions): LiveKeyboardSession
{
    const created: KeyboardSession = Current().Keyboard(Options);
    return Handle(created, "keyboard", (Session: LiveKeyboardSession): ReactElement =>
        Core.createElement(LiveKeyboardPrompt, { Session }));
}

/**
 * Requests one still JPEG or PNG image from one player's phone. The bytes are reassembled in memory,
 * checked against their length and SHA-256 digest, decoded once and checked against the declared
 * dimensions and MaxEdge before the relay is told they arrived; OnImage then receives them exactly
 * once and the request ends with `image_received`. A failed check lets the phone retry; the third
 * failure ends the request. The bytes are never persisted.
 *
 * @throws { TypeError } If an option is invalid.
 * @throws { RangeError } If MaxEdge or a Termination duration is invalid.
 * @throws { Error } If Configure has not been called.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function RequestPhoneImage(Options: Types.PhoneImageOptions): PhoneImageRequest
{
    const created: ImageSession = Current().Image(Options);
    return Handle(created, "image", (Session: PhoneImageRequest): ReactElement =>
        Core.createElement(PhoneImagePrompt, { Session }));
}

/**
 * The internal session behind a public handle, for the prompts and for tests.
 *
 * @throws { TypeError } If the handle did not come from this module.
 *
 * @category Testing
 * @since 1.0.0
 */
export function InternalSession(Target: Types.PhoneInputHandle): Session
{
    const session: Session | undefined = Internal.get(Target);
    if (session === undefined)
    {
        throw new TypeError("Pass a session created by bedform/Spatial/PhoneInput.");
    }

    return session;
}

/**
 * The framed prompt of a live keyboard session; mount it as a top-level child of a spatial View.
 *
 * @category Component
 * @since 1.0.0
 */
export function LiveKeyboardPrompt({ Session: session }: LiveKeyboardPromptProps): ReactElement
{
    return Core.createElement(PhonePrompt, { Session: InternalSession(session) });
}

/**
 * The framed prompt of an image request; mount it as a top-level child of a spatial View.
 *
 * @category Component
 * @since 1.0.0
 */
export function PhoneImagePrompt({ Session: session }: PhoneImagePromptProps): ReactElement
{
    return Core.createElement(PhonePrompt, { Session: InternalSession(session) });
}
