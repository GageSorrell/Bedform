/**
 * Cherry blossom petals over the hero: they fall through the canopy breeze, land and collect on the
 * hero buttons, and blow off again.
 *
 * The model joins three sources.
 *
 * - Bedrock's `minecraft:cherry_leaves_particle` supplies the sprites and their two sizes, the
 *   lifetime, the release from rest, the spin and its spin-up, the 0-60 degree spread of headings a
 *   petal drifts on, and the `pow(age / curve_len, 1.25)` ramp by which a released petal comes to
 *   feel the wind.
 * - Real petals supply drag-limited falling at about 0.63 m/s, flutter and tumbling (a pitch
 *   oscillator whose energy settles at each petal's own amplitude, so turbulence can tip a petal
 *   between the two), glide while tilted, faster falls while edge-on, rotation with the local eddy,
 *   and friction on a surface: a static threshold that holds a petal until the wind there beats it,
 *   and a lower kinetic one that lets it glide on and coast to a stop.
 * - The wind (see Wind.ts) supplies a wandering mean, gust fronts, sweeps and eddies, and the
 *   visitor's pointer stirs the air as well (see Stir.ts).
 *
 * Positions are in CSS px within the hero, with x to the right, y down and z toward the viewer;
 * z = 0 is the plane of the buttons. Time is in seconds.
 *
 * Each button's top is a shallow surface seen from slightly above: across its depth it spans a band
 * reaching down into the button from just inside its top edge, with its ends just inside the
 * button's sides. A petal lands at the height in that band that matches its depth.
 */

import { Clamp, Drift, Random, Smoothstep } from "./Random";
import { Stir, type StirSample } from "./Stir";
import { Block, GustArrival, type Air, type AirSample, type Gust } from "./Wind";

/** Bedrock's `minecraft:cherry_leaves_particle`, from the vanilla resource pack (format 1.26.10). */
export const CherryLeavesParticle = Object.freeze({
  /** `v.curve_len`: seconds over which the wind's pull ramps up after release. */
  CurveLength: 15,
  /** Exponent of that ramp. */
  CurveExponent: 1.25,
  /** `particle_random_3 * 60`: spread, in degrees, of the heading each petal drifts on. */
  HeadingSpread: 60,
  /** `rotation_rate` is uniform in plus or minus this, degrees per second. */
  SpinRate: 30,
  /** `rotation_acceleration` is plus or minus this, degrees per second squared. */
  SpinAcceleration: 5,
  /** `max_lifetime`, seconds. */
  Lifetime: 15,
  /** Billboard half-sizes in blocks: 0.075 for the atlas's first two columns, 0.05 for the others. */
  LargeSize: 0.075,
  SmallSize: 0.05,
  /** Tint alpha. */
  Opacity: 0.75,
  /** The atlas holds 4 columns by 3 rows of 3 by 3 texel sprites. */
  Columns: 4,
  Rows: 3,
  SpriteTexels: 3,
});

/** How a real petal moves through air. Speeds are in px/s. */
export const PetalPhysics = Object.freeze({
  /**
   * Broadside terminal speed in still air, one block being 1 m: 0.63 m/s, a little under the
   * 0.7 m/s of a typical cherry petal, so the shower drifts down more gently.
   */
  TerminalSpeed: 0.63 * Block,
  /**
   * Gravity, px/s^2. With the terminal speed it sets how quickly a petal takes up a change in the
   * air: about 0.12 s, a little slower than a real petal's 0.07 s, which steadies the pixel sprites.
   */
  Gravity: 6 * Block,
  /** Share of the broadside drag left when a petal is edge-on, so it swoops faster. */
  EdgeDrag: 0.3,
  /** Glide speed per unit of sin(2 * pitch), as a multiple of the terminal speed. */
  GlideRatio: 1.6,
  /** Sideways drift of a tumbling petal, as a multiple of the terminal speed. */
  TumbleDrift: 0.4,
  /** Range of flutter frequencies at terminal speed, Hz. */
  Flutter: [ 0.55, 1.1 ] as const,
  /** Rate, 1/s, at which a petal's pitch energy returns to its own level. */
  FlutterRegulation: 1.6,
  /** Share of petals that tumble rather than flutter. */
  TumblerShare: 0.22,
  /** Pitch energy, as a share of the energy that tips a petal over: fluttering, and tumbling. */
  FlutterSwing: [ 0.2, 0.8 ] as const,
  TumbleSwing: [ 1.15, 1.8 ] as const,
  /** Memory of the turbulent pitch torque, s, and its strength in calm air and per unit of gust. */
  TorqueMemory: 0.35,
  TorqueCalm: 0.35,
  TorqueGust: 0.9,
  /** Strength of the pitch torque per block per second of air stirred by the pointer. */
  TorqueStir: 0.5,
  /** Share of the wind a petal feels at release, before Bedrock's ramp brings it to the whole. */
  ShelteredShare: 0.35,
  /** Spin rate, rad/s, at which air drag stops Bedrock's spin-up. */
  MaxSpin: 2.2,
  /** Petals start within this distance either side of the buttons' plane, px. */
  DepthRange: 0.9 * Block,
  /** Half the depth of a button's top: a petal within it of the buttons' plane can land, px. */
  SurfaceHalfDepth: 0.22 * Block,
  /** Distance from the viewer to the buttons' plane, for perspective size, px. */
  Focal: 9 * Block,
});

