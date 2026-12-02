/**
 * The adaptive idle budget of an approved session (q56.8), as a pure model over the relay's clock.
 * The relay persists the state and its deadline after every change, so any worker can enforce it.
 *
 * @module @bedform/phone-input-relay/Idle
 *
 * @file      Idle.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { Limit, type Timing } from "./Protocol.ts";

/**
 * How the page is using the budget.
 *
 * - `visible`: real speed. The worker holding the phone socket switches the page to `hidden`,
 *   backdated, when heartbeats stop for {@link Limit.HeartbeatTimeoutMs} (see {@link MissedHeartbeats}).
 * - `hidden`: {@link Limit.HiddenRate} times real speed.
 * - `picker`: real speed while a picker or camera is in front, for up to the picker allowance, then
 *   hidden. Missing heartbeats do not count against it, because mobile browsers suspend pages there.
 * - `closed`: the page closed; the remaining budget was cut to the closed-page budget.
 * - `paused`: the player left the game; the reconnect grace applies instead.
 *
 * @category Model
 * @since 1.0.0
 */
export type IdleMode = "visible" | "hidden" | "picker" | "closed" | "paused";

/**
 * Persisted idle budget state. Times are epoch milliseconds on the relay's clock.
 *
 * @category Model
 * @since 1.0.0
 */
export interface IdleState
{
    /** The budget an accepted input or "Still here" refills to. */
    readonly size: number;
    /** Budget left at `at`. */
    readonly remaining: number;
    readonly at: number;
    readonly mode: IdleMode;
    /** The last heartbeat that changed the mode. */
    readonly heartbeatAt: number;
    /** Picker allowance used by the current picker. */
    readonly pickerUsed: number;
    /** Accepted, changing inputs. */
    readonly inputs: number;
    readonly initial: number;
    readonly max: number;
    readonly pickerAllowance: number;
    readonly closedPage: number;
}

/**
 * The budget at approval: the initial size, a visible page and a fresh heartbeat.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function InitialIdle(Now: number, Timing: Timing): IdleState
{
    return {
        size: Timing.idleInitialMs,
        remaining: Timing.idleInitialMs,
        at: Now,
        mode: "visible",
        heartbeatAt: Now,
        pickerUsed: 0,
        inputs: 0,
        initial: Timing.idleInitialMs,
        max: Timing.idleMaxMs,
        pickerAllowance: Timing.pickerAllowanceMs,
        closedPage: Timing.closedPageMs
    };
}

/**
 * The budget size after `Inputs` accepted inputs: it grows with the logarithm of the count, by
 * {@link Limit.IdleGrowthMs} per doubling, up to the maximum, so spamming input earns little.
 *
 * @category Getter
 * @since 1.0.0
 */
export function BudgetSize(Initial: number, Max: number, Inputs: number): number
{
    return Math.min(Max, Math.round(Initial + Limit.IdleGrowthMs * Math.log2(1 + Inputs)));
}

interface Segment
{
    /** Burn rate (budget milliseconds per real millisecond) until `until`. */
    readonly rate: number;
    /** When this rate stops applying, or Infinity. */
    readonly until: number;
}

/** The rate in force at `State.at`, and when it changes. */
function CurrentSegment(State: IdleState): Segment
{
    switch (State.mode)
    {
        case "paused":
            return { rate: 0, until: Infinity };
        case "closed":
            return { rate: 1, until: Infinity };
        case "hidden":
            return { rate: Limit.HiddenRate, until: Infinity };
        case "picker":
        {
            const left: number = State.pickerAllowance - State.pickerUsed;
            return left > 0 ? { rate: 1, until: State.at + left } : { rate: Limit.HiddenRate, until: Infinity };
        }
        case "visible":
            return { rate: 1, until: Infinity };
    }
}

