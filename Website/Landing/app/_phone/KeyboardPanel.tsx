"use client";

/**
 * Keyboard mode: a labeled native text field whose text arrives live in Minecraft, and a compact strip
 * of named key actions that stays reachable above the open on-screen keyboard. Terminal controls (the
 * one-shot Ctrl and Alt modifiers and the A–Z chord picker) appear only when the add-on opts in.
 */

import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

import { useKeyboardInset } from "./Hooks";
import { KeyName, Limit } from "./Protocol";
import type { PhoneSession, SessionView } from "./Session";

type StripKey = {
  readonly key: string;
  readonly name: string;
} & ({ readonly label: string } | { readonly arrowRotation: number });

const StripKeys: readonly StripKey[] = Object.freeze([
  { key: KeyName.Enter, label: "Enter", name: "Enter" },
  { key: KeyName.Escape, label: "Esc", name: "Escape" },
  { key: KeyName.Tab, label: "Tab", name: "Tab" },
  { key: KeyName.ArrowLeft, name: "Left arrow", arrowRotation: 0 },
  { key: KeyName.ArrowUp, name: "Up arrow", arrowRotation: 90 },
  { key: KeyName.ArrowDown, name: "Down arrow", arrowRotation: 270 },
  { key: KeyName.ArrowRight, name: "Right arrow", arrowRotation: 180 },
]);

const Letters: readonly string[] = Object.freeze(Array.from({ length: 26 }, (_, Index) => String.fromCharCode(65 + Index)));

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

export function KeyboardPanel({ session, view, enabled }: {
  readonly session: PhoneSession;
  readonly view: SessionView;
  readonly enabled: boolean;
}) {
  useKeyboardInset();
  const fieldId: string = useId();
  const hintId: string = useId();
  // const warningId: string = useId();
  // const [ showWarning, setShowWarning ] = useState<boolean>(true);
  const [ text, setText ] = useState<string>(() => session.Draft);
  const composing = useRef<boolean>(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const [ ctrl, setCtrl ] = useState<boolean>(false);
  const [ alt, setAlt ] = useState<boolean>(false);
  const terminal: boolean = view.terminalControls;
  const approved: boolean = view.phase.name === "active";
  const hint = !approved ? "You can type once the phone is approved in Minecraft." : enabled ? undefined : "Input is paused.";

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

  const changed = (Event: ChangeEvent<HTMLInputElement>): void => {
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
    <section className="phone-keyboard" aria-label="Keyboard">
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
      <div className="ore-textfield phone-field">
        <span className="ore-textfield-control">
          <input
            className="ore-textfield-input"
            id={fieldId}
            type="text"
            value={text}
            maxLength={Limit.TextMaxLength}
            autoComplete="off"
            autoCapitalize="off"
            enterKeyHint="send"
            inputMode="text"
            disabled={!approved}
            readOnly={approved && !enabled}
            aria-disabled={approved && !enabled || undefined}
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

      {view.notice !== undefined ? (
        <p className="phone-notice" role="status">
          {view.notice}{" "}
          <button type="button" className="phone-link-button" onClick={() => session.DismissNotice()}>Dismiss</button>
        </p>
      ) : null}

      <div className="phone-strip" ref={stripRef}>
        <div className="phone-strip-keys" role="toolbar" aria-label="Key actions" aria-controls={fieldId}>
          {terminal ? (
            <>
              <button
                type="button"
                className="phone-key"
                aria-pressed={ctrl}
                aria-label="Control, applies to the next key"
                disabled={!enabled}
                onMouseDown={KeepFocus}
                {...TouchPress}
                onClick={() => setCtrl(!ctrl)}
              >
                <span className="phone-key-legend">Ctrl</span>
              </button>
              <button
                type="button"
                className="phone-key"
                aria-pressed={alt}
                aria-label="Alt, applies to the next key"
                disabled={!enabled}
                onMouseDown={KeepFocus}
                {...TouchPress}
                onClick={() => setAlt(!alt)}
              >
                <span className="phone-key-legend">Alt</span>
              </button>
            </>
          ) : null}
          {StripKeys.map((Key) => (
            <button
              key={Key.key}
              type="button"
              className="phone-key"
              aria-label={Key.name}
              disabled={!enabled}
              onMouseDown={KeepFocus}
              {...TouchPress}
              onClick={() => send(Key.key)}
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
          ))}
        </div>
      </div>

      {terminal && (ctrl || alt) && enabled ? (
        <div className="phone-chords" role="group" aria-label={`${ctrl ? "Control" : "Alt"} plus a letter`}>
          {Letters.map((Letter) => (
            <button
              key={Letter}
              type="button"
              className="phone-key"
              aria-label={`${[ ctrl ? "Control" : undefined, alt ? "Alt" : undefined ].filter(Boolean).join(" ")} ${Letter}`}
              onMouseDown={KeepFocus}
              {...TouchPress}
              onClick={() => send(Letter)}
            >
              <span className="phone-key-legend">{Letter}</span>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