/** How petals settle on the buttons and blow off. Speeds are in px/s. */
export const Settling = Object.freeze({
  /** The surface's outer edges lie this share of the button's height and width inside its own. */
  Inset: 0.075,
  /** The surface reaches this share of the button's height down into it, across its depth. */
  Reach: 0.2,
  /** Rows of a pile's height map across the surface's depth. */
  DepthCells: 4,
  /** Restitution of an impact that glances off. */
  Restitution: 0.22,
  /** Chance that an edge-on impact glances off rather than settling. */
  GlanceChance: 0.6,
  /** Median wind speed at a petal that would lift it off its rest, and the log-space spread. */
  Threshold: 1.45 * Block,
  ThresholdSpread: 0.25,
  /** Static friction: a resting petal starts to slide when the wind beats this share of its hold. */
  StartRatio: 0.7,
  /** Kinetic friction: a sliding petal is driven only by the wind beyond this share of its hold. */
  KineticRatio: 0.45,
  /** Sliding speed per px/s of wind beyond the kinetic share, at steady state. */
  SlideGain: 0.35,
  /** Seconds for a sliding petal to take up a change in the wind. */
  SlideResponse: 0.5,
  /** Deceleration of a petal coasting with too little wind to drive it, px/s^2. */
  SlideDeceleration: 0.4 * Block,
  /** A sliding petal comes to rest below this speed, px/s. */
  StopSpeed: 1.5,
  /** Turning of a sliding petal, rad per px slid, and the seconds it takes to follow the slide. */
  TurnRate: 0.004,
  TurnResponse: 0.6,
  /** Range of seconds a petal lies on a button before a small push sends it on its way. */
  LongestRest: [ 30, 50 ] as const,
  /** That push: its upward speed and its speed downwind. */
  NudgeLift: [ 0.2 * Block, 0.35 * Block ] as const,
  NudgeAlong: [ 0.3 * Block, 0.6 * Block ] as const,
  /** How far the surface's hold wanders either side of 1 (dew, dust, the petals' own state). */
  HoldSwing: 0.15,
  HoldPeriod: 55,
  /** Share of the free wind felt by a petal lying on a button, inside the surface's boundary layer. */
  SurfaceShare: 0.55,
  /** Share of the pointer's air felt by a lying petal: that air is sampled right at the petal. */
  StirShare: 0.9,
  /** Extra share at the windward edge, where the flow meets the button, decaying over EdgeLength px. */
  EdgeShare: 0.3,
  EdgeLength: 0.35 * Block,
  /** Extra share per layer of pile beneath a petal. */
  LayerShare: 0.12,
  /** A petal lying on other petals holds this share as well as one lying on the button. */
  PileHold: 0.8,
  /** Drying petals curl and catch the wind: hold falls toward this share, with this time constant. */
  AgedHold: 0.6,
  AgingTime: 50,
  /** Above this share of its hold a petal may lift off, at this rate per second, growing e-fold per third of a share beyond. */
  LiftRatio: 1.35,
  LiftRate: 2.5,
  /** Upward speed range of a petal the wind lifts off. */
  LiftSpeed: [ 0.25 * Block, 0.7 * Block ] as const,
  /** Thickness a lying petal adds to a pile, px. */
  Layer: 1.6,
  /** Vertical scale of a lying petal, seen from slightly above. */
  Flatten: 0.62,
  /** Seconds for a landing petal to settle flat. */
  SettleTime: 0.25,
  /** Width of button, px, per petal it can hold. */
  Capacity: 9,
  /** Seconds a petal flies on after leaving a button, before it fades. */
  AfterLife: [ 4.5, 7 ] as const,
});

/** How petals are released over the hero. */
export const Shower = Object.freeze({
  /** Mean petals per second aimed to cross the buttons, and released elsewhere over the hero copy. */
  AimedRate: 0.6,
  StrayRate: 0.3,
  /** Log-space swing of the release rate, and the period of its slowest wander. */
  RateSwing: 0.45,
  RatePeriod: 80,
  /** Extra release per unit of gust where petals appear: gusts shake petals loose. */
  GustRelease: 0.8,
  /** A gust stronger than this releases a flurry as its front crosses the grove, px/s. */
  FlurryThreshold: 0.9 * Block,
  /** Extra flurry petals per this much gust speed beyond the threshold, px/s. */
  FlurryStep: 0.35 * Block,
  FlurryMaximum: 7,
  /** Fade-in range, and fade-out, seconds. */
  FadeIn: [ 0.6, 1.2 ] as const,
  FadeOut: 1.3,
  /** Range of airborne lifetimes, around Bedrock's 15 s. */
  Lifetime: [ 10, 16 ] as const,
  /** Aimed petals appear within this height above the buttons, px, and at least MinimumHeight. */
  Height: 320,
  MinimumHeight: 36,
  /** At most this many petals at once. */
  MaximumPetals: 80,
  /** Seconds simulated before the first frame, so the scene starts in progress. */
  Prewarm: 25,
});

/** The fixed physics step, s. */
const Substep: number = 1 / 120;

/** What a petal is doing. */
export type PetalState = "airborne" | "resting" | "sliding";

/** One petal. */
export interface Petal {
  state: PetalState;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Bedrock's in-plane rotation, rad, its rate, and its spin-up. */
  roll: number;
  spin: number;
  readonly spinAcceleration: number;
  /** Flutter or tumble angle of the petal's plane from broadside, rad, and its rate. */
  pitch: number;
  pitchRate: number;
  /** Flutter frequency at terminal speed, Hz, and pitch energy as a share of the tipping energy. */
  readonly flutter: number;
  readonly swing: number;
  /** Turbulent torque noise. */
  torque: number;
  /** Bedrock's heading, as how much of the wind carries the petal along and how much aside. */
  readonly headingAlong: number;
  readonly headingAside: number;
  /** Direction of the flutter plane: how much of the glide is across the screen, and in depth. */
  readonly glideAcross: number;
  readonly glideDepth: number;
  /** Sprite in the 4 by 3 atlas, and texel size, px. */
  readonly sprite: number;
  readonly texel: number;
  /** Airborne age and lifetime, s; the age at which the fade-in ends; time since release for the wind ramp. */
  age: number;
  life: number;
  readonly fadeIn: number;
  windAge: number;
  /** On a button: which, how far along it, pile height beneath, landing order and time at rest. */
  surface: number;
  offset: number;
  lift: number;
  order: number;
  restTime: number;
  /** Wind speed that dislodges the petal, px/s, before the surface's hold and aging. */
  threshold: number;
  /** Sliding speed along the button, px/s. */
  slide: number;
  /** Orientation lying on the button, rad, its rate of turning while sliding, and progress of settling flat, 0 to 1. */
  restRoll: number;
  turn: number;
  settle: number;
  /** The airborne transform at landing, which settling blends from. */
  readonly landed: [ number, number, number, number ];
  /** Seconds this petal may lie on a button before it is pushed off. */
  patience: number;
  /** Pushed off for lying too long: it does not land again. */
  spent: boolean;
}

