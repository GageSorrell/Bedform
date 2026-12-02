/**
 * Seeded randomness for the hero petals: a small PRNG with the distributions the simulation draws
 * from, and slow drift noise for quantities that wander over tens of seconds.
 */

/** A seeded pseudo-random source (Mulberry32), so a test can replay a simulation exactly. */
export class Random {
  private state: number;

  public constructor(Seed: number) {
    this.state = Seed >>> 0;
  }

  /** A uniform number in [0, 1). */
  public Next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value: number = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  /** A uniform number in [Min, Max). */
  public Range(Min: number, Max: number): number {
    return Min + (Max - Min) * this.Next();
  }

  /** -1 or 1, with equal odds. */
  public Sign(): number {
    return this.Next() < 0.5 ? -1 : 1;
  }

  /** A standard normal variate. */
  public Normal(): number {
    const radius: number = Math.sqrt(-2 * Math.log(1 - this.Next()));
    return radius * Math.cos(2 * Math.PI * this.Next());
  }

  /** A log-normal variate with the given median and log-space spread. */
  public LogNormal(Median: number, Sigma: number): number {
    return Median * Math.exp(Sigma * this.Normal());
  }

  /** An exponential variate with the given mean: the wait to the next event of a Poisson process. */
  public Exponential(Mean: number): number {
    return -Mean * Math.log(1 - this.Next());
  }
}

/**
 * Smooth noise in [-1, 1] over time, for quantities that wander rather than jitter. It sums three
 * sines whose periods are incommensurate, so the pattern does not visibly repeat.
 */
export class Drift {
  private readonly frequencies: readonly number[];
  private readonly phases: readonly number[];
  private static readonly Weights: readonly number[] = [ 0.6, 0.28, 0.12 ];

  /** Period is the longest component's period in seconds. */
  public constructor(Source: Random, Period: number) {
    const ratios: readonly number[] = [ 1, 2.371, 5.137 ];
    this.frequencies = ratios.map((Ratio) => (2 * Math.PI * Ratio * Source.Range(0.85, 1.15)) / Period);
    this.phases = ratios.map(() => Source.Range(0, 2 * Math.PI));
  }

  /** The noise at Time, in seconds. */
  public At(Time: number): number {
    let sum: number = 0;
    for (let index: number = 0; index < Drift.Weights.length; index++) {
      sum += Drift.Weights[index] * Math.sin(this.frequencies[index] * Time + this.phases[index]);
    }

    return sum;
  }
}

/** Hermite smoothstep of Value between Edge0 and Edge1. */
export function Smoothstep(Edge0: number, Edge1: number, Value: number): number {
  const t: number = Math.min(1, Math.max(0, (Value - Edge0) / (Edge1 - Edge0)));
  return t * t * (3 - 2 * t);
}

/** Value limited to [Min, Max]. */
export function Clamp(Value: number, Min: number, Max: number): number {
  return Math.min(Max, Math.max(Min, Value));
}