/**
 * Moves the state to `Now`, spending budget at each segment's rate. An exhausted picker allowance
 * switches to the hidden rate where it occurs.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Advance(State: IdleState, Now: number): IdleState
{
    let state: IdleState = State;
    while (state.at < Now && state.remaining > 0)
    {
        const segment: Segment = CurrentSegment(state);
        const end: number = Math.min(Now, segment.until);
        const elapsed: number = end - state.at;
        state = {
            ...state,
            at: end,
            remaining: Math.max(0, state.remaining - elapsed * segment.rate),
            pickerUsed: state.mode === "picker" ? state.pickerUsed + elapsed : state.pickerUsed
        };

        if (segment.rate === 0)
        {
            break;
        }
    }

    return state.at < Now ? { ...state, at: Now } : state;
}

/**
 * When the budget runs out if nothing else happens, or `undefined` while paused.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Deadline(State: IdleState): number | undefined
{
    let state: IdleState = State;
    for (let Step = 0; Step < 4; Step++)
    {
        const segment: Segment = CurrentSegment(state);
        if (segment.rate === 0)
        {
            return undefined;
        }

        const exhausted: number = state.at + state.remaining / segment.rate;
        if (exhausted <= segment.until)
        {
            return Math.ceil(exhausted);
        }

        state = Advance(state, segment.until);
    }

    return Math.ceil(state.at + state.remaining / Limit.HiddenRate);
}

/**
 * An accepted input that changed something: the budget grows and refills to its new size.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function RecordInput(State: IdleState, Now: number): IdleState
{
    const state: IdleState = Advance(State, Now);
    const inputs: number = state.inputs + 1;
    const size: number = BudgetSize(state.initial, state.max, inputs);
    return { ...state, inputs, size, remaining: size };
}

/**
 * "Still here": refills the budget to its current size without growing it.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Refill(State: IdleState, Now: number): IdleState
{
    const state: IdleState = Advance(State, Now);
    return { ...state, remaining: state.size };
}

/**
 * A page heartbeat. A visible page burns at real speed; a hidden one three times as fast; a picker or
 * camera at real speed until its allowance runs out. Each new picker gets a fresh allowance.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Heartbeat(State: IdleState, Now: number, Visible: boolean, Picker: boolean): IdleState
{
    const state: IdleState = Advance(State, Now);
    if (state.mode === "paused" || state.mode === "closed")
    {
        return { ...state, heartbeatAt: Now };
    }

    const mode: IdleMode = Picker ? "picker" : Visible ? "visible" : "hidden";
    const pickerUsed: number = mode === "picker" && state.mode === "picker" ? state.pickerUsed : 0;
    return { ...state, mode, heartbeatAt: Now, pickerUsed };
}

/**
 * Heartbeats stopped: the page counts as hidden from `LastHeartbeat` plus the heartbeat timeout. Does
 * nothing for a picker (exempt up to its allowance) or a page that is not visible.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function MissedHeartbeats(State: IdleState, LastHeartbeat: number, Now: number): IdleState
{
    const since: number = LastHeartbeat + Limit.HeartbeatTimeoutMs;
    if (State.mode !== "visible" || since > Now)
    {
        return State;
    }

    const hidden: IdleState = { ...Advance(State, Math.max(State.at, since)), mode: "hidden" };
    return Advance(hidden, Now);
}

/**
 * The page closed: cut the remaining budget to at most the closed-page budget.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Close(State: IdleState, Now: number): IdleState
{
    const state: IdleState = Advance(State, Now);
    if (state.mode === "paused")
    {
        return { ...state, remaining: Math.min(state.remaining, state.closedPage) };
    }

    return { ...state, mode: "closed", remaining: Math.min(state.remaining, state.closedPage) };
}

/**
 * The page came back on a resumed socket. A cut budget stays cut until the next input.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Reopen(State: IdleState, Now: number): IdleState
{
    const state: IdleState = Advance(State, Now);
    return state.mode === "paused" ? state : { ...state, mode: "visible", heartbeatAt: Now, pickerUsed: 0 };
}

/**
 * The player left the game: freeze the budget for the reconnect grace.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Pause(State: IdleState, Now: number): IdleState
{
    return { ...Advance(State, Now), mode: "paused" };
}

/**
 * The player rejoined within the grace: the budget runs again from a fresh heartbeat.
 *
 * @category Mapping
 * @since 1.0.0
 */
export function Unpause(State: IdleState, Now: number): IdleState
{
    return { ...State, at: Now, mode: "visible", heartbeatAt: Now, pickerUsed: 0 };
}

/**
 * Parses persisted state, rejecting anything malformed (fail closed).
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParseIdle(Value: unknown): IdleState | undefined
{
    if (typeof Value !== "object" || Value === null)
    {
        return undefined;
    }

    const record: Record<string, unknown> = Value as Record<string, unknown>;
    const numbers: string[] = [ "size", "remaining", "at", "heartbeatAt", "pickerUsed", "inputs", "initial", "max", "pickerAllowance", "closedPage" ];
    if (!numbers.every((Name) => typeof record[Name] === "number" && Number.isFinite(record[Name])))
    {
        return undefined;
    }

    if (![ "visible", "hidden", "picker", "closed", "paused" ].includes(record.mode as string))
    {
        return undefined;
    }

    return record as unknown as IdleState;
}
