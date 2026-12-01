/**
 * Tick-driven exponential dimming for the modal backdrop of each committed View.
 *
 * @module bedform/Spatial/Internal/ModalDim
 *
 * @file      ModalDim.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { View } from "../Layout.js";

/**
 * Peak opacity of the black modal backdrop.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Opacity = 0.6;
const Duration = 8;

/**
 * Retains a View's fade position so rapid open and close requests reverse without an alpha jump.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
export class Clock
{
    private readonly Steps: Map<number, number> = new Map();
    private Open: ReadonlySet<number> = new Set();

    /**
     * Tracks committed Views, discarding fade state when a View unmounts.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    Commit(views: ReadonlyArray<View>): void
    {
        const ids = new Set(views.map((view: View): number => view.Id));
        this.Open = new Set(views.filter((view: View): boolean => view.ModalOpen === true)
            .map((view: View): number => view.Id));
        for (const id of this.Steps.keys())
        {
            if (!ids.has(id))
            {
                this.Steps.delete(id);
            }
        }
    }

    /**
     * Advances the fade and reports whether a new presentation frame is required.
     *
     * @category Running
     * @since 1.0.0
     */
    Advance(): boolean
    {
        let changed = false;
        const ids = new Set([ ...this.Steps.keys(), ...this.Open ]);
        for (const id of ids)
        {
            const step = this.Steps.get(id) ?? 0;
            const next = this.Open.has(id) ? Math.min(Duration, step + 1) : step - 1;
            if (next === 0)
            {
                this.Steps.delete(id);
            }
            else
            {
                this.Steps.set(id, next);
            }

            changed ||= next !== step;
        }

        return changed;
    }

    /**
     * Samples exp-in-out with exact transparent and fully dimmed endpoints.
     *
     * @category Getter
     * @since 1.0.0
     */
    readonly Alpha = (viewId: number): number =>
    {
        const t = (this.Steps.get(viewId) ?? 0) / Duration;
        if (t === 0 || t === 1)
        {
            return t * Opacity;
        }

        return Opacity * (t < 0.5 ? 2 ** (20 * t - 10) / 2 : 1 - 2 ** (10 - 20 * t) / 2);
    };
}
