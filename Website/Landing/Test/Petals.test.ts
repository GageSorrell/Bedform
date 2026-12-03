/**
 * The hero petal simulation: Bedrock's wind ramp, falling and flutter in still air, drift in wind,
 * landing, holding, gliding and blowing off a button, air stirred by the pointer, the canopy breeze,
 * the shower over ten minutes, and the petals' depth of field.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DepthOfField, DistanceToBox, FocusBlur, type FocusBox } from "../app/_petals/Focus";
import { Random } from "../app/_petals/Random";
import {
  CherryLeavesParticle,
  PetalPhysics,
  PetalSimulation,
  Settling,
  Shower,
  WindShare,
  type Petal,
  type PetalPose,
  type SurfaceRect,
} from "../app/_petals/Simulation";
import { PetalShapes, SpriteTexels } from "../app/_petals/Sprites";
import { Hand } from "../app/_petals/Stir";
import { Block, Breeze, Eddies, Wind, type Air, type AirSample, type Gust } from "../app/_petals/Wind";

/** Uniform air whose speed a test can change. */
class TestAir implements Air {
  public Speed: number = 0;
  public Time: number = 0;

  public get Mean(): number {
    return Math.abs(this.Speed);
  }

  public get Direction(): number {
    return -1;
  }

  public Resize(): void {}

  public Step(Delta: number): void {
    this.Time += Delta;
  }

  public Sample(_X: number, _Y: number, Out: AirSample): AirSample {
    Out.x = -this.Speed;
    Out.y = 0;
    Out.z = 0;
    Out.vorticity = 0;
    Out.gust = 0;
    return Out;
  }

  public TakeNewGusts(): readonly Gust[] {
    return [];
  }
}

/** The two hero buttons at a 1440 by 900 viewport, relative to the hero. */
const Buttons: readonly SurfaceRect[] = [
  { left: 833, top: 434, right: 965, bottom: 478 },
  { left: 977, top: 434, right: 1113, bottom: 478 },
];

function Quiet(Seed: number, Air: Air = new TestAir()): PetalSimulation {
  const simulation: PetalSimulation = new PetalSimulation({ Random: new Random(Seed), Air, Release: false });
  simulation.Resize(1440, 590);
  return simulation;
}

function Run(Simulation: PetalSimulation, Seconds: number, Each?: (Time: number) => void): void {
  for (let elapsed: number = 0; elapsed < Seconds; elapsed += 1 / 60) {
    Simulation.Step(1 / 60);
    Each?.(elapsed);
  }
}

function NewPose(): PetalPose {
  return { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, alpha: 0, behind: false, underside: false };
}

describe("Bedrock's wind ramp", () => {
  it("starts at the sheltered share and reaches the whole wind at curve_len", () => {
    assert.equal(WindShare(0), PetalPhysics.ShelteredShare);
    assert.equal(WindShare(CherryLeavesParticle.CurveLength), 1);
    assert.equal(WindShare(60), 1);
    const half: number = PetalPhysics.ShelteredShare + (1 - PetalPhysics.ShelteredShare) * Math.pow(0.5, 1.25);
    assert.ok(Math.abs(WindShare(CherryLeavesParticle.CurveLength / 2) - half) < 1e-12);
    for (let age: number = 0; age < 15; age += 0.5) {
      assert.ok(WindShare(age + 0.5) > WindShare(age));
    }
  });
});

