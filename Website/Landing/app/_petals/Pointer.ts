/**
 * Turns the visitor's pointer into stirred air over the hero (see Stir.ts).
 *
 * - A mouse or pen moving anywhere near the hero drags the air along, more the faster it moves.
 * - A finger dragging on a touch screen does the same.
 * - A tap on a touch screen pushes a small burst of air out in every direction. A mouse click does
 *   nothing. A press by a pen or an unknown pointer, which may be either, counts as a tap.
 *
 * Movement is measured in screen space, so scrolling the page under a still pointer stirs nothing.
 */

import { Hand, type Stir } from "./Stir";

/** One pointer being followed. */
interface Track {
  lastX: number;
  lastY: number;
  lastTime: number;
  readonly startX: number;
  readonly startY: number;
  readonly startTime: number;
  moved: boolean;
  /** Movement gathered since the last stroke was laid down, px and s. */
  dx: number;
  dy: number;
  dt: number;
}

/** How pointer movement becomes strokes and presses become taps. */
const Gesture = Object.freeze({
  /** A pointer silent for longer than this, s, starts a new stroke. */
  Gap: 0.12,
  /** Lay down a stroke once this much time has gathered, s. */
  Gather: 0.05,
  /** A press that moves less than this, px, and lifts within TapTime seconds is a tap. */
  TapSlop: 10,
  TapTime: 0.5,
});

/** Follows the pointer over Hero and stirs Air while Enabled says the petals are moving; returns a disposer. */
export function FollowPointer(Hero: HTMLElement, Air: Stir, Enabled: () => boolean): () => void {
  const tracks: Map<string, Track> = new Map();

  /** Hero px of a client point, or undefined when the point is too far from the hero to matter. */
  function Local(ClientX: number, ClientY: number): [ number, number ] | undefined {
    const box: DOMRect = Hero.getBoundingClientRect();
    const margin: number = 2 * Hand.Reach;
    if (ClientX < box.left - margin || ClientX > box.right + margin || ClientY < box.top - margin || ClientY > box.bottom + margin) {
      return undefined;
    }

    return [ ClientX - box.left, ClientY - box.top ];
  }

  function Begin(Key: string, ClientX: number, ClientY: number, Time: number): void {
    tracks.set(Key, {
      lastX: ClientX,
      lastY: ClientY,
      lastTime: Time,
      startX: ClientX,
      startY: ClientY,
      startTime: Time,
      moved: false,
      dx: 0,
      dy: 0,
      dt: 0,
    });
  }

  function Move(Key: string, ClientX: number, ClientY: number, Time: number): void {
    const track: Track | undefined = tracks.get(Key);
    if (track === undefined || Time - track.lastTime > Gesture.Gap) {
      Begin(Key, ClientX, ClientY, Time);
      return;
    }

    track.dx += ClientX - track.lastX;
    track.dy += ClientY - track.lastY;
    track.dt += Math.max(0, Time - track.lastTime);
    track.lastX = ClientX;
    track.lastY = ClientY;
    track.lastTime = Time;
    track.moved ||= Math.hypot(ClientX - track.startX, ClientY - track.startY) > Gesture.TapSlop;
    if (track.dt < Gesture.Gather && Math.hypot(track.dx, track.dy) < Hand.Spacing * Hand.Reach) {
      return;
    }

    const here: [ number, number ] | undefined = Enabled() ? Local(ClientX, ClientY) : undefined;
    if (here !== undefined && track.dt > 0) {
      const [ x, y ] = here;
      Air.Stroke(x - track.dx, y - track.dy, x, y, track.dx / track.dt, track.dy / track.dt);
    }

    track.dx = 0;
    track.dy = 0;
    track.dt = 0;
  }

  /** Ends a press; a short one that stayed put is a tap. */
  function End(Key: string, ClientX: number, ClientY: number, Time: number, Taps: boolean): void {
    const track: Track | undefined = tracks.get(Key);
    tracks.delete(Key);
    if (!Taps || track === undefined || !Enabled()) {
      return;
    }

    const still: boolean = !track.moved && Math.hypot(ClientX - track.startX, ClientY - track.startY) <= Gesture.TapSlop;
    const here: [ number, number ] | undefined = Local(ClientX, ClientY);
    if (still && Time - track.startTime <= Gesture.TapTime && here !== undefined) {
      Air.Tap(here[0], here[1]);
    }
  }

  // A pen or an unknown pointer may be touching the screen, so its presses count as taps. Touch is
  // followed through touch events below, which keep coming while the page scrolls.
  const mayTap = (Event: PointerEvent): boolean => Event.pointerType !== "mouse" && Event.pointerType !== "touch";

  function OnPointerMove(Event: PointerEvent): void {
    if (Event.pointerType !== "touch") {
      Move(`pointer:${Event.pointerId}`, Event.clientX, Event.clientY, Event.timeStamp / 1000);
    }
  }

  function OnPointerDown(Event: PointerEvent): void {
    if (mayTap(Event)) {
      Begin(`pointer:${Event.pointerId}`, Event.clientX, Event.clientY, Event.timeStamp / 1000);
    }
  }

  function OnPointerUp(Event: PointerEvent): void {
    if (mayTap(Event)) {
      End(`pointer:${Event.pointerId}`, Event.clientX, Event.clientY, Event.timeStamp / 1000, true);
    }
  }

  function OnTouchStart(Event: TouchEvent): void {
    for (const touch of Event.changedTouches) {
      Begin(`touch:${touch.identifier}`, touch.clientX, touch.clientY, Event.timeStamp / 1000);
    }
  }

  function OnTouchMove(Event: TouchEvent): void {
    for (const touch of Event.changedTouches) {
      Move(`touch:${touch.identifier}`, touch.clientX, touch.clientY, Event.timeStamp / 1000);
    }
  }

  function OnTouchEnd(Event: TouchEvent): void {
    for (const touch of Event.changedTouches) {
      End(`touch:${touch.identifier}`, touch.clientX, touch.clientY, Event.timeStamp / 1000, Event.type === "touchend");
    }
  }

  const passive: AddEventListenerOptions = { passive: true };
  window.addEventListener("pointermove", OnPointerMove, passive);
  window.addEventListener("pointerdown", OnPointerDown, passive);
  window.addEventListener("pointerup", OnPointerUp, passive);
  Hero.addEventListener("touchstart", OnTouchStart, passive);
  Hero.addEventListener("touchmove", OnTouchMove, passive);
  Hero.addEventListener("touchend", OnTouchEnd, passive);
  Hero.addEventListener("touchcancel", OnTouchEnd, passive);
  return () => {
    window.removeEventListener("pointermove", OnPointerMove);
    window.removeEventListener("pointerdown", OnPointerDown);
    window.removeEventListener("pointerup", OnPointerUp);
    Hero.removeEventListener("touchstart", OnTouchStart);
    Hero.removeEventListener("touchmove", OnTouchMove);
    Hero.removeEventListener("touchend", OnTouchEnd);
    Hero.removeEventListener("touchcancel", OnTouchEnd);
  };
}
