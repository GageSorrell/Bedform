/**
 * Shared timing and normalized travel for a spatial slider's two-overshoot animation.
 *
 * @module bedform-canvas/Public/SliderMotion
 *
 * @file      SliderMotion.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Turning and rest times in seconds, overshoots relative to the move, and maximum end-stop
 * overhang relative to the thumb width.
 *
 * @category Constant
 * @since 1.0.24
 */
export const Motion = Object.freeze({
    First: 0.15,
    Forward: 0.12,
    Overhang: 0.25,
    Reverse: 0.04,
    Second: 0.25,
    Settled: 0.35
} as const);

/**
 * Interpolates one leg with exponential ease-in-out and exact endpoints.
 *
 * @category Mapping
 * @since 1.0.24
 */
function Ease(from: number, to: number, progress: number): number
{
    if (progress <= 0)
    {
        return from;
    }

    if (progress >= 1)
    {
        return to;
    }

    const fraction = progress < 0.5 ? 2 ** (20 * progress - 10) / 2
        : 1 - 2 ** (10 - 20 * progress) / 2;
    return from + (to - from) * fraction;
}

/**
 * Samples the thumb's motion. Overrun is the allowed visual extension past the end stops as a
 * fraction of thumb travel.
 *
 * @category Getter
 * @since 1.0.24
 */
export function Sample(from: number, to: number, seconds: number, overrun: number): number
{
    const delta = to - from;
    const first = Math.min(1 + overrun, Math.max(-overrun, to + delta * Motion.Forward));
    const second = to - delta * Motion.Reverse;
    if (seconds < Motion.First)
    {
        return Ease(from, first, seconds / Motion.First);
    }

    if (seconds < Motion.Second)
    {
        return Ease(first, second, (seconds - Motion.First) / (Motion.Second - Motion.First));
    }

    return Ease(second, to, (seconds - Motion.Second) / (Motion.Settled - Motion.Second));
}
