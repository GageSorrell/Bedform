/**
 * Stable action symbols and their v1 automation wire keys.
 *
 * @module @bedform/server-gametest/InputAction
 *
 * @file      InputAction.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Wire from "./AutomationContract.Generated.js";

/**
 * Use the held item or interact with the target.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Use: unique symbol = Symbol.for(Wire.ActionUse);

/**
 * Attack or break the target.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Attack: unique symbol = Symbol.for(Wire.ActionAttack);

/**
 * Lower the player into the sneaking stance.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Sneak: unique symbol = Symbol.for(Wire.ActionSneak);

/**
 * Jump from the ground or ascend while flying.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Jump: unique symbol = Symbol.for(Wire.ActionJump);

/**
 * Engage the player's sprint control.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Sprint: unique symbol = Symbol.for(Wire.ActionSprint);

/**
 * Move in the player's forward direction.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const MoveForward: unique symbol = Symbol.for(Wire.ActionMoveForward);

/**
 * Move opposite the player's forward direction.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const MoveBackward: unique symbol = Symbol.for(Wire.ActionMoveBackward);

/**
 * Strafe to the player's left.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const MoveLeft: unique symbol = Symbol.for(Wire.ActionMoveLeft);

/**
 * Strafe to the player's right.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const MoveRight: unique symbol = Symbol.for(Wire.ActionMoveRight);

/**
 * Open the inventory.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Inventory: unique symbol = Symbol.for(Wire.ActionInventory);

/**
 * Select hotbar slot 1.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar1: unique symbol = Symbol.for(Wire.ActionHotbar1);

/**
 * Select hotbar slot 2.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar2: unique symbol = Symbol.for(Wire.ActionHotbar2);

/**
 * Select hotbar slot 3.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar3: unique symbol = Symbol.for(Wire.ActionHotbar3);

/**
 * Select hotbar slot 4.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar4: unique symbol = Symbol.for(Wire.ActionHotbar4);

/**
 * Select hotbar slot 5.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar5: unique symbol = Symbol.for(Wire.ActionHotbar5);

/**
 * Select hotbar slot 6.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar6: unique symbol = Symbol.for(Wire.ActionHotbar6);

/**
 * Select hotbar slot 7.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar7: unique symbol = Symbol.for(Wire.ActionHotbar7);

/**
 * Select hotbar slot 8.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar8: unique symbol = Symbol.for(Wire.ActionHotbar8);

/**
 * Select hotbar slot 9.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Hotbar9: unique symbol = Symbol.for(Wire.ActionHotbar9);

/**
 * Drop the held item.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Drop: unique symbol = Symbol.for(Wire.ActionDrop);

/**
 * Open chat.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Chat: unique symbol = Symbol.for(Wire.ActionChat);

/**
 * Confirm the focused interaction.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Confirm: unique symbol = Symbol.for(Wire.ActionConfirm);

/**
 * Cancel the focused interaction.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Cancel: unique symbol = Symbol.for(Wire.ActionCancel);

/**
 * Open the pause menu.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Pause: unique symbol = Symbol.for(Wire.ActionPause);

/**
 * Change the camera perspective.
 *
 * @category Symbol
 * @since 1.0.0
 */
export const Perspective: unique symbol = Symbol.for(Wire.ActionPerspective);

const ByKey = Object.freeze({
    [Wire.ActionUse]: Use,
    [Wire.ActionAttack]: Attack,
    [Wire.ActionSneak]: Sneak,
    [Wire.ActionJump]: Jump,
    [Wire.ActionSprint]: Sprint,
    [Wire.ActionMoveForward]: MoveForward,
    [Wire.ActionMoveBackward]: MoveBackward,
    [Wire.ActionMoveLeft]: MoveLeft,
    [Wire.ActionMoveRight]: MoveRight,
    [Wire.ActionInventory]: Inventory,
    [Wire.ActionHotbar1]: Hotbar1,
    [Wire.ActionHotbar2]: Hotbar2,
    [Wire.ActionHotbar3]: Hotbar3,
    [Wire.ActionHotbar4]: Hotbar4,
    [Wire.ActionHotbar5]: Hotbar5,
    [Wire.ActionHotbar6]: Hotbar6,
    [Wire.ActionHotbar7]: Hotbar7,
    [Wire.ActionHotbar8]: Hotbar8,
    [Wire.ActionHotbar9]: Hotbar9,
    [Wire.ActionDrop]: Drop,
    [Wire.ActionChat]: Chat,
    [Wire.ActionConfirm]: Confirm,
    [Wire.ActionCancel]: Cancel,
    [Wire.ActionPause]: Pause,
    [Wire.ActionPerspective]: Perspective
} as const satisfies Record<Wire.Action, symbol>);

/**
 * A bindable game or interface action.
 *
 * @category Model
 * @since 1.0.0
 */
export type Action = (typeof ByKey)[Wire.Action];

/**
 * Encodes a recognized action as its exact v1 registry key.
 *
 * @throws { RangeError } The value is outside the action registry.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function Serialize(action: Action): Wire.Action
{
    const key = typeof action === "symbol" ? Symbol.keyFor(action) : undefined;
    if (!IsKey(key))
    {
        throw new RangeError("Unknown input action");
    }

    return key;
}

/**
 * Reconstructs the action symbol for a recognized v1 registry key.
 *
 * @throws { RangeError } The key is outside the action registry.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function Deserialize(key: unknown): Action
{
    if (!IsKey(key))
    {
        throw new RangeError("Unknown input action key");
    }

    return ByKey[key];
}

/**
 * Checks whether a value identifies a registered wire action.
 *
 * @category Guard
 * @since 1.0.0
 */
function IsKey(key: unknown): key is Wire.Action
{
    return typeof key === "string" && Object.hasOwn(ByKey, key);
}