/** A button's box within the hero, px. */
export interface SurfaceRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** How far the button's face has sunk while pressed, px; petals on it sink with it. */
  readonly drop?: number;
}

/** Where and how to draw a petal: a 2D transform from sprite texels (centered) to hero px. */
export interface PetalPose {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  alpha: number;
  /** Behind the buttons' plane, so drawn under the hero copy. */
  behind: boolean;
  /** Showing its underside, which is a little darker. */
  underside: boolean;
}

/** Counts of petals in each state. */
export interface PetalCensus {
  readonly airborne: number;
  readonly resting: number;
  readonly sliding: number;
}

/** Options for a simulation. */
export interface SimulationOptions {
  readonly Random: Random;
  readonly Air: Air;
  /** Release petals on their own; tests that place petals by hand turn this off. */
  readonly Release?: boolean;
}

/** A button's top as petals meet it. */
interface Surface extends SurfaceRect {
  /** The ends of the surface, px. */
  readonly start: number;
  readonly end: number;
  /** Screen height of the surface's back edge, px, and how far down its front edge lies from it. */
  readonly rim: number;
  readonly reach: number;
  /** Pile heights by cell along the surface, then across its depth. */
  heights: Float32Array;
}

interface PendingRelease {
  readonly time: number;
  readonly x: number;
}

/** Cell width of a pile's height map, px. */
const PileCell: number = 3;

/** The share of the wind a petal feels Age seconds after release: Bedrock's ramp above a sheltered floor. */
export function WindShare(Age: number): number {
  const ramp: number = Math.pow(Math.min(Age, CherryLeavesParticle.CurveLength) / CherryLeavesParticle.CurveLength, CherryLeavesParticle.CurveExponent);
  return PetalPhysics.ShelteredShare + (1 - PetalPhysics.ShelteredShare) * ramp;
}

/** The mean of WindShare over the first Age seconds after release. */
function MeanWindShare(Age: number): number {
  const length: number = CherryLeavesParticle.CurveLength;
  const exponent: number = CherryLeavesParticle.CurveExponent;
  const within: number = Math.min(Age, length);
  // The integral of (t / L)^p over [0, a] is a (a / L)^p / (p + 1); past L the ramp is 1.
  const integral: number = (within * Math.pow(within / length, exponent)) / (exponent + 1) + Math.max(0, Age - length);
  const ramp: number = Age > 0 ? integral / Age : 0;
  return PetalPhysics.ShelteredShare + (1 - PetalPhysics.ShelteredShare) * ramp;
}

/** Where depth Z falls across a button's surface: 0 at its back edge, 1 at its front. */
function DepthShare(Z: number): number {
  return Clamp((Z + PetalPhysics.SurfaceHalfDepth) / (2 * PetalPhysics.SurfaceHalfDepth), 0, 1);
}

/** Screen height of a surface at depth Z, px, before any pile. */
function SurfaceLine(Item: Surface, Z: number): number {
  return Item.rim + DepthShare(Z) * Item.reach;
}

/** Smallest signed difference To - From between two angles, rad. */
function AngleDelta(From: number, To: number): number {
  return Math.atan2(Math.sin(To - From), Math.cos(To - From));
}

/** The petal shower. */
export class PetalSimulation {
  /** Petals in release order. */
  public readonly Petals: Petal[] = [];
  /** Air stirred by the visitor's pointer, which petals feel along with the wind. */
  public readonly Stirred: Stir = new Stir();
  private readonly random: Random;
  private readonly air: Air;
  private readonly release: boolean;
  private readonly rate: Drift;
  private readonly hold: Drift;
  private readonly sample: AirSample = { x: 0, y: 0, z: 0, vorticity: 0, gust: 0 };
  private readonly stirred: StirSample = { x: 0, y: 0, speed: 0 };
  private readonly pending: PendingRelease[] = [];
  /** Petals on the buttons, in landing order, so later ones lie on earlier ones. */
  private readonly landed: Petal[] = [];
  private readonly ordered: Petal[] = [];
  private surfaces: Surface[] = [];
  private aim: SurfaceRect | undefined;
  private width: number = 0;
  private height: number = 0;
  private time: number = 0;
  private hazard: number = 0;
  private nextRelease: number;
  private landings: number = 0;
  private leftover: number = 0;

  public constructor(Options: SimulationOptions) {
    this.random = Options.Random;
    this.air = Options.Air;
    this.release = Options.Release ?? true;
    this.rate = new Drift(this.random, Shower.RatePeriod);
    this.hold = new Drift(this.random, Settling.HoldPeriod);
    this.nextRelease = this.random.Exponential(1);
  }

  /** Seconds simulated so far. */
  public get Time(): number {
    return this.time;
  }

  /** The hero's size, px. */
  public get Width(): number {
    return this.width;
  }

  public get Height(): number {
    return this.height;
  }

