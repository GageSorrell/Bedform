"use client";

/**
 * The hero's cherry blossom petals: two canvases over the hero that draw the petal simulation, one
 * under the copy for petals behind the buttons' plane and one over it for the rest. The hero buttons
 * marked `data-petal-surface` are what petals land on.
 */

import { useEffect, useRef } from "react";

import { Random } from "./_petals/Random";
import { PetalSimulation, type PetalPose, type SurfaceRect } from "./_petals/Simulation";
import { BuildSprites } from "./_petals/Sprites";
import { Wind } from "./_petals/Wind";

/** Properties of the petal layers. */
export interface HeroPetalsProps {
  /** Petals move only while this is true, so pausing the background pauses them too. */
  readonly Running: boolean;
  /** Fades the layers in once the background has started. */
  readonly Shown: boolean;
}

/** Controls the running simulation from React. */
interface PetalEngine {
  SetRunning(Value: boolean): void;
}

/** Elements petals land on. */
const SurfaceSelector: string = "[data-petal-surface]";

/** A pressed Ore button lowers its face by its top padding; petals on it drop with it. */
function FaceDrop(Button: HTMLElement): number {
  if (!Button.matches(":active, [data-pressed]")) {
    return 0;
  }

  return Number.parseFloat(getComputedStyle(Button).paddingTop) || 0;
}

/** Starts the simulation and its drawing on the two canvases; returns the engine and its disposer. */
function StartEngine(Hero: HTMLElement, Back: HTMLCanvasElement, Front: HTMLCanvasElement): [ PetalEngine, () => void ] | undefined {
  const backContext: CanvasRenderingContext2D | null = Back.getContext("2d");
  const frontContext: CanvasRenderingContext2D | null = Front.getContext("2d");
  if (backContext === null || frontContext === null) {
    return undefined;
  }

  const random: Random = new Random(Math.floor(Math.random() * 2 ** 32));
  const simulation: PetalSimulation = new PetalSimulation({ Random: random, Air: new Wind(random) });
  const sprites: ReturnType<typeof BuildSprites> = BuildSprites();
  const pose: PetalPose = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, alpha: 0, behind: false, underside: false };
  let width: number = 0;
  let height: number = 0;
  let scale: number = 1;
  let frame: number = 0;
  let last: number = 0;
  let running: boolean = false;
  let visible: boolean = true;

  function Measure(): void {
    const box: DOMRect = Hero.getBoundingClientRect();
    const nextScale: number = Math.min(2, window.devicePixelRatio || 1);
    if (box.width !== width || box.height !== height || nextScale !== scale) {
      width = box.width;
      height = box.height;
      scale = nextScale;
      for (const canvas of [ Back, Front ]) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }

      simulation.Resize(width, height);
    }

    const surfaces: SurfaceRect[] = [];
    for (const button of Hero.querySelectorAll<HTMLElement>(SurfaceSelector)) {
      const rect: DOMRect = button.getBoundingClientRect();
      if (rect.width === 0) {
        continue;
      }

      surfaces.push({
        left: rect.left - box.left,
        top: rect.top - box.top + FaceDrop(button),
        right: rect.right - box.left,
        bottom: rect.bottom - box.top,
      });
    }

    simulation.SetSurfaces(surfaces);
  }

  function Draw(): void {
    for (const context of [ backContext!, frontContext! ]) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, context.canvas.width, context.canvas.height);
      context.imageSmoothingEnabled = false;
    }

    for (const petal of simulation.Petals) {
      simulation.Pose(petal, pose);
      if (pose.alpha < 0.004) {
        continue;
      }

      const context: CanvasRenderingContext2D = pose.behind ? backContext! : frontContext!;
      context.globalAlpha = pose.alpha;
      context.setTransform(pose.a * scale, pose.b * scale, pose.c * scale, pose.d * scale, pose.e * scale, pose.f * scale);
      context.drawImage((pose.underside ? sprites.back : sprites.face)[petal.sprite], -1.5, -1.5);
    }
  }

  function Tick(Now: number): void {
    frame = 0;
    if (!running || !visible) {
      return;
    }

    // A long gap (a hidden tab) is not replayed: the scene resumes where it stopped.
    const delta: number = last === 0 ? 0 : Math.min(0.1, (Now - last) / 1000);
    last = Now;
    Measure();
    simulation.Step(delta);
    Draw();
    frame = requestAnimationFrame(Tick);
  }

  function Schedule(): void {
    if (running && visible) {
      if (frame === 0) {
        last = 0;
        frame = requestAnimationFrame(Tick);
      }
    } else if (frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  // Keep a paused scene sharp and in place when the hero changes size.
  const resize: ResizeObserver = new ResizeObserver(() => {
    Measure();
    Draw();
  });
  resize.observe(Hero);
  const viewport: IntersectionObserver = new IntersectionObserver((Entries) => {
    visible = Entries.some((Entry) => Entry.isIntersecting);
    Schedule();
  });
  viewport.observe(Hero);

  Measure();
  simulation.Prewarm();
  Draw();

  const engine: PetalEngine = {
    SetRunning(Value: boolean): void {
      running = Value;
      Schedule();
    },
  };
  const dispose = (): void => {
    running = false;
    Schedule();
    resize.disconnect();
    viewport.disconnect();
  };
  return [ engine, dispose ];
}

/** Cherry blossom petals that fall onto the hero buttons, collect, and blow off. */
export function HeroPetals({ Running, Shown }: HeroPetalsProps) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const engine = useRef<PetalEngine | null>(null);

  // Starts the engine once; the effect below it, which runs after it, sets whether it runs.
  useEffect(() => {
    const backCanvas: HTMLCanvasElement | null = back.current;
    const frontCanvas: HTMLCanvasElement | null = front.current;
    const hero: HTMLElement | null | undefined = backCanvas?.parentElement;
    if (!backCanvas || !frontCanvas || !hero) {
      return;
    }

    const started: [ PetalEngine, () => void ] | undefined = StartEngine(hero, backCanvas, frontCanvas);
    if (started === undefined) {
      return;
    }

    const [ created, dispose ] = started;
    engine.current = created;
    return () => {
      engine.current = null;
      dispose();
    };
  }, []);

  useEffect(() => {
    engine.current?.SetRunning(Running);
  }, [ Running ]);

  return (
    <>
      <canvas aria-hidden="true" className="landing-hero-petals" data-layer="back" data-shown={Shown} ref={back} />
      <canvas aria-hidden="true" className="landing-hero-petals" data-layer="front" data-shown={Shown} ref={front} />
    </>
  );
}
