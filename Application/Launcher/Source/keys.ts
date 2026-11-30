/**
 * Host command names and event names that the launcher frontend shares with the Tauri host.
 *
 * @module @bedform/application/keys
 *
 * @file      keys.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Tauri commands registered by the host. Contract/Protocol.json lists the same names.
 *
 * @category Constants
 * @since 1.0.0
 */
export const HostCommand = Object.freeze({
    LauncherSession: "launcher_session",
    OperationRequest: "operation_request",
    SelfTestReport: "self_test_report"
} as const);

/**
 * Tauri events published by the host.
 *
 * @category Constants
 * @since 1.0.0
 */
export const HostEvent = Object.freeze({
    Operation: "bedform:operation-event"
} as const);
