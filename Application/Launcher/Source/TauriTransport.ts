/**
 * Bridge transport over Tauri's IPC: commands through `invoke` and core events through `listen`.
 *
 * @module @bedform/application/TauriTransport
 *
 * @file      TauriTransport.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { BridgeTransport } from "./Bridge.ts";
import type { InvokeArgs } from "@tauri-apps/api/core";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Creates the transport used inside the Tauri webview.
 *
 * @category Bridge
 * @since 1.0.0
 */
export function createTauriTransport(): BridgeTransport
{
    return {
        invoke: async (command: string, args: Readonly<Record<string, unknown>>): Promise<unknown> =>
            await invoke<unknown>(command, args as InvokeArgs),
        listen: async (event: string, handler: (payload: unknown) => void): Promise<() => void> =>
            await listen<unknown>(event, (message: { payload: unknown }) =>
            {
                handler(message.payload);
            })
    };
}