  /** Sets the hero's size, px. */
  public Resize(Width: number, Height: number): void {
    this.width = Width;
    this.height = Height;
    this.air.Resize(Width, Height);
  }

  /** Sets the buttons' boxes. Petals on a button that is gone take to the air. */
  public SetSurfaces(Rects: readonly SurfaceRect[]): void {
    const next: Surface[] = Rects.map((Rect, Index) => {
      const width: number = Rect.right - Rect.left;
      const height: number = Rect.bottom - Rect.top;
      const start: number = Rect.left + Settling.Inset * width;
      const end: number = Rect.right - Settling.Inset * width;
      const cells: number = Math.max(1, Math.ceil((end - start) / PileCell)) * Settling.DepthCells;
      const previous: Surface | undefined = this.surfaces[Index];
      const heights: Float32Array = previous?.heights.length === cells ? previous.heights : new Float32Array(cells);
      return {
        left: Rect.left,
        top: Rect.top,
        right: Rect.right,
        bottom: Rect.bottom,
        drop: Rect.drop ?? 0,
        start,
        end,
        rim: Rect.top + (Rect.drop ?? 0) + Settling.Inset * height,
        reach: Settling.Reach * height,
        heights,
      };
    });
    this.surfaces = next;
    for (const petal of [ ...this.landed ]) {
      if (petal.surface >= next.length) {
        this.Launch(petal, 0);
      }
    }

    if (next.length === 0) {
      this.aim = undefined;
      return;
    }

    this.aim = {
      left: Math.min(...next.map((Surface) => Surface.left)),
      top: Math.min(...next.map((Surface) => Surface.top)),
      right: Math.max(...next.map((Surface) => Surface.right)),
      bottom: Math.max(...next.map((Surface) => Surface.bottom)),
    };
  }

  /** Advances by Delta seconds in fixed steps, carrying any remainder to the next call. */
  public Step(Delta: number): void {
    this.leftover = Math.min(this.leftover + Math.max(0, Delta), 0.25);
    while (this.leftover >= Substep) {
      this.leftover -= Substep;
      this.Tick(Substep);
    }
  }

  /** Simulates Seconds ahead without drawing, so the first frame shows a scene in progress. */
  public Prewarm(Seconds: number = Shower.Prewarm): void {
    for (let elapsed: number = 0; elapsed < Seconds; elapsed += Substep) {
      this.Tick(Substep);
    }
  }

  /** Releases a petal at a point, from rest, and returns it. */
  public Spawn(X: number, Y: number, Z?: number): Petal {
    const random: Random = this.random;
    // Bedrock picks the sprite column and the size from one variate, so shape and size go together.
    const shape: number = random.Next();
    const column: number = Math.floor(shape * CherryLeavesParticle.Columns);
    const row: number = Math.floor(random.Next() * CherryLeavesParticle.Rows);
    const size: number = shape > 0.5 ? CherryLeavesParticle.SmallSize : CherryLeavesParticle.LargeSize;
    const heading: number = (random.Next() * CherryLeavesParticle.HeadingSpread * Math.PI) / 180;
    const azimuth: number = random.Range(0, 2 * Math.PI);
    const tumbler: boolean = random.Next() < PetalPhysics.TumblerShare;
    const swing: readonly [ number, number ] = tumbler ? PetalPhysics.TumbleSwing : PetalPhysics.FlutterSwing;
    const degrees: number = Math.PI / 180;
    const petal: Petal = {
      state: "airborne",
      x: X,
      y: Y,
      z: Z ?? random.Range(-PetalPhysics.DepthRange, PetalPhysics.DepthRange),
      vx: 0,
      vy: 0,
      vz: 0,
      roll: random.Range(0, 2 * Math.PI),
      spin: random.Range(-CherryLeavesParticle.SpinRate, CherryLeavesParticle.SpinRate) * degrees,
      spinAcceleration: (random.Next() > 0.5 ? -1 : 1) * CherryLeavesParticle.SpinAcceleration * degrees,
      pitch: random.Range(-0.4, 0.4),
      pitchRate: 0,
      flutter: random.Range(PetalPhysics.Flutter[0], PetalPhysics.Flutter[1]),
      swing: random.Range(swing[0], swing[1]),
      torque: 0,
      headingAlong: Math.cos(heading),
      headingAside: Math.sin(heading) * random.Sign(),
      glideAcross: Math.cos(azimuth),
      glideDepth: Math.sin(azimuth),
      sprite: row * CherryLeavesParticle.Columns + column,
      texel: (2 * size * Block) / CherryLeavesParticle.SpriteTexels,
      age: 0,
      life: random.Range(Shower.Lifetime[0], Shower.Lifetime[1]),
      fadeIn: random.Range(Shower.FadeIn[0], Shower.FadeIn[1]),
      windAge: 0,
      surface: -1,
      offset: 0,
      lift: 0,
      order: 0,
      restTime: 0,
      threshold: 0,
      slide: 0,
      restRoll: 0,
      turn: 0,
      settle: 0,
      landed: [ 1, 0, 0, 1 ],
      patience: 0,
      spent: false,
    };
    this.Petals.push(petal);
    return petal;
  }

  /** Counts petals by state. */
  public Census(): PetalCensus {
    let airborne: number = 0;
    let resting: number = 0;
    let sliding: number = 0;
    for (const petal of this.Petals) {
      if (petal.state === "airborne") {
        airborne++;
      } else if (petal.state === "resting") {
        resting++;
      } else {
        sliding++;
      }
    }

    return { airborne, resting, sliding };
  }

  /** The current release rate, petals per second, before gusts. */
  public ReleaseRate(): number {
    return (Shower.AimedRate + Shower.StrayRate) * Math.exp(Shower.RateSwing * this.rate.At(this.time));
  }

