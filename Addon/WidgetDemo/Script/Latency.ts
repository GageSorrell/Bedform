/**
 * Opt-in, per-player observations for the WidgetDemo focus and Use latency baseline.
 *
 * @module @sorrell/widget-demo/Script/Latency
 *
 * @file      Latency.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import { Marker } from "./Keys.js";

/**
 * The current observation window and its most recent sample and visual submissions.
 *
 * @category Model
 * @since 1.0.6
 */
interface Trial {
    readonly Id: number;
    readonly Name: string;
    readonly Paint: Map<string, string>;
    GestureItem?: string | null;
    Sequence: number;
    SampleTick?: number;
    SampleKey?: string;
}

let NextTrial = 0;
let Tick = (): number => 0;
const Trials = new Map<string, Trial>();

/**
 * Supplies the live server tick reader before any trial can start.
 *
 * @category Configuration
 * @since 1.0.6
 */
export function Configure(tick: () => number): void
{
    Tick = tick;
}

/**
 * Reports whether the player has armed a trial.
 *
 * @category Predicate
 * @since 1.0.6
 */
export function Active(viewer: string): boolean
{
    return Trials.has(viewer);
}

/**
 * Lists the viewers with open trials.
 *
 * @category Getter
 * @since 1.0.6
 */
export function Viewers(): Iterable<string>
{
    return Trials.keys();
}

/**
 * Emits one ordered row with server tick and host wall-clock time.
 *
 * @category Logging
 * @since 1.0.6
 */
export function Record(viewer: string, stage: string, data: object = {}): void
{
    const trial = Trials.get(viewer);
    if (trial)
    {
        console.warn(`${Marker.Latency} ${JSON.stringify({
            ...data,
            ms: Date.now(),
            scenario: trial.Name,
            seq: ++trial.Sequence,
            stage,
            tick: Tick(),
            trial: trial.Id
        })}`);
    }
}

/**
 * Ends a trial and releases its state.
 *
 * @category Running
 * @since 1.0.6
 */
export function End(viewer: string, reason: string): void
{
    Record(viewer, "end", { reason });
    Trials.delete(viewer);
}

/**
 * Opens a trial for one input attempt and returns its video correlation number.
 *
 * @category Running
 * @since 1.0.6
 */
export function Begin(viewer: string, name: string): number
{
    End(viewer, "replaced");
    const trial: Trial = { Id: ++NextTrial,
        Name: name,
        Paint: new Map(),
        Sequence: 0 };
    Trials.set(viewer, trial);
    Record(viewer, "begin");
    return trial.Id;
}

/**
 * Serializes the server hit without including an entity, player name or layout object.
 *
 * @category Serialization
 * @since 1.0.6
 */
export function Target(state: Pointer.State | undefined): object | null
{
    return state ? {
        denial: state.Denial,
        distance: state.Hit.Distance,
        eligible: state.Eligible,
        item: state.Hit.Control?.Id,
        kind: state.Hit.Control?.Type,
        part: state.Hit.Part,
        point: state.Hit.Point,
        view: state.Hit.View.Id
    } : null;
}

/**
 * Saves the last completed tracker tick and emits only changes in focus or proxy identity.
 *
 * @category Logging
 * @since 1.0.6
 */
export function Sample(viewer: string, state: Pointer.State | undefined, proxy: string | null): void
{
    const trial = Trials.get(viewer);
    if (!trial)
    {
        return;
    }

    trial.SampleTick = Tick();
    const key = JSON.stringify([ state?.Hit.View.Id, state?.Hit.Control?.Id, state?.Eligible,
        state?.Denial, proxy ]);
    if (key !== trial.SampleKey)
    {
        trial.SampleKey = key;
        Record(viewer, "tracker", { proxy,
            target: Target(state) });
    }
}

/**
 * Records native delivery with the precise last completed tracker sample.
 *
 * @category Logging
 * @since 1.0.6
 */
export function Native(viewer: string, entity: string, proxy: string | null,
    state: Pointer.State | undefined, evidence: object = {}): void
{
    Record(viewer, "native-use", { ...evidence,
        entity,
        proxy,
        sampleTick: Trials.get(viewer)?.SampleTick ?? null,
        target: Target(state) });
}

/**
 * Records raw charge lifecycle events, retaining both the released and stopped notifications.
 *
 * @category Logging
 * @since 1.0.12
 */
export function ItemUse(viewer: string, stage: "item-start" | "item-release" | "item-stop",
    item: string | undefined, remainingTicks: number): void
{
    Record(viewer, stage, { item: item ?? null,
        remainingTicks });
}

/**
 * Records the first sampled owned gesture and its first sampled absence.
 *
 * @category Logging
 * @since 1.0.12
 */
export function Gesture(viewer: string, item: string | null): void
{
    const trial = Trials.get(viewer);
    if (trial && (trial.GestureItem ?? null) !== item)
    {
        trial.GestureItem = item;
        Record(viewer, "gesture-sample", { item });
    }
}

/**
 * Records changes in per-viewer particle submissions for each view.
 *
 * @category Logging
 * @since 1.0.6
 */
export function Paint(viewer: string, key: string, data: object): void
{
    const trial = Trials.get(viewer);
    if (!trial)
    {
        return;
    }

    const snapshot = JSON.stringify(data);
    if (trial.Paint.get(key) !== snapshot)
    {
        trial.Paint.set(key, snapshot);
        Record(viewer, "particle-submit", data);
    }
}
