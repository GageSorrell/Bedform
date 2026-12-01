/**
 * Shared slider geometry and range math for spatial input and presentation.
 *
 * @module bedform/Spatial/Internal/Slider
 *
 * @file      Slider.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Spatial slider dimensions in layout pixels.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Metrics = Object.freeze({
    Thumb: 16,
    Track: 6
} as const);

/**
 * Horizontal inset of the slider's end stops for a given content size.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Inset(width: number, height: number): number
{
    return Math.min(Metrics.Thumb, width, height) / 2;
}

/**
 * Converts a value to its clamped fraction of the slider range.
 *
 * @category Converting
 * @since 1.0.0
 */
export function Fraction(minimum: number, maximum: number, value: number): number
{
    const range = maximum - minimum;
    const fraction = Number.isFinite(range) ? (value - minimum) / range
        : (value / 2 - minimum / 2) / (maximum / 2 - minimum / 2);
    return Math.min(1, Math.max(0, fraction));
}

/**
 * Converts a step size to a fraction of the slider range.
 *
 * @category Converting
 * @since 1.0.0
 */
export function StepFraction(minimum: number, maximum: number, step: number): number
{
    const range = maximum - minimum;
    return Number.isFinite(range) ? step / range : (step / 2) / (maximum / 2 - minimum / 2);
}

/**
 * Finds the slider value at a unit fraction, snapping to the closest step or endpoint when set.
 *
 * @category Getter
 * @since 1.0.0
 */
export function ValueAt(minimum: number, maximum: number, fraction: number, step?: number): number
{
    if (fraction <= 0)
    {
        return minimum;
    }

    if (fraction >= 1)
    {
        return maximum;
    }

    if (step !== undefined)
    {
        const interval = Math.min(1, StepFraction(minimum, maximum, step));
        const index = Math.floor(fraction / interval);
        if (Number.isSafeInteger(index))
        {
            const lower = index * interval;
            const upper = Math.min(1, (index + 1) * interval);
            const nearerUpper = fraction - lower >= upper - fraction;
            if (nearerUpper && upper === 1)
            {
                return maximum;
            }

            if (Number.isFinite(maximum - minimum))
            {
                return Math.min(maximum, minimum + (nearerUpper ? index + 1 : index) * step);
            }

            fraction = nearerUpper ? upper : lower;
        }
    }

    const range = maximum - minimum;
    return Number.isFinite(range) ? minimum + range * fraction
        : minimum * (1 - fraction) + maximum * fraction;
}