  /**
   * Petals in the order to draw them: those lying on the buttons first, back to front with piled
   * petals over the ones beneath, then those in the air.
   */
  public Ordered(): readonly Petal[] {
    const ordered: Petal[] = this.ordered;
    ordered.length = 0;
    ordered.push(...this.landed);
    // A pile layer is a few px of depth on screen; the depth band is about four times its screen height.
    const key = (Item: Petal): number => Item.z + 6 * Item.lift;
    ordered.sort((First, Second) => key(First) - key(Second) || First.order - Second.order);
    for (const petal of this.Petals) {
      if (petal.state === "airborne") {
        ordered.push(petal);
      }
    }

    return ordered;
  }

  /** The surface's hold now: a slowly wandering multiplier on every petal's threshold. */
  public SurfaceHold(): number {
    return 1 + Settling.HoldSwing * this.hold.At(this.time);
  }

  /** Writes how to draw Item to Out and returns it. */
  public Pose(Item: Petal, Out: PetalPose): PetalPose {
    const perspective: number = PetalPhysics.Focal / (PetalPhysics.Focal - Clamp(Item.z, -PetalPhysics.Focal / 2, PetalPhysics.Focal / 2));
    const size: number = Item.texel * perspective;
    const fadeIn: number = Smoothstep(0, Item.fadeIn, Item.age);
    const fadeOut: number = Item.state === "airborne" ? Smoothstep(0, Shower.FadeOut, Item.life - Item.age) : 1;
    const floor: number = Smoothstep(0, 24, this.height - Item.y);
    const behind: boolean = Item.state === "airborne" && Item.z < -PetalPhysics.SurfaceHalfDepth;
    Out.alpha = CherryLeavesParticle.Opacity * fadeIn * fadeOut * floor * (behind ? 0.85 : 1);
    Out.behind = behind;
    Out.e = Item.x;
    Out.f = Item.y;
    if (Item.state === "airborne") {
      this.FlyingTransform(Item, size, Out);
      return Out;
    }

    // Lying flat: turned to its rest orientation, then flattened by the view from slightly above.
    const flatten: number = Settling.Flatten;
    const cos: number = Math.cos(Item.restRoll);
    const sin: number = Math.sin(Item.restRoll);
    const blend: number = 1 - Math.pow(1 - Item.settle, 3);
    const [ a, b, c, d ] = Item.landed;
    Out.a = a + (cos * size - a) * blend;
    Out.b = b + (flatten * sin * size - b) * blend;
    Out.c = c + (-sin * size - c) * blend;
    Out.d = d + (flatten * cos * size - d) * blend;
    Out.underside = false;
    return Out;
  }

  private FlyingTransform(Item: Petal, Size: number, Out: PetalPose): void {
    // Bedrock's billboard roll, with the petal's own flip foreshortening one sprite axis.
    const flip: number = Math.cos(Item.pitch);
    const across: number = Size * Math.max(0.18, Math.abs(flip));
    const cos: number = Math.cos(Item.roll);
    const sin: number = Math.sin(Item.roll);
    Out.a = cos * Size;
    Out.b = sin * Size;
    Out.c = -sin * across;
    Out.d = cos * across;
    Out.underside = flip < 0;
  }

  private Tick(Delta: number): void {
    this.time += Delta;
    this.air.Step(Delta);
    this.Stirred.Step(Delta);
    if (this.release) {
      this.Release(Delta);
    }

    this.BuildPiles(Delta);
    for (let index: number = this.Petals.length - 1; index >= 0; index--) {
      const petal: Petal = this.Petals[index];
      if (petal.state === "airborne") {
        this.Fly(petal, Delta);
        if (petal.age >= petal.life || petal.y > this.height + 12 || petal.x < -40 || petal.x > this.width + 10 * Block) {
          this.Petals.splice(index, 1);
        }
      } else {
        this.Lie(petal, Delta);
      }
    }
  }

  /** Releases petals: a wandering background rate, more in gusts, and flurries behind strong gusts. */
  private Release(Delta: number): void {
    const count: number = this.Petals.length;
    for (const front of this.air.TakeNewGusts()) {
      this.Flurry(front);
    }

    for (let index: number = this.pending.length - 1; index >= 0; index--) {
      const entry: PendingRelease = this.pending[index];
      if (this.time >= entry.time) {
        this.pending.splice(index, 1);
        if (count < Shower.MaximumPetals && this.aim !== undefined) {
          this.SpawnAimed(entry.x);
        }
      }
    }

    const aim: SurfaceRect | undefined = this.aim;
    const probeX: number = aim !== undefined ? (aim.left + aim.right) / 2 : this.width * 0.7;
    const probeY: number = aim !== undefined ? aim.top - Shower.Height / 2 : this.height * 0.3;
    const gust: number = Math.max(0, this.air.Sample(probeX, probeY, this.sample).gust);
    const crowding: number = Smoothstep(Shower.MaximumPetals, Shower.MaximumPetals * 0.7, count);
    this.hazard += this.ReleaseRate() * (1 + Shower.GustRelease * gust) * crowding * Delta;
    while (this.hazard >= this.nextRelease) {
      this.hazard -= this.nextRelease;
      this.nextRelease = this.random.Exponential(1);
      const aimed: boolean = aim !== undefined && this.random.Next() < Shower.AimedRate / (Shower.AimedRate + Shower.StrayRate);
      if (aimed) {
        this.SpawnAimed();
      } else {
        this.SpawnStray();
      }
    }
  }

  /** Schedules petals shaken loose by a strong gust, each as the front reaches it. */
  private Flurry(Front: Gust): void {
    const aim: SurfaceRect | undefined = this.aim;
    if (aim === undefined || Front.amplitude < Shower.FlurryThreshold) {
      return;
    }

    const extra: number = Math.floor((Front.amplitude - Shower.FlurryThreshold) / Shower.FlurryStep);
    const total: number = Math.min(Shower.FlurryMaximum, extra + Math.floor(this.random.Range(1, 4)));
    for (let index: number = 0; index < total; index++) {
      const x: number = this.AimedX(this.random.Range(Shower.MinimumHeight, Shower.Height));
      this.pending.push({ time: GustArrival(Front, x, this.air.Direction) + this.random.Range(0, 1.2), x });
    }
  }