describe("falling", () => {
  it("falls at about its terminal speed in still air, and flutters as it goes", () => {
    for (let seed: number = 1; seed <= 12; seed++) {
      const simulation: PetalSimulation = Quiet(seed);
      const petal: Petal = simulation.Spawn(700, -2000, 0);
      Run(simulation, 2);
      const startY: number = petal.y;
      let largestPitch: number = 0;
      Run(simulation, 6, () => {
        largestPitch = Math.max(largestPitch, Math.abs(petal.pitch));
      });
      const speed: number = (petal.y - startY) / 6;
      assert.ok(
        speed > 0.8 * PetalPhysics.TerminalSpeed && speed < 2 * PetalPhysics.TerminalSpeed,
        `seed ${seed}: mean fall ${speed.toFixed(1)} px/s`,
      );
      assert.ok(largestPitch > 0.2, `seed ${seed}: pitch never left broadside`);
    }
  });

  it("is carried downwind, more as Bedrock's ramp brings it the whole wind", () => {
    const air: TestAir = new TestAir();
    air.Speed = Block;
    let early: number = 0;
    let late: number = 0;
    for (let seed: number = 1; seed <= 12; seed++) {
      const simulation: PetalSimulation = Quiet(seed, air);
      const petal: Petal = simulation.Spawn(1400, -5000, 0);
      petal.life = 1000;
      Run(simulation, 1);
      const x1: number = petal.x;
      Run(simulation, 2);
      early += (petal.x - x1) / 2;
      Run(simulation, 12);
      const x15: number = petal.x;
      Run(simulation, 2);
      late += (petal.x - x15) / 2;
    }

    early /= 12;
    late /= 12;
    assert.ok(early < 0 && late < 0, "drifts left with the wind");
    assert.ok(late < early * 1.8, `late drift ${late.toFixed(1)} px/s should exceed early ${early.toFixed(1)} px/s`);
    assert.ok(late > -Block * 1.2, "never outruns the wind by much");
  });
});

