"use client";

/**
 * The bedform.dev/pair/<code> page: looks the code up, gates image sessions behind the per-load
 * acknowledgement, claims the code, shows the four-digit proof, then hands over to the keyboard or
 * image panel. Every state offers End session, which returns to the landing page once the session has
 * ended; every other end shows the reason and how to start again.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ResumeStoragePrefix } from "./Config";
import { AcknowledgementDialog, EndSessionControl } from "./Dialogs";
import { EndCopyFor, RestartSteps, UnavailableCopy } from "./EndReasons";
import { FormatRemaining, useRemaining, useSessionView } from "./Hooks";
import { ImagePanel } from "./ImagePanel";
import { KeyboardPanel } from "./KeyboardPanel";
import { SessionKind } from "./Protocol";
import { BrowserRelayHttp, PhoneSocketUrl } from "./Relay";
import { PhoneSession, type SessionEnvironment, type SessionView, type SocketLike } from "./Session";

import "./phone.css";

function BrowserEnvironment(): SessionEnvironment {
  let storage: Storage | undefined;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = undefined;
  }

  return {
    http: BrowserRelayHttp,
    // A WebSocket satisfies SocketLike at run time; only its handler parameter types differ.
    OpenSocket: () => new WebSocket(PhoneSocketUrl()) as unknown as SocketLike,
    storage,
    storagePrefix: ResumeStoragePrefix,
    Now: () => Date.now(),
    SetTimer: (Callback, DelayMs) => {
      const handle: number = window.setTimeout(Callback, DelayMs);
      return () => window.clearTimeout(handle);
    },
    SetInterval: (Callback, DelayMs) => {
      const handle: number = window.setInterval(Callback, DelayMs);
      return () => window.clearInterval(handle);
    },
    Visible: () => document.visibilityState === "visible",
  };
}

export function PhonePage({ code }: { readonly code: string }) {
  const [ session ] = useState<PhoneSession>(() => new PhoneSession(code, BrowserEnvironment()));
  const view: SessionView = useSessionView(session);
  const router = useRouter();
  // The player chose End session, so the page leaves for the landing page instead of an end screen.
  const [ leaving, setLeaving ] = useState<boolean>(false);

  useEffect(() => {
    void session.Start();
    const hide = (Event: PageTransitionEvent): void => session.PageHide(Event.persisted);
    const visibility = (): void => session.VisibilityChanged();
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", visibility);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", visibility);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [ session ]);

  useEffect(() => {
    if (leaving && view.phase.name === "ended") {
      router.replace("/");
    }
  }, [ leaving, view.phase.name, router ]);

  const accept = useCallback(() => session.AcceptAcknowledgement(), [ session ]);
  const reject = useCallback(() => session.RejectAcknowledgement(false), [ session ]);
  const phase = view.phase;
  const enabled: boolean = session.InputEnabled;
  const showEnd: boolean = phase.name !== "ended" && phase.name !== "unavailable";
  const keyboardHeading = view.kind === SessionKind.Keyboard && phase.name !== "ended" && phase.name !== "unavailable";

  return (
    <div className="phone-page">
      <div className="phone-shell">
        <header className="phone-top">
          <div className="phone-heading">
            <h1 className={keyboardHeading ? "phone-keyboard-heading" : undefined}>{Heading(view)}</h1>
            {view.purpose !== null && view.kind === SessionKind.Image && phase.name !== "ended" ? (
              <p className="phone-purpose">{view.purpose}</p>
            ) : null}
          </div>
          {showEnd ? <EndSessionControl
            ending={view.ending}
            onConfirm={() => {
              setLeaving(true);
              session.EndSession();
            }}
          /> : null}
        </header>

        {phase.name === "lookup" || phase.name === "connecting" ? (
          <p className="phone-working" role="status">
            <span className="ore-button-spinner" aria-hidden="true" /> Connecting…
          </p>
        ) : null}

        {phase.name === "acknowledge" ? <AcknowledgementDialog onAccept={accept} onReject={reject} /> : null}

        {phase.name === "unavailable" ? <Unavailable view={view} /> : null}

        {phase.name === "pending" ? <Proof proof={phase.proof} deadline={phase.deadline} /> : null}

        {phase.name === "pending" || phase.name === "active" ? (
          <>
            <Banners session={session} view={view} />
            {view.kind === SessionKind.Keyboard ? <KeyboardPanel session={session} view={view} enabled={enabled} /> : null}
            {view.kind === SessionKind.Image && view.image !== null ? (
              <ImagePanel session={session} view={view} enabled={enabled} limits={view.image} />
            ) : null}
          </>
        ) : null}

        {phase.name === "ended" && !leaving ? <EndScreen view={view} /> : null}
      </div>
    </div>
  );
}

function Heading(View: SessionView): string {
  const name: string = View.addonName ?? "A Minecraft add-on";
  if (View.phase.name === "ended" || View.phase.name === "unavailable") {
    return View.addonName ?? "Bedform phone input";
  }

  if (View.kind === SessionKind.Image) {
    return `${name} is asking for an image`;
  }

  if (View.kind === SessionKind.Keyboard) {
    return `Type into ${name}`;
  }

  return "Connecting your phone";
}

function Proof({ proof, deadline }: { readonly proof: string; readonly deadline: number }) {
  const remaining: number | null | undefined = useRemaining({ deadline });
  return (
    <section className="phone-card phone-proof" aria-labelledby="phone-proof-title">
      <h2 id="phone-proof-title">Approve this phone in Minecraft</h2>
      <p>Check that Minecraft shows the same four digits, then approve it there.</p>
      <p className="phone-proof-digits" aria-label={`Code ${proof.split("").join(" ")}`}>{proof}</p>
      {typeof remaining === "number" ? (
        <p className="phone-hint" aria-live="off">Approve within {FormatRemaining(remaining)}.</p>
      ) : null}
    </section>
  );
}

function Banners({ session, view }: { readonly session: PhoneSession; readonly view: SessionView }) {
  const left = useRemaining(view.playerLeft);
  const area = useRemaining(view.outOfArea);
  const idle = useRemaining(view.idle);
  return (
    <>
      {view.reconnecting ? (
        <p className="phone-banner" role="status">
          <span className="ore-button-spinner" aria-hidden="true" /> Reconnecting… Input is paused.
        </p>
      ) : null}
      {view.playerLeft !== undefined ? (
        <p className="phone-banner phone-banner-warning" role="alert">
          You left the game, so input is paused.
          {typeof left === "number" ? ` Rejoin within ${FormatRemaining(left)} to continue.` : " Rejoin to continue."}
        </p>
      ) : null}
      {view.outOfArea !== undefined ? (
        <p className="phone-banner phone-banner-warning" role="alert">
          You are outside the area this add-on uses, so input is paused.
          {typeof area === "number" ? ` Return within ${FormatRemaining(area)} or the session ends.` : " Return to continue."}
        </p>
      ) : null}
      {view.idle !== undefined ? (
        <div className="phone-banner phone-banner-warning" role="alert">
          <p>
            Are you still there? This session ends
            {typeof idle === "number" ? ` in ${FormatRemaining(idle)}` : " soon"} unless you send something.
          </p>
          <button type="button" className="ore-button phone-touch" onClick={() => session.StillHere()}>Still here</button>
        </div>
      ) : null}
    </>
  );
}

function Unavailable({ view }: { readonly view: SessionView }) {
  const phase = view.phase;
  return (
    <section className="phone-card" aria-labelledby="phone-unavailable-title">
      <h2 id="phone-unavailable-title">This code can't be used</h2>
      <p role="alert">{phase.name === "unavailable" ? UnavailableCopy(phase.error) : null}</p>
      <Restart />
    </section>
  );
}

function EndScreen({ view }: { readonly view: SessionView }) {
  if (view.phase.name !== "ended") {
    return null;
  }

  const copy = EndCopyFor(view.phase.reason);
  return (
    <section className="phone-card phone-end" aria-labelledby="phone-end-title">
      <h2 id="phone-end-title" tabIndex={-1} ref={(Element) => Element?.focus()}>{copy.title}</h2>
      <p role="status">{copy.detail}</p>
      {copy.restart ? <Restart /> : <p>You can close this page.</p>}
    </section>
  );
}

function Restart() {
  return (
    <>
      <h3>To start again</h3>
      <ol className="phone-steps">
        {RestartSteps.map((Step) => <li key={Step}>{Step}</li>)}
      </ol>
      <a className="ore-button phone-touch" data-color="secondary" href="/pair">Enter a new code</a>
    </>
  );
}