  /** An x upwind of the buttons from which a petal falling Fall px tends to cross them. */
  private AimedX(Fall: number): number {
    const aim: SurfaceRect = this.aim!;
    const span: number = aim.right - aim.left;
    // Expected drift per px fallen: the wind the petal feels on its way down over its fall speed.
    const fallTime: number = Fall / PetalPhysics.TerminalSpeed;
    const along: number = Math.sin((CherryLeavesParticle.HeadingSpread * Math.PI) / 180) / ((CherryLeavesParticle.HeadingSpread * Math.PI) / 180);
    const drift: number = (this.air.Mean * along * MeanWindShare(fallTime) * Fall) / PetalPhysics.TerminalSpeed;
    return this.random.Range(aim.left - 0.25 * span, aim.right + 0.15 * span) - this.air.Direction * drift;
  }

  private SpawnAimed(X?: number): void {
    const aim: SurfaceRect = this.aim!;
    const fall: number = this.random.Range(Shower.MinimumHeight, Shower.Height);
    this.Spawn(X ?? this.AimedX(fall), aim.top - fall);
  }

  private SpawnStray(): void {
    const aim: SurfaceRect | undefined = this.aim;
    const left: number = aim !== undefined ? Math.min(aim.left - 0.5 * (aim.right - aim.left), this.width * 0.45) : this.width * 0.4;
    const bottom: number = aim !== undefined ? Math.max(aim.top, this.height * 0.55) : this.height * 0.6;
    const y: number = this.random.Range(-20, bottom);
    this.Spawn(this.random.Range(left, this.width + 1.5 * Block), y);
  }

  /** Stacks lying petals in landing order, so each rests on what lies beneath it. */
  private BuildPiles(Delta: number): void {
    for (const surface of this.surfaces) {
      surface.heights.fill(0);
    }

    const ease: number = 1 - Math.exp(-Delta / 0.08);
    const rows: number = Settling.DepthCells;
    for (const petal of this.landed) {
      const surface: Surface | undefined = this.surfaces[petal.surface];
      if (surface === undefined) {
        continue;
      }

      const columns: number = surface.heights.length / rows;
      const half: number = 1.5 * petal.texel;
      const first: number = Math.max(0, Math.floor((petal.offset - half) / PileCell));
      const last: number = Math.min(columns - 1, Math.floor((petal.offset + half) / PileCell));
      const depth: number = DepthShare(petal.z);
      const spread: number = half / (2 * PetalPhysics.SurfaceHalfDepth);
      const near: number = Clamp(Math.floor((depth - spread) * rows), 0, rows - 1);
      const far: number = Clamp(Math.floor((depth + spread) * rows), 0, rows - 1);
      let base: number = 0;
      for (let cell: number = first; cell <= last; cell++) {
        for (let row: number = near; row <= far; row++) {
          base = Math.max(base, surface.heights[cell * rows + row]);
        }
      }

      petal.lift += (base - petal.lift) * ease;
      for (let cell: number = first; cell <= last; cell++) {
        for (let row: number = near; row <= far; row++) {
          surface.heights[cell * rows + row] = base + Settling.Layer;
        }
      }
    }
  }

  /** The pile's height on a surface at x and depth z, px. */
  private PileAt(Item: Surface, X: number, Z: number): number {
    const rows: number = Settling.DepthCells;
    const cell: number = Math.floor((X - Item.start) / PileCell);
    if (cell < 0 || cell >= Item.heights.length / rows) {
      return 0;
    }

    return Item.heights[cell * rows + Math.min(rows - 1, Math.floor(DepthShare(Z) * rows))];
  }

