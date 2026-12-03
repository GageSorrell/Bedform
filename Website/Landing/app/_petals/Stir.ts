/**
 * Air stirred by the visitor: a moving cursor, or a dragging finger, drags the air near it along,
 * and a tap pushes a small burst of air out in every direction. Petals feel this air as they feel
 * the wind, so they move without being touched.
 *
 * The stirred air is a set of short-lived puffs. A stroke leaves puffs at even spacing along its
 * path, each carrying the stroke's velocity and weighted so that a steady stroke moves the air near
 * its path at a fixed share of its own speed, however often the pointer reports. Each puff spreads
 * as a Gaussian, drifts along on its own air, and calms exponentially.
 */

import { Block } from "./Wind";

/** How the pointer stirs the air. Speeds are in px/s. */
export const Hand = Object.freeze({
  /** Spread (Gaussian sigma) of the air a moving pointer drags along, px. */
  Reach: 0.85 * Block,
  /** Share of the pointer's speed taken up by the air along its path. */
  Carry: 0.5,
  /** Fastest air a stroke stirs at a point, px/s. */
  MaximumSpeed: 6.5 * Block,
  /** Seconds for stirred air to calm to 1/e. */
  Calm: 0.4,
  /** Share of its own speed at which a puff drifts. */
  Drift: 0.5,
  /** Puffs along a stroke, one per this share of the reach. */
  Spacing: 0.5,
  /** At most this many puffs at once, and per pointer report. */
  MaximumPuffs: 128,
  MaximumPerStroke: 16,
  /** Peak outward air of a tap, px/s; the radius of that peak, px; and its calming time, s. */
  TapSpeed: 2.4 * Block,
  TapReach: 0.75 * Block,
  TapCalm: 0.3,
});

/** A puff of stirred air. */
interface Puff {
  x: number;
  y: number;
  /** Velocity the puff adds at its center, px/s, or for a tap the outward speed at its peak radius. */
  readonly vx: number;
  readonly vy: number;
  /** Velocity it drifts at while it lasts, px/s. */
  readonly driftX: number;
  readonly driftY: number;
  readonly reach: number;
  readonly calm: number;
  /** A tap's burst is radial; a stroke's puff blows one way. */
  readonly radial: boolean;
  age: number;
}

/** Stirred air at a point. */
export interface StirSample {
  x: number;
  y: number;
  /** Speed of the stirred air, px/s. */
  speed: number;
}

/** Below this weight a puff no longer counts. */
const Faint: number = 0.02;

/** Air stirred by the pointer. */
export class Stir {
  private readonly puffs: Puff[] = [];

  /** Whether any stirred air is left. */
  public get Active(): boolean {
    return this.puffs.length > 0;
  }

  /**
   * A stroke of the pointer from (FromX, FromY) to (ToX, ToY), in hero px, at velocity (VX, VY),
   * px/s. Puffs are laid along the stroke at even spacing.
   */
  public Stroke(FromX: number, FromY: number, ToX: number, ToY: number, VX: number, VY: number): void {
    const speed: number = Math.hypot(VX, VY);
    if (speed < 1) {
      return;
    }

    // Puffs at spacing s along a line sum to about sqrt(2 pi) sigma / s of one; this undoes that.
    const spacing: number = Hand.Spacing * Hand.Reach;
    const weight: number = (Hand.Carry * spacing) / (Math.sqrt(2 * Math.PI) * Hand.Reach);
    const scale: number = Math.min(1, Hand.MaximumSpeed / (Hand.Carry * speed));
    const length: number = Math.hypot(ToX - FromX, ToY - FromY);
    const count: number = Math.min(Hand.MaximumPerStroke, Math.max(1, Math.round(length / spacing)));
    // A stroke shorter than the spacing still leaves one puff, weighted by the share of it covered.
    const share: number = Math.min(1, length / spacing);
    for (let index: number = 1; index <= count; index++) {
      const along: number = index / count;
      const portion: number = count === 1 ? share : length / (count * spacing);
      this.Add({
        x: FromX + (ToX - FromX) * along,
        y: FromY + (ToY - FromY) * along,
        vx: VX * weight * scale * portion,
        vy: VY * weight * scale * portion,
        driftX: VX * Hand.Carry * Hand.Drift * scale,
        driftY: VY * Hand.Carry * Hand.Drift * scale,
        reach: Hand.Reach,
        calm: Hand.Calm,
        radial: false,
        age: 0,
      });
    }
  }

  /** A tap at (X, Y), hero px: a small burst of air outward in every direction. */
  public Tap(X: number, Y: number): void {
    this.Add({ x: X, y: Y, vx: Hand.TapSpeed, vy: 0, driftX: 0, driftY: 0, reach: Hand.TapReach, calm: Hand.TapCalm, radial: true, age: 0 });
  }

  /** Ages and moves the puffs by Delta seconds. */
  public Step(Delta: number): void {
    for (let index: number = this.puffs.length - 1; index >= 0; index--) {
      const puff: Puff = this.puffs[index];
      const decay: number = Math.exp(-puff.age / puff.calm);
      if (decay < Faint) {
        this.puffs.splice(index, 1);
        continue;
      }

      puff.x += puff.driftX * decay * Delta;
      puff.y += puff.driftY * decay * Delta;
      puff.age += Delta;
    }
  }

  /** Writes the stirred air at (X, Y), hero px, to Out and returns it. */
  public Sample(X: number, Y: number, Out: StirSample): StirSample {
    let x: number = 0;
    let y: number = 0;
    for (const puff of this.puffs) {
      const dx: number = X - puff.x;
      const dy: number = Y - puff.y;
      const spread: number = 2 * puff.reach * puff.reach;
      const distance2: number = dx * dx + dy * dy;
      if (distance2 > 4.5 * spread) {
        continue;
      }

      const decay: number = Math.exp(-puff.age / puff.calm);
      if (puff.radial) {
        // Outward, zero at the center, peaking at the tap's reach.
        const distance: number = Math.sqrt(distance2);
        if (distance < 1e-6) {
          continue;
        }

        const strength: number = (puff.vx * decay * Math.exp(0.5 - distance2 / spread)) / puff.reach;
        x += dx * strength;
        y += dy * strength;
      } else {
        const weight: number = decay * Math.exp(-distance2 / spread);
        x += puff.vx * weight;
        y += puff.vy * weight;
      }
    }

    const speed: number = Math.hypot(x, y);
    const limit: number = speed > Hand.MaximumSpeed ? Hand.MaximumSpeed / speed : 1;
    Out.x = x * limit;
    Out.y = y * limit;
    Out.speed = speed * limit;
    return Out;
  }

  private Add(Item: Puff): void {
    if (this.puffs.length >= Hand.MaximumPuffs) {
      this.puffs.shift();
    }

    this.puffs.push(Item);
  }
}
