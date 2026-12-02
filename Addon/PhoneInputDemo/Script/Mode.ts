/**
 * The input mode the behavior pack was built for: live phone typing or a single phone image.
 *
 * @module @sorrell/phone-input-demo/Script/Mode
 *
 * @file      Mode.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The two demonstration modes.
 *
 * @category Model
 * @since 1.0.0
 */
export type DemoMode = "text" | "image";

/**
 * Replaced with a string literal by Tool/Build.mts.
 *
 * @category Constant
 * @since 1.0.0
 */
declare const PhoneInputDemoMode: DemoMode;

/**
 * The mode this pack was built for.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Mode: DemoMode = PhoneInputDemoMode;

/**
 * Replaced with a string literal by Tool/Build.mts: the PHONE_INPUT_RELAY_URL environment variable at
 * build time, or an empty string.
 *
 * @category Constant
 * @since 1.0.0
 */
declare const PhoneInputDemoRelayUrl: string;

/**
 * The relay to use instead of Bedform's hosted relay, if the pack was built with one.
 *
 * @category Constant
 * @since 1.0.0
 */
export const RelayUrl: string | undefined =
    PhoneInputDemoRelayUrl === "" ? undefined : PhoneInputDemoRelayUrl;
