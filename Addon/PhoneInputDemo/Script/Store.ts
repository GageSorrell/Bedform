/**
 * One player's demonstration state, an external store for React: the open phone input session, its
 * latest status, whether a phone has ever been approved, and the text or image it sent.
 *
 * @module @sorrell/phone-input-demo/Script/Store
 *
 * @file      Store.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as PhoneInput from "../../../Package/Bedform/Source/Spatial/PhoneInput.js";

/**
 * A live keyboard session or an image request.
 *
 * @category Model
 * @since 1.0.0
 */
export type Handle = PhoneInput.LiveKeyboardSession | PhoneInput.PhoneImageRequest;

/**
 * An immutable snapshot. Generation counts sessions, so each new session remounts its prompt.
 * Connected becomes true once a phone is approved and stays true for the rest of that session.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Snapshot
{
    readonly Generation: number;
    readonly Session: Handle | undefined;
    readonly Status: PhoneInput.PhoneInputStatus | undefined;
    readonly Connected: boolean;
    readonly Text: string;
    readonly LastKey: string | undefined;
    readonly Image: PhoneInput.PhoneImage | undefined;
}

/**
 * A snapshot holder with change listeners.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Store
{
    readonly Get: () => Snapshot;
    readonly Update: (change: Partial<Snapshot>) => void;
    readonly Subscribe: (listener: () => void) => () => void;
}

/**
 * The state before any session opens.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Empty: Snapshot = Object.freeze({
    Connected: false,
    Generation: 0,
    Image: undefined,
    LastKey: undefined,
    Session: undefined,
    Status: undefined,
    Text: ""
});

/**
 * Creates a store holding {@link Empty}. Update replaces the snapshot and notifies every listener.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Create(): Store
{
    let snapshot: Snapshot = Empty;
    const listeners = new Set<() => void>();
    return Object.freeze({
        Get: (): Snapshot => snapshot,
        Subscribe: (listener: () => void): (() => void) =>
        {
            listeners.add(listener);
            return (): void =>
            {
                listeners.delete(listener);
            };
        },
        Update: (change: Partial<Snapshot>): void =>
        {
            snapshot = Object.freeze({ ...snapshot,
                ...change });
            for (const listener of [ ...listeners ])
            {
                listener();
            }
        }
    });
}
