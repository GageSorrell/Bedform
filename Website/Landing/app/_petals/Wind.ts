/**
 * The breeze through the cherry grove in the hero loop.
 *
 * The loop's camera is still and its foliage barely moves, so the breeze is light. Its petals leave
 * the canopy almost vertically and then curve away toward screen left, faster as they fall. The air
 * here matches that, and follows the structure of wind under a forest canopy: a mean flow that
 * wanders over a minute or so, intermittent gust fronts that rise quickly, decay slowly and sweep
 * downwind across the hero, and eddies carried along with the mean flow. Canopy turbulence is
 * dominated by sweeps, in which faster air descends, so gusts here also push downward.
 */

import { Clamp, Drift, Random } from "./Random";

/** Pixels per Bedrock block at the hero's scale: Bedrock's two petal sizes, 0.1 and 0.15 block across, are 8 and 12 px. */
export const Block: number = 80;

/** The breeze's parameters. Speeds are in px/s and times in seconds. */
export const Breeze = Object.freeze({
  /** Screen direction the wind blows toward: -1 is left, as the hero loop's petals drift. */
  Direction: -1,
  /** Mean speed: a light breeze of about one block per second. */
  MeanSpeed: 1.0 * Block,
  /** How far the mean wanders either side of MeanSpeed, as a fraction of it. */
  MeanSwing: 0.28,
  /** Period of the mean's slowest wander. */
  WeatherPeriod: 75,
  /** Mean wait between gust fronts, which itself wanders by GustinessSwing. */
  GustInterval: 10,
  /** How far the gust interval and strength wander, as a fraction. */
  GustinessSwing: 0.35,
  /** Period of the gustiness's slowest wander. */
  GustinessPeriod: 95,
  /** Median extra speed at a gust's peak, its log-space spread, and its limits. */
  GustAmplitude: 0.75 * Block,
  GustSpread: 0.45,
  GustMinimum: 0.25 * Block,
  GustMaximum: 2.0 * Block,
  /** Range of a gust's rise and decay time constants. */
  GustRise: [ 0.7, 1.6 ] as const,
  GustDecay: [ 2.2, 5 ] as const,
  /** A gust front travels at the mean speed plus this share of its own amplitude. */
  GustCelerity: 0.6,
  /** Downward air per unit of extra gust speed: canopy sweeps. */
  SweepRatio: 0.28,
  /** Turbulence intensity: RMS eddy speed as a share of the local wind speed. */
  Turbulence: 0.32,
  /** Vertical eddies are weaker than horizontal ones near the ground. */
  VerticalShare: 0.75,
  /** Eddy wavelengths, px. Their speeds follow Kolmogorov's L^(1/3) scaling. */
  EddyWavelengths: [ 3.5 * Block, 5 * Block, 7.5 * Block, 11 * Block, 16 * Block ] as const,
  /** Range of how fast each eddy mode evolves, rad/s, besides being carried downwind. */
  EddyEvolution: [ 0.15, 0.6 ] as const,
  /** Cross-wind toward or away from the viewer, as a share of the mean speed. */
  CrossWind: 0.14,
});

/** The air at a point. */
export interface AirSample {
  /** Velocity in px/s: x to the right, y down, z toward the viewer. */
  x: number;
  y: number;
  z: number;
  /** Vorticity about the view axis in rad/s, clockwise on screen positive. */
  vorticity: number;
  /** How far gusts raise the wind here above the mean, as a fraction of the mean. */
  gust: number;
}

/** A gust front sweeping downwind across the hero. */
export interface Gust {
  /** Time the front passes Origin. */
  readonly start: number;
  /** Screen x the front starts from, upwind of the hero. */
  readonly origin: number;
  /** Front speed, px/s, along the wind. */
  readonly speed: number;
  /** Extra wind speed at the gust's peak, px/s. */
  readonly amplitude: number;
  readonly rise: number;
  readonly decay: number;
  /** Peak of the unnormalized envelope, so the envelope peaks at 1. */
  readonly peak: number;
}

/** The air the petals move through. */
export interface Air {
  /** Seconds since the air started. */
  readonly Time: number;
  /** Mean wind speed now, px/s. */
  readonly Mean: number;
  /** Screen direction the wind blows toward: -1 left, 1 right. */
  readonly Direction: number;
  /** Sets the area the air covers, px. */
  Resize(Width: number, Height: number): void;
  /** Advances the air by Delta seconds. */
  Step(Delta: number): void;
  /** Writes the air at a point to Out and returns it. */
  Sample(X: number, Y: number, Out: AirSample): AirSample;
  /** Gust fronts that formed since the last call. */
  TakeNewGusts(): readonly Gust[];
}