describe("a button", () => {
  function Landed(Seed: number, Air: TestAir): [ PetalSimulation, Petal ] {
    const simulation: PetalSimulation = Quiet(Seed, Air);
    simulation.SetSurfaces(Buttons);
    const petal: Petal = simulation.Spawn(900, Buttons[0].top - 30, 0);
    Run(simulation, 3);
    return [ simulation, petal ];
  }

  it("catches a petal that falls onto it, which settles flat on the top", () => {
    const [ simulation, petal ] = Landed(3, new TestAir());
    assert.equal(petal.state, "resting");
    assert.equal(petal.surface, 0);
    // It lies across the surface at its own depth; the surface reaches down into the button from just inside its top.
    const height: number = Buttons[0].bottom - Buttons[0].top;
    const across: number = (petal.z + PetalPhysics.SurfaceHalfDepth) / (2 * PetalPhysics.SurfaceHalfDepth);
    assert.ok(across >= 0 && across <= 1, "landed within the surface's depth");
    const line: number = Buttons[0].top + (Settling.Inset + across * Settling.Reach) * height;
    assert.ok(Math.abs(petal.y + 1.5 * petal.texel * Settling.Flatten - line) < 0.5);
    const pose: PetalPose = simulation.Pose(petal, NewPose());
    const flattening: number = Math.hypot(pose.b, pose.d) / Math.hypot(pose.a, pose.c);
    assert.ok(Math.abs(flattening - Settling.Flatten) < 1e-6, `lies flattened (${flattening.toFixed(3)})`);
    assert.equal(pose.behind, false);
  });

  it("holds the petal in a light breeze, and loses it to a strong gust", () => {
    const air: TestAir = new TestAir();
    const [ simulation, petal ] = Landed(3, air);
    air.Speed = 0.6 * Block;
    Run(simulation, 20);
    assert.notEqual(petal.state, "airborne", "a light breeze leaves it in place");
    const restingX: number = petal.x;

    air.Speed = 3.5 * Block;
    Run(simulation, 4);
    assert.equal(petal.state, "airborne", "a strong gust blows it off");
    assert.ok(petal.x < restingX, "downwind");
  });

  it("stacks later petals on earlier ones", () => {
    const simulation: PetalSimulation = Quiet(5);
    simulation.SetSurfaces(Buttons);
    const lower: Petal = simulation.Spawn(900, Buttons[0].top - 20, 0);
    Run(simulation, 2);
    const upper: Petal = simulation.Spawn(lower.x, Buttons[0].top - 20, 0);
    Run(simulation, 2);
    assert.equal(lower.state, "resting");
    assert.equal(upper.state, "resting");
    assert.ok(upper.lift > 0.5, `upper lies on the lower (lift ${upper.lift.toFixed(2)})`);
  });

  it("drops its petals with a face that sinks when pressed", () => {
    const [ simulation, petal ] = Landed(3, new TestAir());
    const pressed: SurfaceRect[] = [ { ...Buttons[0], drop: 4 }, Buttons[1] ];
    const before: number = petal.y;
    simulation.SetSurfaces(pressed);
    Run(simulation, 0.1);
    assert.ok(Math.abs(petal.y - before - 4) < 0.5);
  });

  it("catches petals on a surface inset from its edges, higher toward the back", () => {
    const height: number = Buttons[0].bottom - Buttons[0].top;
    const width: number = Buttons[0].right - Buttons[0].left;
    const depth: number = 0.8 * PetalPhysics.SurfaceHalfDepth;
    const lying: number[] = [];
    for (const z of [ -depth, depth ]) {
      const simulation: PetalSimulation = Quiet(4);
      simulation.SetSurfaces(Buttons);
      const petal: Petal = simulation.Spawn(900, Buttons[0].top - 10, z);
      // Fall straight, so it lands at the depth it started at.
      Object.assign(petal, { glideDepth: 0 });
      Run(simulation, 2);
      assert.equal(petal.state, "resting");
      const bottom: number = petal.y + 1.5 * petal.texel * Settling.Flatten;
      assert.ok(bottom >= Buttons[0].top + Settling.Inset * height - 0.5, "below the surface's pulled-in top edge");
      assert.ok(bottom <= Buttons[0].top + (Settling.Inset + Settling.Reach) * height + 0.5, "within its reach into the button");
      lying.push(bottom);
    }

    assert.ok(lying[0] < lying[1] - 2, "the back of the surface is higher on screen than its front");

    // Just inside the button's side but outside the surface's end, nothing lands.
    const simulation: PetalSimulation = Quiet(4);
    simulation.SetSurfaces(Buttons);
    const outside: Petal = simulation.Spawn(Buttons[0].left + 0.5 * Settling.Inset * width, Buttons[0].top - 10, 0);
    Object.assign(outside, { glideAcross: 0, glideDepth: 0 });
    Run(simulation, 2);
    assert.equal(outside.state, "airborne");
  });

  it("lies still at rest in a breeze, without trembling", () => {
    const air: TestAir = new TestAir();
    const [ simulation, petal ] = Landed(3, air);
    air.Speed = 0.5 * Block;
    Run(simulation, 1);
    assert.equal(petal.state, "resting");
    const first: PetalPose = simulation.Pose(petal, NewPose());
    Run(simulation, 5, () => {
      const pose: PetalPose = simulation.Pose(petal, NewPose());
      assert.ok(Math.abs(pose.a - first.a) + Math.abs(pose.b - first.b) + Math.abs(pose.c - first.c) + Math.abs(pose.d - first.d) < 1e-9);
      assert.ok(Math.abs(pose.e - first.e) < 1e-9 && Math.abs(pose.f - first.f) < 1e-9);
    });
  });

  it("glides on a wind that beats its hold, turning slowly one way, and coasts to a stop", () => {
    const air: TestAir = new TestAir();
    const [ simulation, petal ] = Landed(3, air);
    assert.equal(petal.state, "resting");
    const start: number = petal.x;
    // Push it at a little over its hold, short of lifting it.
    air.Speed = (1.05 * petal.threshold * simulation.SurfaceHold()) / Settling.SurfaceShare / 1.06;
    let slid: boolean = false;
    let turning: number = 0;
    let previousRoll: number = petal.restRoll;
    const step = (): void => {
      assert.notEqual(petal.state, "airborne", "stays on the button");
      slid ||= petal.state === "sliding";
      const change: number = petal.restRoll - previousRoll;
      if (Math.abs(change) > 1e-12) {
        assert.ok(turning === 0 || Math.sign(change) === turning, "never turns back and forth");
        turning = Math.sign(change);
      }

      previousRoll = petal.restRoll;
    };
    Run(simulation, 0.8, step);
    assert.ok(slid, "the wind set it sliding");
    const windless: number = petal.x;
    air.Speed = 0;
    Run(simulation, 3, step);
    assert.equal(petal.state, "resting", "came to rest");
    assert.ok(petal.x < start - 2, `slid downwind (${(petal.x - start).toFixed(1)} px)`);
    assert.ok(petal.x < windless - 0.5, "coasted on after the wind dropped");
  });

  it("pushes off a petal that has lain too long, which then does not settle again", () => {
    const [ simulation, petal ] = Landed(3, new TestAir());
    assert.equal(petal.state, "resting");
    assert.ok(petal.patience >= Settling.LongestRest[0] && petal.patience <= Settling.LongestRest[1]);
    const restingX: number = petal.x;
    Run(simulation, petal.patience + 0.2);
    assert.equal(petal.state, "airborne");
    assert.equal(petal.spent, true);
    Run(simulation, 3, () => assert.equal(petal.state, "airborne"));
    assert.ok(petal.y > Buttons[0].bottom || petal.x < Buttons[0].left, "left the button");
    assert.ok(petal.x < restingX, "pushed downwind");
  });

  it("lets petals that miss its depth pass in front of or behind it", () => {
    const simulation: PetalSimulation = Quiet(9);
    simulation.SetSurfaces(Buttons);
    const behind: Petal = simulation.Spawn(900, Buttons[0].top - 30, -PetalPhysics.DepthRange);
    Run(simulation, 4);
    assert.equal(behind.state, "airborne");
    assert.ok(behind.y > Buttons[0].bottom, "fell past the button");
    assert.equal(simulation.Pose(behind, NewPose()).behind, true);
  });
});