  private Fly(Item: Petal, Delta: number): void {
    const air: AirSample = this.air.Sample(Item.x, Item.y, this.sample);
    const stirred: StirSample = this.Stirred.Sample(Item.x, Item.y, this.stirred);
    // Bedrock's ramp: a released petal comes to feel the wind, along its own heading. The pointer's
    // air is right beside it, so it feels all of that.
    const share: number = WindShare(Item.windAge);
    const windX: number = air.x * share * Item.headingAlong + stirred.x;
    const windY: number = air.y + stirred.y;
    // Bedrock's heading also turns some of the drift into depth; mostly the petal drifts across.
    const windZ: number = air.z + Math.abs(air.x) * share * Item.headingAside * 0.15;

    // Pitch: a pendulum about broadside whose energy settles at the petal's own swing. Below the
    // tipping energy the petal flutters; above it, it tumbles. Turbulence kicks it between the two.
    const relative: number = Math.hypot(Item.vx - windX, Item.vy - windY, Item.vz - windZ);
    const speedRatio: number = Clamp(relative / PetalPhysics.TerminalSpeed, 0.4, 1.8);
    const omega: number = 2 * Math.PI * Item.flutter * Math.sqrt(speedRatio);
    const omega2: number = omega * omega;
    const energy: number = 0.5 * Item.pitchRate * Item.pitchRate + 0.25 * omega2 * (1 - Math.cos(2 * Item.pitch));
    const tipping: number = 0.5 * omega2;
    const memory: number = PetalPhysics.TorqueMemory;
    Item.torque += (-Item.torque / memory) * Delta + Math.sqrt((2 * Delta) / memory) * this.random.Normal();
    const turbulence: number = PetalPhysics.TorqueCalm + PetalPhysics.TorqueGust * Math.abs(air.gust)
      + (PetalPhysics.TorqueStir * stirred.speed) / Block;
    const torque: number = -0.5 * omega2 * Math.sin(2 * Item.pitch)
      - PetalPhysics.FlutterRegulation * (energy / (Item.swing * tipping) - 1) * Item.pitchRate
      + 0.25 * omega2 * turbulence * Item.torque;
    Item.pitchRate += torque * Delta;
    Item.pitch = AngleDelta(0, Item.pitch + Item.pitchRate * Delta);

    // Tilted, a petal glides; tumbling, it drifts toward the way it turns.
    const cos: number = Math.cos(Item.pitch);
    let glide: number = PetalPhysics.GlideRatio * PetalPhysics.TerminalSpeed * Math.sin(2 * Item.pitch);
    if (energy > tipping) {
      glide += PetalPhysics.TumbleDrift * PetalPhysics.TerminalSpeed * Math.sign(Item.pitchRate);
    }

    // Quadratic drag toward the air plus glide, stronger broadside. Implicit, so it is stable.
    const drag: number = (PetalPhysics.Gravity * (PetalPhysics.EdgeDrag + (1 - PetalPhysics.EdgeDrag) * cos * cos))
      / (PetalPhysics.TerminalSpeed * PetalPhysics.TerminalSpeed);
    const targetX: number = windX + glide * Item.glideAcross;
    const targetZ: number = windZ + glide * Item.glideDepth;
    Item.vy += PetalPhysics.Gravity * Delta;
    const ux: number = Item.vx - targetX;
    const uy: number = Item.vy - windY;
    const uz: number = Item.vz - targetZ;
    const factor: number = 1 / (1 + drag * Math.hypot(ux, uy, uz) * Delta);
    Item.vx = targetX + ux * factor;
    Item.vy = windY + uy * factor;
    Item.vz = targetZ + uz * factor;

    // Bedrock's spin-up until air drag balances it, plus turning with the local eddy.
    const headroom: number = 1 - Clamp((Item.spin * Math.sign(Item.spinAcceleration)) / PetalPhysics.MaxSpin, -1, 1);
    Item.spin += Item.spinAcceleration * headroom * Delta;
    Item.roll += (Item.spin + 0.5 * air.vorticity) * Delta;

    const previousY: number = Item.y;
    const previousZ: number = Item.z;
    Item.x += Item.vx * Delta;
    Item.y += Item.vy * Delta;
    Item.z += Item.vz * Delta;
    Item.age += Delta;
    Item.windAge += Delta;
    this.Collide(Item, previousY, previousZ);
  }

  /** Lands a petal that comes down on a button's surface at its own depth, and keeps others out of the buttons. */
  private Collide(Item: Petal, PreviousY: number, PreviousZ: number): void {
    if (Math.abs(Item.z) > PetalPhysics.SurfaceHalfDepth) {
      return;
    }

    const bottom: number = 1.5 * Item.texel * Settling.Flatten;
    for (let index: number = 0; index < this.surfaces.length; index++) {
      const surface: Surface = this.surfaces[index];
      if (Item.x < surface.left || Item.x > surface.right) {
        continue;
      }

      // Past the surface's ends the button's top is its own edge, which nothing lands on.
      const within: boolean = Item.x > surface.start && Item.x < surface.end;
      const line: number = within ? SurfaceLine(surface, Item.z) : surface.top + (surface.drop ?? 0);
      if (within && !Item.spent) {
        // The surface's height follows depth, so the petal was above it where it was a step ago.
        const pile: number = this.PileAt(surface, Item.x, Item.z);
        const contact: number = line - pile;
        if (PreviousY + bottom <= SurfaceLine(surface, PreviousZ) - pile && Item.y + bottom > contact) {
          this.Impact(Item, index, contact - bottom);
          return;
        }
      }

      if (Item.y + bottom > line && Item.y < surface.bottom) {
        // Drifted into the button's depth below its surface: slip past its face instead.
        const side: number = Item.z !== 0 ? Math.sign(Item.z) : this.random.Sign();
        Item.z = side * (PetalPhysics.SurfaceHalfDepth + 1);
        Item.vz = side * Math.abs(Item.vz);
        return;
      }
    }
  }

  private Impact(Item: Petal, Index: number, ContactY: number): void {
    const surface: Surface = this.surfaces[Index];
    const full: boolean = this.landed.filter((Other) => Other.surface === Index).length >= (surface.end - surface.start) / Settling.Capacity;
    if (full) {
      // No room: it rolls off the pile, over the front or back of the button.
      const side: number = Item.z !== 0 ? Math.sign(Item.z) : this.random.Sign();
      Item.z = side * (PetalPhysics.SurfaceHalfDepth + 1);
      Item.vz = side * Math.abs(Item.vz);
      return;
    }

    const edgeOn: number = Math.abs(Math.sin(Item.pitch));
    if (this.random.Next() < Settling.GlanceChance * edgeOn) {
      // Glances off: a light bounce and a kick to its pitch.
      Item.y = ContactY;
      Item.vy = -Settling.Restitution * Math.abs(Item.vy);
      Item.pitchRate += this.random.Range(-6, 6);
      return;
    }

    const pose: PetalPose = this.Pose(Item, { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, alpha: 0, behind: false, underside: false });
    Item.landed[0] = pose.a;
    Item.landed[1] = pose.b;
    Item.landed[2] = pose.c;
    Item.landed[3] = pose.d;
    Item.state = "resting";
    Item.surface = Index;
    Item.offset = Item.x - surface.start;
    Item.lift = SurfaceLine(surface, Item.z) - (ContactY + 1.5 * Item.texel * Settling.Flatten);
    Item.order = this.landings++;
    Item.restTime = 0;
    Item.patience = this.random.Range(Settling.LongestRest[0], Settling.LongestRest[1]);
    Item.threshold = this.random.LogNormal(Settling.Threshold, Settling.ThresholdSpread);
    Item.slide = 0;
    Item.turn = 0;
    Item.restRoll = Item.roll;
    Item.settle = 0;
    Item.vx = 0;
    Item.vy = 0;
    Item.vz = 0;
    this.landed.push(Item);
  }

