/**
 * Committed navigation motion descriptors and a renderer-owned tick clock.
 *
 * @module bedform/Spatial/Internal/PageMotion
 *
 * @file      PageMotion.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { InternalProp, Kind } from "./ComponentKind.js";
import type { Node } from "./Surface.js";

/**
 * Immutable timing for one accepted page change. Object identity identifies the change.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Settings
{
    readonly Duration: number;
    readonly Offset: number;
}

/**
 * Identifies one participating page in a committed outlet.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Page
{
    readonly Phase: "incoming" | "outgoing";
    readonly Timing: Settings;
}

const Completions = new WeakMap<Settings, () => void>();

/**
 * Associates completion with timing identity while keeping callbacks off surface descriptors.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Create(timing: Settings, complete: () => void): Settings
{
    const settings = Object.freeze({ ...timing });
    Completions.set(settings, complete);
    return settings;
}

/**
 * Reads the internal motion descriptor from a navigation page host.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Of(node: Node): Page | undefined
{
    return node.Type === Kind.NavigationPage
        ? node.Props[InternalProp.PageMotion] as Page | undefined
        : undefined;
}

/**
 * Advances committed page changes once per renderer tick, independently of the audience.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
export class Clock
{
    private Starts: ReadonlyMap<Settings, number> = new Map();
    private Tick: number = 0;

    /**
     * Retains start ticks for changes still in the new React commit and drops removed outlets.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    Commit(nodes: ReadonlyArray<Node>): void
    {
        const starts = new Map<Settings, number>();
        const visit = (entries: ReadonlyArray<Node>): void =>
        {
            for (const node of entries)
            {
                const page = Of(node);
                if (page)
                {
                    starts.set(page.Timing, this.Starts.get(page.Timing) ?? this.Tick + 1);
                }

                visit(node.Children);
            }
        };

        visit(nodes);
        for (const settings of this.Starts.keys())
        {
            if (!starts.has(settings))
            {
                Completions.delete(settings);
            }
        }

        this.Starts = starts;
    }

    /**
     * Reads normalized elapsed time for the current frame, including both endpoints.
     *
     * @category Getter
     * @since 1.0.0
     */
    readonly Progress = (settings: Settings): number =>
    {
        const start = this.Starts.get(settings);
        return start === undefined ? 0 : Math.min(1, Math.max(0, this.Tick - start) / settings.Duration);
    };

    /**
     * Takes one tick and reports whether any published motion value needs to change.
     *
     * @category Running
     * @since 1.0.0
     */
    Advance(): boolean
    {
        this.Tick++;
        for (const [ settings, start ] of this.Starts)
        {
            const elapsed = this.Tick - start;
            if (elapsed > 0 && elapsed <= settings.Duration)
            {
                return true;
            }
        }

        return false;
    }

    /**
     * Releases completed changes after their final frame has been offered to the audience.
     *
     * @category Running
     * @since 1.0.0
     */
    Finish(): void
    {
        for (const [ settings, start ] of this.Starts)
        {
            if (this.Tick - start >= settings.Duration)
            {
                const complete = Completions.get(settings);
                Completions.delete(settings);
                complete?.();
            }
        }
    }
}
