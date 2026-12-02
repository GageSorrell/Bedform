/**
 * The hero petal simulation: Bedrock's wind ramp, falling and flutter in still air, drift in wind,
 * landing, holding and blowing off a button, the canopy breeze, and the shower over ten minutes.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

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
    assert.ok(Math.abs(petal.y + 1.5 * petal.texel * Settling.Flatten - Buttons[0].top) < 0.5);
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
    const pressed: SurfaceRect[] = [ { ...Buttons[0], top: Buttons[0].top + 4 }, Buttons[1] ];
    const before: number = petal.y;
    simulation.SetSurfaces(pressed);
    Run(simulation, 0.1);
    assert.ok(Math.abs(petal.y - before - 4) < 0.5);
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
