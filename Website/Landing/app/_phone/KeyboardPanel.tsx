"use client";

/**
 * Keyboard mode: a labeled native text field whose text arrives live in Minecraft, and a compact strip
 * of named key actions that stays reachable above the open on-screen keyboard. Terminal controls (the
 * one-shot Ctrl and Alt modifiers and the A–Z chord picker) appear only when the add-on opts in.
 */

import { Button } from "@bedform/ui/button";
import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";

import { PixelCross } from "../PixelCross";
import { useKeyboardInset } from "./Hooks";
import { PixelKeyboard } from "./PixelKeyboard";
import { KeyName, Limit } from "./Protocol";
import type { PhoneSession, SessionView } from "./Session";

type StripKey = {
  readonly key: string;
  readonly name: string;
} & ({ readonly label: string } | { readonly arrowRotation: number; readonly area: string });

const EscapeKey: StripKey = Object.freeze({ key: KeyName.Escape, label: "Esc", name: "Escape" });

/** Tab, then Enter to its right; Enter wraps below Tab when the bar is too narrow for both. */
const TabRowKeys: readonly StripKey[] = Object.freeze([
  { key: KeyName.Tab, label: "Tab", name: "Tab" },
  { key: KeyName.Enter, label: "Enter", name: "Enter" },
]);

/** In reading order; each names its cell in the ortholinear inverted-T grid. */
const ArrowKeys: readonly StripKey[] = Object.freeze([
  { key: KeyName.ArrowUp, name: "Up arrow", arrowRotation: 90, area: "up" },
  { key: KeyName.ArrowLeft, name: "Left arrow", arrowRotation: 0, area: "left" },
  { key: KeyName.ArrowDown, name: "Down arrow", arrowRotation: 270, area: "down" },
  { key: KeyName.ArrowRight, name: "Right arrow", arrowRotation: 180, area: "right" },
]);

/**
 * Development and Vercel preview builds show every virtual key from the start, terminal controls
 * included, so the whole bar can be checked without an add-on that opts in. Modifiers are still sent
 * only when the add-on asks for them.
 */
const ShowAllKeys: boolean = process.env.BEDFORM_PHONE_TEST_HOOKS === "1";

const Letters: readonly string[] = Object.freeze(Array.from({ length: 26 }, (_, Index) => String.fromCharCode(65 + Index)));

/** The chord letter for typed text that is exactly one Latin letter, in capitals as the protocol names it. */
function ChordLetter(Data: string | null | undefined): string | undefined {
  return typeof Data === "string" && /^[a-z]$/iu.test(Data) ? Data.toUpperCase() : undefined;
}

/** The chord letter that typing inserted, when `Next` is `Previous` with exactly one letter added. */
function InsertedLetter(Previous: string, Next: string): string | undefined {
  if (Next.length !== Previous.length + 1) {
    return undefined;
  }

  let index: number = 0;
  while (index < Previous.length && Previous[index] === Next[index]) {
    index += 1;
  }

  return Next.slice(index + 1) === Previous.slice(index) ? ChordLetter(Next[index]) : undefined;
}

/** Keeps focus (and so the on-screen keyboard) in the text field when a strip button is pressed. */
function KeepFocus(Event: MouseEvent): void {
  Event.preventDefault();
}

/** Touch scrolling can delay native :active. Show the pressed SVG until the tap ends or scroll takes over. */
const TouchPress = {
  onPointerDown(Event: PointerEvent<HTMLButtonElement>): void {
    if (Event.pointerType === "touch") {
      Event.currentTarget.setAttribute("data-touch-pressed", "");
    }
  },
  onLostPointerCapture(Event: PointerEvent<HTMLButtonElement>): void {
    Event.currentTarget.removeAttribute("data-touch-pressed");
  },
};