describe("the pointer", () => {
  /** Where a petal in still air has drifted after a pointer stroke passes Gap px below it at Speed px/s. */
  function AfterStroke(Speed: number, Gap: number): number {
    const simulation: PetalSimulation = Quiet(21);
    const petal: Petal = simulation.Spawn(600, 200, 0);
    petal.life = 1000;
    Run(simulation, 1);
    const x: number = petal.x;
    if (Speed > 0) {
      const y: number = petal.y + Gap;
      const length: number = Speed / 30;
      simulation.Stirred.Stroke(x - length / 2, y, x + length / 2, y, Speed, 0);
    }

    Run(simulation, 0.8);
    return petal.x - x;
  }

  it("moves petals near it without touching them, more the faster it moves", () => {
    const still: number = AfterStroke(0, 0);
    const slow: number = AfterStroke(400, Hand.Reach * 0.6) - still;
    const fast: number = AfterStroke(1600, Hand.Reach * 0.6) - still;
    const far: number = AfterStroke(1600, Hand.Reach * 5) - still;
    assert.ok(slow > 2, `a slow stroke moves it ${slow.toFixed(1)} px`);
    assert.ok(fast > 2 * slow, `a fast stroke moves it further (${fast.toFixed(1)} px)`);
    assert.ok(Math.abs(far) < 0.5, "a distant stroke leaves it be");
  });

  it("blows resting petals off a button in a quick sweep, but not in a slow one", () => {
    const swept = (Seed: number, Speed: number): boolean => {
      const simulation: PetalSimulation = Quiet(Seed);
      simulation.SetSurfaces(Buttons);
      const petal: Petal = simulation.Spawn(900, Buttons[0].top - 30, 0);
      Run(simulation, 3);
      assert.equal(petal.state, "resting");
      const y: number = petal.y - 10;
      const x: number = petal.x + 120;
      const step: number = Speed / 60;
      for (let at: number = 0; at < 240; at += step) {
        simulation.Stirred.Stroke(x - at, y, x - at - step, y, -Speed, 0);
        Run(simulation, 1 / 60);
      }

      Run(simulation, 0.6);
      return simulation.Census().airborne === 1;
    };

    const seeds: number[] = [ 1, 2, 3, 4, 5, 6, 7, 8 ];
    const quick: number = seeds.filter((Seed) => swept(Seed, 2400)).length;
    const slow: number = seeds.filter((Seed) => swept(Seed, 200)).length;
    assert.ok(quick >= 6, `a quick sweep cleared ${quick} of 8`);
    assert.ok(slow <= 1, `a slow sweep cleared ${slow} of 8`);
  });

  it("pushes petals out in every direction with a tap", () => {
    const center: [ number, number ] = [ 600, 300 ];
    const spread = (Tap: boolean): number[] => {
      const simulation: PetalSimulation = Quiet(30);
      const petals: Petal[] = [ 0, 1, 2, 3 ].map((Index) => {
        const angle: number = (Index * Math.PI) / 2;
        const petal: Petal = simulation.Spawn(center[0] + 40 * Math.cos(angle), center[1] + 40 * Math.sin(angle), 0);
        petal.life = 1000;
        return petal;
      });
      if (Tap) {
        simulation.Stirred.Tap(center[0], center[1]);
      }

      Run(simulation, 0.5);
      return petals.map((Item) => Math.hypot(Item.x - center[0], Item.y - center[1]));
    };

    const calm: number[] = spread(false);
    const tapped: number[] = spread(true);
    for (let index: number = 0; index < 4; index++) {
      assert.ok(tapped[index] > calm[index] + 5, `petal ${index} pushed out (${(tapped[index] - calm[index]).toFixed(1)} px)`);
    }

    assert.ok(Math.max(...tapped) - Math.min(...tapped) < 60, "a small push, alike all round");
  });
});

