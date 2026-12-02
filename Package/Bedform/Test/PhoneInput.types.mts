/**
 * Compile-time checks that the native `@minecraft/server` module satisfies the structural services
 * phone input is configured with, and that native players, entities and dimensions satisfy its session
 * options. `@bedform/server-net` is described structurally here because its beta typings need a newer
 * `@minecraft/server` than the workspace pins.
 *
 * @module bedform/Test/PhoneInput.types
 *
 * @file      PhoneInput.types.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Server from "@minecraft/server";
import {
    Configure,
    CreateLiveKeyboardSession,
    type NetModule,
    RequestPhoneImage
} from "../Source/Spatial/PhoneInput.js";

/**
 * Type-checks configuration and both kinds of session against native types; never called.
 *
 * @category Testing
 * @since 1.0.0
 */
export function Check(server: typeof Server, net: NetModule, player: Server.Player,
    entity: Server.Entity): void
{
    Configure({ Net: net,
        Server: server });
    CreateLiveKeyboardSession({ AddonId: "example:notes",
        DisplayName: "Notes",
        OnInput: (): void => undefined,
        Player: player,
        Termination: { Anchor: { Entity: entity,
            MaxDistance: 8 } } });
    RequestPhoneImage({ AddonId: "example:gallery",
        DisplayName: "Gallery",
        OnImage: (): void => undefined,
        Player: player,
        Termination: { Anchor: { Dimension: player.dimension,
            Location: player.location,
            MaxDistance: 8 } } });
}