/** Phases of collapsing the bar into its keyboard button, in milliseconds; expanding plays them backwards. */
const StripMotion = Object.freeze({
  /** The keys, the top border and the tab fade into the bar's face color. */
  Fade: 80,
  /** That silhouette takes the button's size, shape and position. */
  Morph: 120,
  /** The button replaces the silhouette. */
  Swap: 50,
});

type Point = readonly [ number, number ];

/**
 * The bar's silhouette, clockwise from its lower left: its rectangle, with the tab rising from its top
 * edge. The tab is 25 texels wide, and its top corners step in as the captured TabTopFront texture does:
 * two texels on the left and three on the right of its top row.
 */
function StripOutline(Strip: DOMRect, Tab: DOMRect): Point[] {
  const unit: number = Tab.width / 25;
  const { left, right, top } = Tab;
  const bar: number = Strip.top;
  return [
    [ Strip.left, Strip.bottom ], [ Strip.left, bar ],
    [ left, bar ], [ left, top + 2 * unit ], [ left + unit, top + 2 * unit ], [ left + unit, top + unit ],
    [ left + 2 * unit, top + unit ], [ left + 2 * unit, top ],
    [ left + 22 * unit, top ], [ left + 22 * unit, top + unit ], [ left + 23 * unit, top + unit ],
    [ left + 23 * unit, top + 2 * unit ], [ left + 24 * unit, top + 2 * unit ], [ left + 24 * unit, top + 3 * unit ],
    [ right, top + 3 * unit ], [ right, bar ],
    [ Strip.right, bar ], [ Strip.right, Strip.bottom ],
  ];
}

/** The button's rectangle, with as many points as `StripOutline`, each where its counterpart lands. */
function ButtonOutline(Rect: DOMRect): Point[] {
  const { left, right, top, bottom } = Rect;
  return [
    [ left, bottom ], [ left, top ],
    ...Array.from({ length: 6 }, (): Point => [ left, top ]),
    ...Array.from({ length: 8 }, (): Point => [ right, top ]),
    [ right, top ], [ right, bottom ],
  ];
}

function Polygon(Points: readonly Point[]): string {
  return `polygon(${Points.map(([ x, y ]) => `${x}px ${y}px`).join(", ")})`;
}