  /** Puts a lying petal at its place on its surface. */
  private Place(Item: Petal, On: Surface): void {
    Item.x = On.start + Item.offset;
    Item.y = SurfaceLine(On, Item.z) - Item.lift - 1.5 * Item.texel * Settling.Flatten;
  }

  /**
   * A petal on a button: settling flat, held by static friction until the wind beats it, then
   * gliding against a lower kinetic friction and coasting to a stop, lifting off in strong air, and
   * pushed off once it has lain there long enough.
   */
  private Lie(Item: Petal, Delta: number): void {
    const surface: Surface | undefined = this.surfaces[Item.surface];
    if (surface === undefined) {
      this.Launch(Item, 0);
      return;
    }

    if (Item.age < Item.fadeIn) {
      Item.age += Delta;
    }

    Item.restTime += Delta;
    Item.settle = Math.min(1, Item.settle + Delta / Settling.SettleTime);
    const length: number = surface.end - surface.start;
    if (Item.state === "resting") {
      // A button can narrow on resize; keep its petals on it.
      Item.offset = Clamp(Item.offset, 1, length - 1);
    }

    this.Place(Item, surface);
    if (Item.restTime > Item.patience) {
      // Lain too long: a small push downwind sends it on its way, and it does not settle again.
      Item.spent = true;
      this.Launch(Item, this.random.Range(Settling.NudgeLift[0], Settling.NudgeLift[1]), this.air.Direction * this.random.Range(Settling.NudgeAlong[0], Settling.NudgeAlong[1]));
      return;
    }

    const air: AirSample = this.air.Sample(Item.x, Item.y, this.sample);
    const stirred: StirSample = this.Stirred.Sample(Item.x, Item.y, this.stirred);
    const windward: number = this.air.Direction < 0 ? surface.end - Item.x : Item.x - surface.start;
    const exposure: number = Settling.SurfaceShare
      + Settling.EdgeShare * Math.exp(-Math.max(0, windward) / Settling.EdgeLength)
      + (Settling.LayerShare * Item.lift) / Settling.Layer;
    const push: number = air.x * exposure + stirred.x * Settling.StirShare;
    const uplift: number = Math.max(0, -stirred.y) * Settling.StirShare;
    const aging: number = Settling.AgedHold + (1 - Settling.AgedHold) * Math.exp(-Item.restTime / Settling.AgingTime);
    const hold: number = Item.threshold * this.SurfaceHold() * aging * (Item.lift > 0.5 ? Settling.PileHold : 1);
    const ratio: number = Math.abs(push) / hold;
    if (Item.state === "resting" && ratio > Settling.StartRatio) {
      Item.state = "sliding";
      Item.slide = 0;
    }

    if (Item.state === "sliding") {
      // Kinetic friction takes a fixed share of the hold; the wind beyond it drives the glide, which
      // follows the wind smoothly. With too little wind the petal coasts to a stop.
      const kinetic: number = Settling.KineticRatio * hold;
      if (Math.abs(push) > kinetic) {
        const target: number = Math.sign(push) * (Math.abs(push) - kinetic) * Settling.SlideGain;
        Item.slide += (target - Item.slide) * (1 - Math.exp(-Delta / Settling.SlideResponse));
      } else {
        Item.slide -= Math.sign(Item.slide) * Math.min(Math.abs(Item.slide), Settling.SlideDeceleration * Delta);
      }

      Item.turn += (Item.slide * Settling.TurnRate - Item.turn) * (1 - Math.exp(-Delta / Settling.TurnResponse));
      Item.restRoll += Item.turn * Delta;
      Item.offset += Item.slide * Delta;
      this.Place(Item, surface);
      if (Item.offset < 0 || Item.offset > length) {
        // Over the end of the surface: it tips off.
        this.Launch(Item, this.random.Range(0, 0.1 * Block));
        return;
      }

      if (Math.abs(Item.slide) < Settling.StopSpeed && ratio < Settling.StartRatio) {
        Item.state = "resting";
        Item.slide = 0;
        Item.turn = 0;
      }
    }

    // Strong air along the surface, or the pointer's air lifting under it, carries it off.
    const lifting: number = Math.hypot(push, 2 * uplift) / hold;
    if (lifting > Settling.LiftRatio && this.random.Next() < Settling.LiftRate * Math.exp(3 * (lifting - Settling.LiftRatio)) * Delta) {
      this.Launch(Item, this.random.Range(Settling.LiftSpeed[0], Settling.LiftSpeed[1]));
    }
  }

  /** Puts a petal on a button back in the air with an upward speed Kick and a speed Along the button, px/s. */
  private Launch(Item: Petal, Kick: number, Along: number = Item.slide): void {
    const index: number = this.landed.indexOf(Item);
    if (index >= 0) {
      this.landed.splice(index, 1);
    }

    Item.state = "airborne";
    Item.surface = -1;
    Item.vx = Along;
    Item.vy = -Kick;
    Item.vz = this.random.Range(-0.1, 0.1) * Block;
    Item.y -= 1;
    Item.roll = Item.restRoll;
    Item.pitch = this.random.Range(-0.7, 0.7);
    Item.pitchRate = this.random.Sign() * this.random.Range(4, 10);
    Item.windAge = Math.max(Item.windAge, CherryLeavesParticle.CurveLength);
    Item.life = Item.age + this.random.Range(Settling.AfterLife[0], Settling.AfterLife[1]);
    Item.slide = 0;
    Item.turn = 0;
  }
}