/** The time a gust's front reaches screen x. */
export function GustArrival(Front: Gust, X: number, Direction: number): number {
  return Front.start + (X - Front.origin) / (Direction * Front.speed);
}

/** A gust's envelope, 0 to 1, Lag seconds after its front arrived: a quick rise, then a slow decay. */
export function GustEnvelope(Front: Gust, Lag: number): number {
  if (Lag <= 0) {
    return 0;
  }

  return ((1 - Math.exp(-Lag / Front.rise)) * Math.exp(-Lag / Front.decay)) / Front.peak;
}

/** The unnormalized envelope's peak for the given time constants. */
function EnvelopePeak(Rise: number, Decay: number): number {
  const at: number = Rise * Math.log(1 + Decay / Rise);
  return (1 - Math.exp(-at / Rise)) * Math.exp(-at / Decay);
}

/**
 * Divergence-free eddies with unit RMS speed: the curl of a stream function made of a few plane
 * waves. The pattern is carried downwind by Travel and evolves slowly in place.
 */
export class Eddies {
  private readonly kx: number[] = [];
  private readonly ky: number[] = [];
  private readonly k: number[] = [];
  private readonly speed: number[] = [];
  private readonly evolution: number[] = [];
  private readonly phase: number[] = [];

  public constructor(Source: Random) {
    const weights: number[] = Breeze.EddyWavelengths.map((Length) => Math.cbrt(Length));
    // Each mode's speed amplitude a gives a mean square of a^2 / 2; scale the sum to 1.
    const norm: number = Math.sqrt(weights.reduce((Sum, Weight) => Sum + (Weight * Weight) / 2, 0));
    Breeze.EddyWavelengths.forEach((Length, Index) => {
      const k: number = (2 * Math.PI) / Length;
      const angle: number = Source.Range(0, 2 * Math.PI);
      this.kx.push(k * Math.cos(angle));
      this.ky.push(k * Math.sin(angle));
      this.k.push(k);
      this.speed.push(weights[Index] / norm);
      this.evolution.push(Source.Range(Breeze.EddyEvolution[0], Breeze.EddyEvolution[1]) * Source.Sign());
      this.phase.push(Source.Range(0, 2 * Math.PI));
    });
  }

  /**
   * Writes unit-scale eddy velocity to Out.x and Out.y, an independent depth component to Out.z, and
   * vorticity in rad/px to Out.vorticity. Travel is how far the pattern has been carried along x.
   */
  public Sample(X: number, Y: number, Travel: number, Time: number, Out: AirSample): AirSample {
    let u: number = 0;
    let v: number = 0;
    let w: number = 0;
    let vorticity: number = 0;
    for (let index: number = 0; index < this.k.length; index++) {
      const phase: number = this.kx[index] * (X - Travel) + this.ky[index] * Y + this.evolution[index] * Time + this.phase[index];
      const cos: number = Math.cos(phase);
      const sin: number = Math.sin(phase);
      const amplitude: number = this.speed[index];
      // Stream function (a / k) sin(phase): u = d/dy, v = -d/dx, vorticity = -laplacian.
      u += (amplitude * this.ky[index] * cos) / this.k[index];
      v -= (amplitude * this.kx[index] * cos) / this.k[index];
      vorticity += amplitude * this.k[index] * sin;
      w += amplitude * Math.sin(phase + 2.1);
    }

    Out.x = u;
    Out.y = v;
    Out.z = w;
    Out.vorticity = vorticity;
    return Out;
  }
}

/** The canopy breeze. */
export class Wind implements Air {
  private time: number = 0;
  private travel: number = 0;
  private width: number = 1280;
  private nextGust: number;
  private readonly gusts: Gust[] = [];
  private readonly newGusts: Gust[] = [];
  private readonly eddies: Eddies;
  private readonly weather: Drift;
  private readonly gustiness: Drift;
  private readonly cross: Drift;
  private readonly unit: AirSample = { x: 0, y: 0, z: 0, vorticity: 0, gust: 0 };

