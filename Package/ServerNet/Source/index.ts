/**
 * Exposes the native Bedrock networking API and the local server status query.
 *
 * @module @bedform/server-net/index
 *
 * @file      index.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

export * from "@minecraft/server-net";
export { GetServerInformation } from "./ServerInformation.js";
export type { ServerInformation, ServerInformationError } from "./ServerInformation.js";
