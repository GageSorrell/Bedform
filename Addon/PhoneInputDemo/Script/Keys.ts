/**
 * Script-owned identifiers of the phone input demonstration.
 *
 * @module @sorrell/phone-input-demo/Script/Keys
 *
 * @file      Keys.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The stable add-on ID that keys this demonstration's relay connection and quotas.
 *
 * @category Constant
 * @since 1.0.0
 */
export const AddonId = "phone_input_demo:demo" as const;

/**
 * Script events a player can send from chat.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ScriptEvent = Object.freeze({
    Restart: "phone_input_demo:restart"
} as const);

/**
 * Server log markers. The launcher waits for Ready before announcing the server.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Marker = Object.freeze({
    Fail: "PHONE_INPUT_DEMO_FAIL",
    Ready: "PHONE_INPUT_DEMO_READY"
} as const);