describe("the breeze", () => {
  it("has divergence-free eddies of about unit speed", () => {
    const eddies: Eddies = new Eddies(new Random(4));
    const out: AirSample = { x: 0, y: 0, z: 0, vorticity: 0, gust: 0 };
    const step: number = 0.01;
    let squares: number = 0;
    let samples: number = 0;
    for (let x: number = 0; x < 1400; x += 37) {
      for (let y: number = 0; y < 600; y += 41) {
        const u1: number = eddies.Sample(x + step, y, 0, 3, out).x;
        const u0: number = eddies.Sample(x - step, y, 0, 3, out).x;
        const v1: number = eddies.Sample(x, y + step, 0, 3, out).y;
        const v0: number = eddies.Sample(x, y - step, 0, 3, out).y;
        const divergence: number = (u1 - u0 + v1 - v0) / (2 * step);
        assert.ok(Math.abs(divergence) < 1e-6);
        eddies.Sample(x, y, 0, 3, out);
        squares += out.x * out.x + out.y * out.y;
        samples++;
      }
    }

    const rms: number = Math.sqrt(squares / samples);
    assert.ok(rms > 0.6 && rms < 1.5, `eddy RMS ${rms.toFixed(2)}`);
  });

  it("blows left on average, wanders within its swing, and gusts every several seconds", () => {
    const wind: Wind = new Wind(new Random(8));
    wind.Resize(1440);
    const out: AirSample = { x: 0, y: 0, z: 0, vorticity: 0, gust: 0 };
    let gusts: number = 0;
    let sum: number = 0;
    let samples: number = 0;
    let strongest: number = 0;
    for (let time: number = 0; time < 600; time += 1 / 30) {
      wind.Step(1 / 30);
      gusts += wind.TakeNewGusts().length;
      const mean: number = wind.Mean;
      assert.ok(mean >= Breeze.MeanSpeed * (1 - Breeze.MeanSwing) - 1e-9 && mean <= Breeze.MeanSpeed * (1 + Breeze.MeanSwing) + 1e-9);
      wind.Sample(1000, 400, out);
      sum += out.x;
      samples++;
      strongest = Math.max(strongest, out.gust);
    }

    assert.ok(sum / samples < -0.8 * Breeze.MeanSpeed, "blows toward screen left");
    assert.ok(gusts > 600 / (Breeze.GustInterval * 2.5) && gusts < 600 / (Breeze.GustInterval * 0.4), `${gusts} gusts in ten minutes`);
    assert.ok(strongest > 0.8, "some gusts are strong");
  });
});