export function KeyboardPanel({ session, view, enabled }: {
  readonly session: PhoneSession;
  readonly view: SessionView;
  readonly enabled: boolean;
}) {
  const keyboardOpen: boolean = useKeyboardInset();
  const fieldId: string = useId();
  const hintId: string = useId();
  // const warningId: string = useId();
  // const [ showWarning, setShowWarning ] = useState<boolean>(true);
  const [ text, setText ] = useState<string>(() => session.Draft);
  const composing = useRef<boolean>(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const stripId: string = useId();
  const tabRef = useRef<HTMLButtonElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const morphRef = useRef<HTMLDivElement>(null);
  const morphing = useRef<boolean>(false);
  const [ collapsed, setCollapsed ] = useState<boolean>(false);
  const [ ctrl, setCtrl ] = useState<boolean>(false);
  const [ alt, setAlt ] = useState<boolean>(false);
  const terminal: boolean = view.terminalControls;
  const showTerminal: boolean = terminal || ShowAllKeys;
  const approved: boolean = view.phase.name === "active";
  const hint = enabled ? undefined : "Input is paused.";
  // The text field takes input only while it is shown, enabled and short of its maximum length. The
  // page's own keys are ignored otherwise.
  const accepting: boolean = approved && enabled && text.length < Limit.TextMaxLength;
  const armed: boolean = ctrl || alt;

  useEffect(() => {
    const strip = stripRef.current;
    const page = strip?.closest<HTMLElement>(".phone-page");
    if (!strip || !page) {
      return;
    }

    const update = (): void => {
      page.style.setProperty("--phone-strip-height", `${strip.getBoundingClientRect().height}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(strip, { box: "border-box" });
    return () => {
      observer.disconnect();
      page.style.removeProperty("--phone-strip-height");
    };
  }, []);

  // Focus the field whenever it becomes ready for text. Android browsers open the on-screen keyboard
  // for this; iOS opens it only for focus inside a tap, so there the player taps the field.
  useEffect(() => {
    const field = fieldRef.current;
    if (approved && enabled && field !== null && document.activeElement !== field) {
      field.focus();
    }
  }, [ approved, enabled ]);

  useEffect(() => {
    if (view.phase.name === "ended") {
      setText("");
    }
  }, [ view.phase.name ]);

  const send = (Key: string): void => {
    session.Key({ key: Key, ctrl: terminal && ctrl, alt: terminal && alt });
    setCtrl(false);
    setAlt(false);
  };

  /** Ctrl or Alt with a letter. Without terminal controls (a development preview) nothing is sent. */
  const sendChord = (Letter: string): void => {
    if (terminal) {
      send(Letter);
    } else {
      setCtrl(false);
      setAlt(false);
    }
  };

  /** A press of one of the page's keys, ignored while the text field does not take input. */
  const press = (Action: () => void) => (): void => {
    if (accepting) {
      Action();
    }
  };

  // A modifier cannot wait for a key that would be ignored.
  useEffect(() => {
    if (!accepting) {
      setCtrl(false);
      setAlt(false);
    }
  }, [ accepting ]);

  // While Ctrl or Alt waits, a letter typed on the device's keyboard completes the chord instead of
  // entering the field. Plain typing can be cancelled here; composed typing, which Android keyboards
  // use, cannot, so `changed` catches that after the fact.
  useEffect(() => {
    const field = fieldRef.current;
    if (field === null || !armed || !accepting) {
      return;
    }

    const beforeInput = (Event: InputEvent): void => {
      const letter: string | undefined = ChordLetter(Event.data);
      if (letter !== undefined && Event.cancelable && Event.inputType === "insertText") {
        Event.preventDefault();
        sendChord(letter);
      }
    };
    field.addEventListener("beforeinput", beforeInput);
    return () => field.removeEventListener("beforeinput", beforeInput);
  });

  const renderKey = (Key: StripKey) => (
    <button
      key={Key.key}
      type="button"
      className="phone-key"
      aria-label={Key.name}
      style={"area" in Key ? { gridArea: Key.area } : undefined}
      aria-disabled={!accepting || undefined}
      onMouseDown={KeepFocus}
      {...TouchPress}
      onClick={press(() => send(Key.key))}
    >
      <span className="phone-key-legend">
        {"label" in Key ? Key.label : (
          <svg className="phone-arrow-glyph" viewBox="0 0 5 5" aria-hidden="true" shapeRendering="crispEdges">
            <path fill="currentColor" d="M2 0h1v1H2v1h3v1H2v1h1v1H2V4H1V3H0V2h1V1h1z"
              transform={`rotate(${Key.arrowRotation} 2.5 2.5)`} />
          </svg>
        )}
      </span>
    </button>
  );

  /**
   * Collapses the bar attached to the bottom of the screen into its keyboard button, or expands it back:
   * the keys, the top border and the tab fade into the bar's face color, that silhouette morphs into the
   * button, and the button takes its place. Expanding runs the same phases backwards.
   */
  const toggleStrip = async (Collapse: boolean): Promise<void> => {
    const strip = stripRef.current;
    const tab = tabRef.current;
    const button = expandRef.current;
    const morph = morphRef.current;
    if (morphing.current || strip === null || tab === null || button === null || morph === null) {
      return;
    }

    morphing.current = true;
    const focused: boolean = document.activeElement === (Collapse ? tab : button);
    const run = (Target: HTMLElement, Frames: Keyframe[], Duration: number, Easing: string = "linear"): Promise<Animation> =>
      Target.animate(Frames, { duration: Duration, easing: Easing, fill: "forwards" }).finished;

    try {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        // Lay out both ends, the hidden one invisibly, to measure them.
        strip.style.display = "block";
        button.style.display = "inline-flex";
        if (Collapse) {
          button.style.opacity = "0";
        } else {
          strip.style.visibility = "hidden";
        }

        const bar: string = Polygon(StripOutline(strip.getBoundingClientRect(), tab.getBoundingClientRect()));
        const key: string = Polygon(ButtonOutline(button.getBoundingClientRect()));
        morph.style.display = "block";
        if (Collapse) {
          await run(morph, [ { clipPath: bar, opacity: 0 }, { clipPath: bar, opacity: 1 } ], StripMotion.Fade);
          strip.style.visibility = "hidden";
          await run(morph, [ { clipPath: bar }, { clipPath: key } ], StripMotion.Morph, "ease-in-out");
          button.style.removeProperty("opacity");
          await run(button, [ { opacity: 0 }, { opacity: 1 } ], StripMotion.Swap);
        } else {
          morph.style.clipPath = key;
          await run(button, [ { opacity: 1 }, { opacity: 0 } ], StripMotion.Swap);
          await run(morph, [ { clipPath: key }, { clipPath: bar } ], StripMotion.Morph, "ease-in-out");
          strip.style.removeProperty("visibility");
          await run(morph, [ { clipPath: bar, opacity: 1 }, { clipPath: bar, opacity: 0 } ], StripMotion.Fade);
        }
      }
    } catch {
      // An interrupted animation still ends in the state it was heading for.
    } finally {
      flushSync(() => {
        setCollapsed(Collapse);
        if (Collapse) {
          setCtrl(false);
          setAlt(false);
        }
      });
      for (const element of [ morph, button ]) {
        for (const animation of element.getAnimations()) {
          animation.cancel();
        }
      }

      for (const [ element, properties ] of [
        [ strip, [ "display", "visibility" ] ],
        [ button, [ "display", "opacity" ] ],
        [ morph, [ "display", "clip-path" ] ],
      ] as const) {
        for (const property of properties) {
          element.style.removeProperty(property);
        }
      }

      morphing.current = false;
      if (focused) {
        (Collapse ? button : tab).focus();
      }
    }
  };

  const changed = (Event: ChangeEvent<HTMLInputElement>): void => {
    // A letter that composition already put in the field completes a waiting chord instead. Leaving the
    // state unchanged makes React restore the field's previous value.
    const letter: string | undefined = armed && accepting ? InsertedLetter(text, Event.target.value) : undefined;
    if (letter !== undefined) {
      sendChord(letter);
      return;
    }

    setText(Event.target.value);
    session.SetDraft(Event.target.value, composing.current);
  };

  const keyDown = (Event: KeyboardEvent<HTMLInputElement>): void => {
    if (Event.key !== "Enter" || Event.nativeEvent.isComposing || composing.current || Event.keyCode === 229) {
      return;
    }

    Event.preventDefault();
    if (enabled) {
      send(KeyName.Enter);
    }
  };

  return (
    <section className="phone-keyboard" aria-label="Keyboard" data-strip={collapsed ? "collapsed" : undefined}>
      {/* {showWarning ? (
        <div className="phone-warning" role="note">
          <strong id={warningId}>Do not enter passwords or other sensitive information.</strong>
          <button
            type="button"
            className="phone-warning-close"
            aria-label="Dismiss sensitive information warning"
            onClick={() => setShowWarning(false)}
          >
            <svg width="16" height="16" viewBox="0 0 8 8" aria-hidden="true" shapeRendering="crispEdges">
              <path fill="currentColor" d="M1 1h1v1h1v1h2V2h1V1h1v1H6v1H5v2h1v1h1v1H6V6H5V5H3v1H2v1H1V6h1V5h1V3H2V2H1z" />
            </svg>
          </button>
        </div>
      ) : null} */}
      {approved ? (
        <div className="ore-textfield phone-field">
          <span className="ore-textfield-control">
            <input
              ref={fieldRef}
              className="ore-textfield-input"
              id={fieldId}
              type="text"
              value={text}
              maxLength={Limit.TextMaxLength}
              autoComplete="off"
              autoCapitalize="off"
              enterKeyHint="send"
              inputMode="text"
              readOnly={!enabled}
              aria-disabled={!enabled || undefined}
              aria-label="Text sent to Minecraft"
              aria-describedby={hint === undefined ? undefined : hintId}
              onChange={changed}
              onKeyDown={keyDown}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={(Event) => {
                composing.current = false;
                const value: string = Event.currentTarget.value;
                setText(value);
                session.SetDraft(value, false);
              }}
            />
          </span>
          {hint === undefined ? null : <span className="ore-textfield-description" id={hintId}>{hint}</span>}
        </div>
      ) : null}

      {view.notice !== undefined ? (
        <p className="phone-notice" role="status">
          {view.notice}{" "}
          <button type="button" className="phone-link-button" onClick={() => session.DismissNotice()}>Dismiss</button>
        </p>
      ) : null}

      <div className="phone-strip" id={stripId} ref={stripRef}>
        <button
          type="button"
          className="phone-strip-tab"
          ref={tabRef}
          aria-label="Hide keys"
          aria-controls={stripId}
          aria-expanded={true}
          onMouseDown={KeepFocus}
          {...TouchPress}
          onClick={() => void toggleStrip(true)}
        >
          <PixelCross className="phone-strip-tab-icon" />
        </button>
        <div className="phone-strip-keys" role="toolbar" aria-label="Key actions" aria-controls={fieldId}>
          <div className="phone-strip-actions">
            <div className="phone-strip-row">
              {renderKey(EscapeKey)}
            </div>
            <div className="phone-strip-row">
              {TabRowKeys.map(renderKey)}
            </div>
            {showTerminal ? (
              <div className="phone-strip-row">
                <button
                  type="button"
                  className="phone-key"
                  aria-pressed={ctrl}
                  aria-label="Control, applies to the next key"
                  aria-disabled={!accepting || undefined}
                  onMouseDown={KeepFocus}
                  {...TouchPress}
                  onClick={press(() => setCtrl(!ctrl))}
                >
                  <span className="phone-key-legend">Ctrl</span>
                </button>
                <button
                  type="button"
                  className="phone-key"
                  aria-pressed={alt}
                  aria-label="Alt, applies to the next key"
                  aria-disabled={!accepting || undefined}
                  onMouseDown={KeepFocus}
                  {...TouchPress}
                  onClick={press(() => setAlt(!alt))}
                >
                  <span className="phone-key-legend">Alt</span>
                </button>
              </div>
            ) : null}
          </div>
          <div className="phone-strip-arrows">
            {ArrowKeys.map(renderKey)}
          </div>
        </div>
      </div>

      <Button
        ref={expandRef}
        type="button"
        color="secondary"
        className="phone-strip-expand"
        aria-label="Show keys"
        aria-controls={stripId}
        aria-expanded={false}
        onMouseDown={KeepFocus}
        onClick={() => void toggleStrip(false)}
      >
        <PixelKeyboard className="phone-strip-expand-icon" />
      </Button>
      {/* The silhouette that the bar and the button morph between. */}
      <div className="phone-strip-morph" ref={morphRef} aria-hidden="true" />

      {/* The device's keyboard types chord letters while it is shown, so the grid appears only without it. */}
      {showTerminal && armed && accepting && !keyboardOpen ? (
        <div className="phone-chords" role="group" aria-label={`${ctrl ? "Control" : "Alt"} plus a letter`}>
          {Letters.map((Letter) => (
            <button
              key={Letter}
              type="button"
              className="phone-key"
              aria-label={`${[ ctrl ? "Control" : undefined, alt ? "Alt" : undefined ].filter(Boolean).join(" ")} ${Letter}`}
              onMouseDown={KeepFocus}
              {...TouchPress}
              onClick={press(() => sendChord(Letter))}
            >
              <span className="phone-key-legend">{Letter}</span>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