  public constructor(private readonly random: Random) {
    this.eddies = new Eddies(random);
    this.weather = new Drift(random, Breeze.WeatherPeriod);
    this.gustiness = new Drift(random, Breeze.GustinessPeriod);
    this.cross = new Drift(random, Breeze.WeatherPeriod * 0.7);
    this.nextGust = random.Exponential(Breeze.GustInterval * 0.5);
  }

  public get Time(): number {
    return this.time;
  }

  public get Mean(): number {
    return Breeze.MeanSpeed * (1 + Breeze.MeanSwing * this.weather.At(this.time));
  }

  public get Direction(): number {
    return Breeze.Direction;
  }

  /** Gust fronts still crossing the hero. */
  public get Gusts(): readonly Gust[] {
    return this.gusts;
  }

  public Resize(Width: number): void {
    this.width = Width;
  }

  public Step(Delta: number): void {
    this.time += Delta;
    this.travel += Breeze.Direction * this.Mean * Delta;
    const direction: number = Breeze.Direction;
    // The far edge downwind, which a gust's tail must clear before it is dropped.
    const downwind: number = direction < 0 ? -2 * Block : this.width + 2 * Block;
    for (let index: number = this.gusts.length - 1; index >= 0; index--) {
      const front: Gust = this.gusts[index];
      if (this.time - GustArrival(front, downwind, direction) > 7 * front.decay) {
        this.gusts.splice(index, 1);
      }
    }

    while (this.time >= this.nextGust) {
      this.StartGust();
    }
  }

  public Sample(X: number, Y: number, Out: AirSample): AirSample {
    const mean: number = this.Mean;
    let extra: number = 0;
    for (const front of this.gusts) {
      extra += front.amplitude * GustEnvelope(front, this.time - GustArrival(front, X, Breeze.Direction));
    }

    const speed: number = mean + extra;
    const sigma: number = Breeze.Turbulence * speed;
    const eddy: AirSample = this.eddies.Sample(X, Y, this.travel, this.time, this.unit);
    Out.x = Breeze.Direction * speed + sigma * eddy.x;
    Out.y = Breeze.SweepRatio * extra + sigma * Breeze.VerticalShare * eddy.y;
    Out.z = Breeze.CrossWind * mean * this.cross.At(this.time) + sigma * 0.3 * eddy.z;
    Out.vorticity = sigma * eddy.vorticity;
    Out.gust = extra / mean;
    return Out;
  }

  public TakeNewGusts(): readonly Gust[] {
    const taken: Gust[] = this.newGusts.splice(0, this.newGusts.length);
    return taken;
  }

  private StartGust(): void {
    const gustiness: number = this.gustiness.At(this.nextGust);
    const amplitude: number = Clamp(
      this.random.LogNormal(Breeze.GustAmplitude, Breeze.GustSpread) * (1 + Breeze.GustinessSwing * gustiness),
      Breeze.GustMinimum,
      Breeze.GustMaximum,
    );
    const rise: number = this.random.Range(Breeze.GustRise[0], Breeze.GustRise[1]);
    const decay: number = this.random.Range(Breeze.GustDecay[0], Breeze.GustDecay[1]);
    const front: Gust = {
      start: this.nextGust,
      origin: Breeze.Direction < 0 ? this.width + 2 * Block : -2 * Block,
      speed: this.Mean + Breeze.GustCelerity * amplitude,
      amplitude,
      rise,
      decay,
      peak: EnvelopePeak(rise, decay),
    };
    this.gusts.push(front);
    this.newGusts.push(front);
    this.nextGust += this.random.Exponential(Breeze.GustInterval * (1 - Breeze.GustinessSwing * gustiness));
  }
}

/** Uniform air with no gusts or eddies, for tests and for a still scene. */
export class SteadyAir implements Air {
  private time: number = 0;

  public constructor(private readonly velocityX: number = 0, private readonly velocityY: number = 0) {}

  public get Time(): number {
    return this.time;
  }

  public get Mean(): number {
    return Math.abs(this.velocityX);
  }

  public get Direction(): number {
    return this.velocityX > 0 ? 1 : -1;
  }

  public Resize(): void {}

  public Step(Delta: number): void {
    this.time += Delta;
  }

  public Sample(_X: number, _Y: number, Out: AirSample): AirSample {
    Out.x = this.velocityX;
    Out.y = this.velocityY;
    Out.z = 0;
    Out.vorticity = 0;
    Out.gust = 0;
    return Out;
  }

  public TakeNewGusts(): readonly Gust[] {
    return [];
  }
}