describe("the shower", () => {
  it("lands petals on the buttons, lets them collect, and clears them in gusts", () => {
    const random: Random = new Random(2);
    const simulation: PetalSimulation = new PetalSimulation({ Random: random, Air: new Wind(random) });
    simulation.Resize(1440, 590);
    simulation.SetSurfaces(Buttons);
    let previous: Map<Petal, string> = new Map();
    let landings: number = 0;
    let departures: number = 0;
    let most: number = 0;
    let clearedAfterPile: boolean = false;
    let rateLow: number = Infinity;
    let rateHigh: number = 0;
    Run(simulation, 600, () => {
      const now: Map<Petal, string> = new Map();
      for (const petal of simulation.Petals) {
        const before: string | undefined = previous.get(petal);
        if (before === "airborne" && petal.state !== "airborne") {
          landings++;
        } else if (before !== undefined && before !== "airborne" && petal.state === "airborne") {
          departures++;
        }

        now.set(petal, petal.state);
      }

      previous = now;
      const census = simulation.Census();
      const lying: number = census.resting + census.sliding;
      most = Math.max(most, lying);
      clearedAfterPile ||= most >= 4 && lying <= 1;
      assert.ok(simulation.Petals.length <= Shower.MaximumPetals);
      const rate: number = simulation.ReleaseRate();
      rateLow = Math.min(rateLow, rate);
      rateHigh = Math.max(rateHigh, rate);
    });

    assert.ok(landings > 30 && landings < 200, `${landings} landings in ten minutes`);
    assert.ok(departures > 20, `${departures} petals blown off`);
    assert.ok(most >= 4 && most <= 30, `at most ${most} petals on the buttons`);
    assert.ok(clearedAfterPile, "a pile was blown clear");
    assert.ok(rateHigh / rateLow > 1.5, "the release rate wanders");
  });

  it("replays exactly from the same seed", () => {
    const positions = (Seed: number): number[] => {
      const random: Random = new Random(Seed);
      const simulation: PetalSimulation = new PetalSimulation({ Random: random, Air: new Wind(random) });
      simulation.Resize(1440, 590);
      simulation.SetSurfaces(Buttons);
      Run(simulation, 40);
      return simulation.Petals.flatMap((Item) => [ Item.x, Item.y ]);
    };

    assert.deepEqual(positions(11), positions(11));
    assert.notDeepEqual(positions(11), positions(12));
  });

  it("fades petals in after release and out at the end of their life", () => {
    const simulation: PetalSimulation = Quiet(6);
    const petal: Petal = simulation.Spawn(700, -3000, 0);
    assert.equal(simulation.Pose(petal, NewPose()).alpha, 0);
    Run(simulation, 3);
    const middle: PetalPose = simulation.Pose(petal, NewPose());
    assert.ok(Math.abs(middle.alpha - CherryLeavesParticle.Opacity * (middle.behind ? 0.85 : 1)) < 1e-9);
    petal.age = petal.life - 0.01;
    assert.ok(simulation.Pose(petal, NewPose()).alpha < 0.01);
  });
});

describe("sprites", () => {
  it("are 3 by 3 petals with a darker underside, the fuller shapes in the larger columns", () => {
    const count: number = CherryLeavesParticle.Columns * CherryLeavesParticle.Rows;
    for (let sprite: number = 0; sprite < count; sprite++) {
      const face: Uint8ClampedArray = SpriteTexels(sprite, false);
      const back: Uint8ClampedArray = SpriteTexels(sprite, true);
      assert.equal(face.length, 9 * 4);
      let opaque: number = 0;
      for (let at: number = 0; at < face.length; at += 4) {
        if (face[at + 3] === 255) {
          opaque++;
          assert.ok(back[at] < face[at] && back[at + 1] < face[at + 1]);
        }
      }

      assert.ok(opaque >= 5 && opaque <= 7, `sprite ${sprite} has ${opaque} texels`);
    }

    const filled = (Shape: readonly string[]): number => Shape.join("").replaceAll(".", "").length;
    assert.ok(Math.min(filled(PetalShapes[0]), filled(PetalShapes[1])) >= Math.max(filled(PetalShapes[2]), filled(PetalShapes[3])) - 1);
  });
});

describe("depth of field", () => {
  const box: FocusBox = { left: 700, top: 300, right: 1100, bottom: 480 };

  it("keeps petals over the subtitle and buttons sharp", () => {
    for (const [ x, y ] of [ [ 700, 300 ], [ 900, 400 ], [ 1100, 480 ], [ 1000, 300 ] ]) {
      assert.equal(FocusBlur(x, y, box), 0);
    }

    assert.equal(FocusBlur(0, 0, undefined), 0);
  });

  it("blurs petals more the further they are from it, up to a gentle limit", () => {
    let previous: number = 0;
    for (let distance: number = 0; distance <= 2 * DepthOfField.Range; distance += 10) {
      const blur: number = FocusBlur(1100 + distance, 390, box);
      assert.ok(blur >= previous, `blur never falls with distance (${distance} px)`);
      assert.ok(blur <= DepthOfField.MaximumBlur);
      previous = blur;
    }

    assert.ok(FocusBlur(1100 + DepthOfField.Range / 4, 390, box) > 0, "a petal a little way out is already soft");
    assert.equal(FocusBlur(1100 + DepthOfField.Range, 390, box), DepthOfField.MaximumBlur);
    // Corners measure to the nearest point of the box.
    assert.equal(DistanceToBox(1103, 484, box), 5);
    assert.ok(DepthOfField.MaximumBlur >= 1.5 && DepthOfField.MaximumBlur <= 3, "noticeable, not too much");
  });
});
