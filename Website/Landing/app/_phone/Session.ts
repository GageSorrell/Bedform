/**
 * The phone input session controller: lookup, the image acknowledgement gate, claim and resume,
 * heartbeats with visibility and picker state, countdowns, input gating, termination, and clearing
 * the draft and image when the session ends. It has no React or DOM dependencies, so tests drive it
 * with fake sockets and clocks.
 */

import { TextCoalesceMs } from "./Config";
import { EndCopyFor, LocalEndReason, type EndReason } from "./EndReasons";
import {
  CloseCode,
  CountdownTimer,
  ErrorCode,
  Limit,
  ProtocolVersion,
  SessionKind,
  SessionState,
  Status,
  TerminationReason,
  Warning,
  type ImageLimits,
  type PhoneFrame,
  type RelayToPhone,
} from "./Protocol";
import type { RelayHttp } from "./Relay";
import { TextSync, type KeyAction } from "./TextSync";
import { Uploader, type EncodedImage, type UploadView } from "./Upload";

/** The parts of a WebSocket the controller uses. */
export interface SocketLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((Event: { readonly data: unknown }) => void) | null;
  onclose: ((Event: { readonly code: number }) => void) | null;
  onerror: (() => void) | null;
  send(Data: string): void;
  close(Code?: number, Reason?: string): void;
}

/** What the controller needs from its environment. */
export interface SessionEnvironment {
  readonly http: RelayHttp;
  OpenSocket(): SocketLike;
  readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined;
  readonly storagePrefix: string;
  Now(): number;
  SetTimer(Callback: () => void, DelayMs: number): () => void;
  SetInterval(Callback: () => void, DelayMs: number): () => void;
  Visible(): boolean;
}

/** Where the page is in a session. */
export type Phase =
  | { readonly name: "lookup" }
  | { readonly name: "unavailable"; readonly error: ErrorCode | "network" | "connection" }
  | { readonly name: "acknowledge" }
  | { readonly name: "connecting" }
  | { readonly name: "pending"; readonly proof: string; readonly deadline: number }
  | { readonly name: "active" }
  | { readonly name: "ended"; readonly reason: EndReason };

/** A countdown the page shows; `until` is null when the relay gave no time. */
export interface Countdown {
  readonly until: number | null;
}

/** Everything the page renders. Replaced, never mutated. */
export interface SessionView {
  readonly code: string;
  readonly phase: Phase;
  readonly kind: SessionKind | undefined;
  readonly addonName: string | undefined;
  readonly purpose: string | null;
  readonly image: ImageLimits | null;
  readonly terminalControls: boolean;
  readonly reconnecting: boolean;
  /** The player left the game; input is paused during the reconnect grace. */
  readonly playerLeft: Countdown | undefined;
  /** The player is outside the add-on's configured area. */
  readonly outOfArea: Countdown | undefined;
  /** The idle budget's last 30 seconds. */
  readonly idle: Countdown | undefined;
  /** True after End session was confirmed, until the relay reports the end. */
  readonly ending: boolean;
  /** A short message about input that was not delivered. */
  readonly notice: string | undefined;
  readonly upload: UploadView;
}

/** How long to wait for the relay to confirm a requested end before ending locally. */
const EndConfirmMs = 4_000;

/** Reconnect delays after an unexpected socket loss. */
const ReconnectDelaysMs: readonly number[] = [ 250, 1_000, 2_000, 4_000, 8_000 ];

/** One phone input session for one code. */
export class PhoneSession {
  private view: SessionView;
  private readonly listeners: Set<() => void> = new Set();
  private socket: SocketLike | undefined;
  private token: string | undefined;
  private acknowledged: boolean = false;
  private picker: boolean = false;
  private started: boolean = false;
  private resumedAfterLoad: boolean = false;
  /** After a reload resumes an image session, the phase to enter once the acknowledgement is accepted. */
  private afterAcknowledgement: Phase | undefined;
  private lostAt: number | undefined;
  private reconnectAttempt: number = 0;
  private readonly cancels: Set<() => void> = new Set();
  private cancelHeartbeat: (() => void) | undefined;
  private readonly text: TextSync;
  private readonly uploader: Uploader;

  public constructor(Code: string, private readonly env: SessionEnvironment) {
    this.view = {
      code: Code,
      phase: { name: "lookup" },
      kind: undefined,
      addonName: undefined,
      purpose: null,
      image: null,
      terminalControls: false,
      reconnecting: false,
      playerLeft: undefined,
      outOfArea: undefined,
      idle: undefined,
      ending: false,
      notice: undefined,
      upload: { stage: "idle" },
    };
    const stored: StoredResume | undefined = this.ReadStored();
    this.text = new TextSync(
      (Frame) => this.SendInput(Frame),
      (Callback, DelayMs) => this.Timer(Callback, DelayMs),
      TextCoalesceMs,
      stored?.seq ?? 0,
    );
    this.uploader = new Uploader(
      (Frame) => this.Send(Frame),
      (Upload) => this.Update({ upload: Upload }),
    );
  }

  // -------------------------------------------------------------------------------------------------
  // Observation
  // -------------------------------------------------------------------------------------------------

  /** The current view. */
  public get View(): SessionView {
    return this.view;
  }

  /** The keyboard draft, which the page's text field mirrors. */
  public get Draft(): string {
    return this.text.Draft;
  }

  /** Subscribes to view changes; returns the unsubscribe function. */
  public Subscribe(Listener: () => void): () => void {
    this.listeners.add(Listener);
    return () => this.listeners.delete(Listener);
  }

  /** True when the page may send input: approved, connected, and nothing pauses it. */
  public get InputEnabled(): boolean {
    const view: SessionView = this.view;
    return view.phase.name === "active"
      && !view.reconnecting
      && !view.ending
      && view.playerLeft === undefined
      && view.outOfArea === undefined;
  }

  // -------------------------------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------------------------------

  /** Starts the session: resumes after a reload, or looks the code up without claiming it. */
  public async Start(): Promise<void> {
    if (this.started) {
      return;
    }

    this.started = true;
    const stored: StoredResume | undefined = this.ReadStored();
    if (stored !== undefined) {
      this.token = stored.token;
      this.resumedAfterLoad = true;
      this.Update({ phase: { name: "connecting" } });
      this.Connect();
      return;
    }

    const result = await this.env.http.Lookup(this.view.code);
    if (this.view.phase.name !== "lookup") {
      return;
    }

    if (!result.ok) {
      this.Update({ phase: { name: "unavailable", error: result.error } });
      return;
    }

    const { kind, addonName, purpose, image } = result.session;
    this.Update({ kind, addonName, purpose, image });
    if (kind === SessionKind.Image) {
      this.Update({ phase: { name: "acknowledge" } });
      return;
    }

    this.Update({ phase: { name: "connecting" } });
    this.Connect();
  }

  /** The player accepted the image acknowledgement on this page load. */
  public AcceptAcknowledgement(): void {
    if (this.view.phase.name !== "acknowledge") {
      return;
    }

    this.acknowledged = true;
    if (this.token !== undefined) {
      // Resumed after a reload: the code is already claimed, so the acknowledgement only reopens input.
      this.Update({ phase: this.PhaseAfterAcknowledgement() });
      return;
    }

    this.Update({ phase: { name: "connecting" } });
    this.Connect();
  }

  /**
   * The player rejected the image acknowledgement: Escape, a backdrop tap, back navigation, or leaving
   * the page while it was open. The session ends without claiming the code or enabling image input.
   */
  public RejectAcknowledgement(Unloading: boolean): void {
    if (this.view.phase.name !== "acknowledge") {
      return;
    }

    if (this.token === undefined) {
      void this.env.http.Decline(this.view.code, TerminationReason.AcknowledgementDeclined, Unloading);
    } else {
      this.RequestEndOverSocket(Unloading);
    }

    this.End(TerminationReason.AcknowledgementDeclined);
  }

  /** The player confirmed End session. Works in every state. */
  public EndSession(): void {
    const phase: Phase["name"] = this.view.phase.name;
    if (phase === "ended") {
      return;
    }

    if (this.token === undefined) {
      if (phase !== "unavailable") {
        void this.env.http.Decline(this.view.code, TerminationReason.PhoneEnded, false);
      }

      this.End(TerminationReason.PhoneEnded);
      return;
    }

    this.Update({ ending: true });
    this.RequestEndOverSocket(false);
    this.Timer(() => this.End(TerminationReason.PhoneEnded), EndConfirmMs);
  }

  /** `pagehide`. A page that is not persisted is closing: tell the relay. */
  public PageHide(Persisted: boolean): void {
    this.WriteStored();
    if (Persisted || this.view.phase.name === "ended") {
      return;
    }

    if (this.view.phase.name === "acknowledge") {
      this.RejectAcknowledgement(true);
      return;
    }

    if (this.token !== undefined) {
      this.Send({ type: "bye" });
      this.env.http.PageClosed(this.token);
    }
  }

  /** `pageshow` after a back-forward cache restore, or a visibility change. */
  public VisibilityChanged(): void {
    this.SendHeartbeat();
  }

  /** Stops every timer and closes the socket without ending the session, as on unmount. */
  public Dispose(): void {
    this.StopTimers();
    this.DetachSocket(true);
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------------------------------

  /** The text field changed. */
  public SetDraft(Text: string, Composing: boolean): void {
    if (this.view.phase.name === "ended") {
      return;
    }

    this.text.SetDraft(Text, Composing || !this.InputEnabled);
  }

  /** Sends a named key action, after any pending text. */
  public Key(Action: KeyAction): void {
    if (!this.InputEnabled) {
      return;
    }

    if (!this.text.Key(Action)) {
      this.Update({ notice: "That key was not sent. Try again when the connection returns." });
    }
  }

  /** A picker or camera capture that the page opened is in front of it, or no longer is. */
  public SetPicker(Open: boolean): void {
    if (this.picker === Open) {
      return;
    }

    this.picker = Open;
    if (Open) {
      this.Activity();
    }

    this.SendHeartbeat();
  }

  /** Image picker, capture or screening progress, which counts as input. */
  public Activity(): void {
    if (this.view.phase.name === "active" && this.view.kind === SessionKind.Image) {
      this.Send({ type: "activity" });
    }
  }

  /** "Still here": refills the idle budget without growing it. */
  public StillHere(): void {
    if (this.Send({ type: "still_here" })) {
      this.Update({ idle: undefined });
    }
  }

  /** Sends a screened image. */
  public SendImage(Image: EncodedImage): void {
    if (this.InputEnabled && this.view.kind === SessionKind.Image) {
      this.uploader.Start(Image);
    }
  }

  /** Retries the upload after a rejection. */
  public RetryUpload(): void {
    if (this.InputEnabled) {
      this.uploader.Retry();
    }
  }

  /** Forgets the image so the player can choose another. */
  public ClearImage(): void {
    if (this.view.upload.stage !== "sending") {
      this.uploader.Clear();
      this.Update({ upload: this.uploader.View });
    }
  }

  /** Dismisses the input notice. */
  public DismissNotice(): void {
    this.Update({ notice: undefined });
  }

  // -------------------------------------------------------------------------------------------------
  // Socket
  // -------------------------------------------------------------------------------------------------

  private Connect(): void {
    this.DetachSocket(true);
    let socket: SocketLike;
    try {
      socket = this.env.OpenSocket();
    } catch {
      this.SocketLost();
      return;
    }

    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) {
        return;
      }

      if (this.token === undefined) {
        const claim: PhoneFrame.Claim = { type: "claim", v: ProtocolVersion, code: this.view.code };
        if (this.view.kind === SessionKind.Image) {
          claim.acknowledged = this.acknowledged;
        }

        this.Send(claim);
      } else {
        this.Send({ type: "resume", v: ProtocolVersion, token: this.token });
      }
    };
    socket.onmessage = (Event) => {
      if (this.socket === socket && typeof Event.data === "string") {
        this.Receive(Event.data);
      }
    };
    socket.onclose = (Event) => {
      if (this.socket === socket) {
        this.Closed(Event.code);
      }
    };
    socket.onerror = null;
  }

  private DetachSocket(Close: boolean): void {
    const socket: SocketLike | undefined = this.socket;
    this.socket = undefined;
    this.cancelHeartbeat?.();
    this.cancelHeartbeat = undefined;
    if (socket === undefined) {
      return;
    }

    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    if (Close && socket.readyState <= 1) {
      try {
        socket.close(1000);
      } catch {
        // Already closing.
      }
    }
  }

  private Send(Frame: PhoneFrame): boolean {
    const socket: SocketLike | undefined = this.socket;
    if (socket === undefined || socket.readyState !== 1) {
      return false;
    }

    try {
      socket.send(JSON.stringify(Frame));
      return true;
    } catch {
      return false;
    }
  }

  private SendInput(Frame: PhoneFrame.Text | PhoneFrame.Key): boolean {
    if (!this.InputEnabled && !(Frame.type === "text" && Frame.resync === true)) {
      return false;
    }

    const sent: boolean = this.Send(Frame);
    if (sent) {
      this.WriteStored();
    }

    return sent;
  }

  private RequestEndOverSocket(Unloading: boolean): void {
    if (!this.Send({ type: "end" }) && Unloading && this.token !== undefined) {
      this.env.http.PageClosed(this.token);
    }
  }

  private SendHeartbeat(): void {
    this.Send({ type: "heartbeat", visible: this.env.Visible(), picker: this.picker });
  }

  private StartHeartbeat(): void {
    if (this.cancelHeartbeat !== undefined) {
      return;
    }

    this.SendHeartbeat();
    this.cancelHeartbeat = this.env.SetInterval(() => this.SendHeartbeat(), Limit.HeartbeatIntervalMs);
  }

  private Closed(Code: number): void {
    this.DetachSocket(false);
    if (this.view.phase.name === "ended") {
      return;
    }

    switch (Code) {
      case CloseCode.Terminated:
        this.End(this.view.ending ? TerminationReason.PhoneEnded : LocalEndReason.Unknown);
        return;
      case CloseCode.ResumeFailed:
        this.End(LocalEndReason.ResumeFailed);
        return;
      case CloseCode.LeaseSuperseded:
        this.End(LocalEndReason.MovedToAnotherTab, false);
        return;
      default:
        break;
    }

    if (this.token === undefined) {
      const error: ErrorCode | "connection" =
        Code === CloseCode.Limited ? ErrorCode.RateLimited
          : Code === CloseCode.Unavailable ? ErrorCode.Unavailable
            : Code === CloseCode.Forbidden ? ErrorCode.Forbidden
              : "connection";
      this.Update({ phase: { name: "unavailable", error } });
      return;
    }

    this.SocketLost();
  }

  private SocketLost(): void {
    const now: number = this.env.Now();
    this.lostAt ??= now;
    if (now - this.lostAt >= Limit.ResumeWindowMs || this.token === undefined) {
      this.End(TerminationReason.PhoneConnectionLost);
      return;
    }

    this.Update({ reconnecting: true });
    const delay: number = ReconnectDelaysMs[Math.min(this.reconnectAttempt, ReconnectDelaysMs.length - 1)] ?? 8_000;
    this.reconnectAttempt++;
    this.Timer(() => {
      if (this.view.phase.name !== "ended") {
        this.Connect();
      }
    }, delay);
  }

  // -------------------------------------------------------------------------------------------------
  // Relay frames
  // -------------------------------------------------------------------------------------------------

  private Receive(Data: string): void {
    let frame: RelayToPhone;
    try {
      frame = JSON.parse(Data) as RelayToPhone;
    } catch {
      return;
    }

    if (typeof frame !== "object" || frame === null || this.view.phase.name === "ended") {
      return;
    }

    switch (frame.type) {
      case "claimed":
        this.Claimed(frame);
        break;
      case "resumed":
        this.Resumed(frame);
        break;
      case "resync":
        this.Resync(frame.ackedSeq);
        break;
      case "status":
        this.Status(frame);
        break;
      case "ack":
        this.text.Ack(frame.seq);
        break;
      case "dropped":
        this.Refused(frame.seq, frame.reason === "duplicate");
        break;
      case "upload_progress":
        this.uploader.Progress(frame);
        break;
      case "upload_result":
        this.uploader.Result(frame);
        break;
      case "error":
        this.Error(frame);
        break;
      default:
        break;
    }
  }

  private Claimed(Frame: RelayToPhone.Claimed): void {
    this.token = Frame.resume;
    this.Reconnected();
    this.WriteStored();
    this.Update({
      kind: Frame.kind,
      addonName: Frame.addonName,
      purpose: Frame.purpose,
      image: Frame.image,
      terminalControls: Frame.terminalControls,
      phase: { name: "pending", proof: Frame.proof, deadline: this.env.Now() + Frame.approvalMs },
    });
    this.StartHeartbeat();
  }

  private Resumed(Frame: RelayToPhone.Resumed): void {
    this.Reconnected();
    const phase: Phase = Frame.state === SessionState.Approved
      ? { name: "active" }
      : { name: "pending", proof: Frame.proof ?? "", deadline: this.PendingDeadline() };
    this.Update({
      kind: Frame.kind,
      addonName: Frame.addonName,
      purpose: Frame.purpose,
      image: Frame.image,
      terminalControls: Frame.terminalControls,
      playerLeft: Frame.paused ? this.view.playerLeft ?? { until: null } : undefined,
    });
    if (Frame.kind === SessionKind.Image && this.resumedAfterLoad && !this.acknowledged) {
      // Every load of an image page shows the acknowledgement, including a reload that resumes.
      this.afterAcknowledgement = phase;
      this.Update({ phase: { name: "acknowledge" } });
    } else {
      this.Update({ phase });
    }

    this.StartHeartbeat();
    this.Resync(Frame.ackedSeq);
    this.uploader.Restart();
  }

  private PhaseAfterAcknowledgement(): Phase {
    return this.afterAcknowledgement ?? { name: "active" };
  }

  private PendingDeadline(): number {
    const phase: Phase = this.view.phase;
    return phase.name === "pending" ? phase.deadline : this.env.Now() + 45_000;
  }

  private Reconnected(): void {
    this.lostAt = undefined;
    this.reconnectAttempt = 0;
    this.Update({ reconnecting: false });
  }

  private Resync(AckedSeq: number): void {
    if (this.view.kind !== SessionKind.Keyboard) {
      return;
    }

    const discarded: number = this.text.Resync(AckedSeq);
    if (discarded > 0) {
      this.Update({
        notice: discarded === 1
          ? "1 key action was not delivered and was discarded."
          : `${discarded} key actions were not delivered and were discarded.`,
      });
    }
  }

  private Refused(Seq: number, Duplicate: boolean): void {
    if (this.text.Refused(Seq, Duplicate)) {
      this.Update({ notice: "A key action was not delivered and was discarded." });
    }
  }

  private Status(Frame: RelayToPhone.SessionStatus): void {
    const remaining: number | null | undefined = Frame.remainingMs;
    const until: number | null = typeof remaining === "number" ? this.env.Now() + remaining : null;
    switch (Frame.status) {
      case Status.Approved:
        if (this.view.phase.name === "pending") {
          this.Update({ phase: { name: "active" } });
        } else if (this.view.phase.name === "acknowledge" && this.afterAcknowledgement !== undefined) {
          this.afterAcknowledgement = { name: "active" };
        }

        break;
      case Status.Paused:
        this.Update({ playerLeft: { until } });
        break;
      case Status.Resumed:
        this.Update({ playerLeft: undefined });
        break;
      case Status.Countdown:
        if (Frame.timer === CountdownTimer.Grace) {
          this.Update({ playerLeft: remaining === null ? undefined : { until } });
        } else if (Frame.timer === CountdownTimer.Idle) {
          this.Update({ idle: remaining === null || remaining === undefined ? undefined : { until } });
        }

        break;
      case Status.Warning:
        if (Frame.warning === Warning.OutOfArea) {
          this.Update({ outOfArea: remaining === null ? undefined : { until } });
        }

        break;
      case Status.Terminated:
        this.End(Frame.reason ?? LocalEndReason.Unknown);
        break;
      default:
        break;
    }
  }

  private Error(Frame: RelayToPhone.Error): void {
    if (Frame.seq !== undefined) {
      this.Refused(Frame.seq, Frame.code === ErrorCode.Duplicate);
      return;
    }

    if (this.token === undefined) {
      this.DetachSocket(true);
      this.Update({ phase: { name: "unavailable", error: Frame.code } });
    }
  }

  // -------------------------------------------------------------------------------------------------
  // Termination
  // -------------------------------------------------------------------------------------------------

  /**
   * Ends the session: clears the draft and image from memory, forgets the resume credential so the
   * session can never resume, stops every timer and closes the socket.
   */
  private End(Reason: EndReason, ForgetResume: boolean = true): void {
    if (this.view.phase.name === "ended") {
      return;
    }

    this.text.Clear();
    this.uploader.Clear();
    if (ForgetResume) {
      this.RemoveStored();
    }

    this.token = undefined;
    this.StopTimers();
    this.DetachSocket(true);
    this.Update({
      phase: { name: "ended", reason: Reason },
      reconnecting: false,
      playerLeft: undefined,
      outOfArea: undefined,
      idle: undefined,
      ending: false,
      notice: undefined,
      upload: { stage: "idle" },
    });
  }

  /** The end screen copy for the current end, for convenience. */
  public get EndCopy(): ReturnType<typeof EndCopyFor> | undefined {
    return this.view.phase.name === "ended" ? EndCopyFor(this.view.phase.reason) : undefined;
  }

  // -------------------------------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------------------------------

  private Timer(Callback: () => void, DelayMs: number): () => void {
    const cancel: () => void = this.env.SetTimer(() => {
      this.cancels.delete(cancel);
      Callback();
    }, DelayMs);
    this.cancels.add(cancel);
    return () => {
      this.cancels.delete(cancel);
      cancel();
    };
  }

  private StopTimers(): void {
    for (const cancel of this.cancels) {
      cancel();
    }

    this.cancels.clear();
    this.cancelHeartbeat?.();
    this.cancelHeartbeat = undefined;
  }

  private Update(Patch: Partial<SessionView>): void {
    this.view = { ...this.view, ...Patch };
    for (const listener of [ ...this.listeners ]) {
      listener();
    }
  }

  private ReadStored(): StoredResume | undefined {
    const raw: string | null | undefined = this.SafeStorage(() => this.env.storage?.getItem(this.StorageKey));
    if (typeof raw !== "string") {
      return undefined;
    }

    try {
      const value: unknown = JSON.parse(raw);
      if (
        typeof value === "object" && value !== null
        && typeof (value as StoredResume).token === "string"
        && Number.isSafeInteger((value as StoredResume).seq)
      ) {
        return value as StoredResume;
      }
    } catch {
      // Fall through.
    }

    return undefined;
  }

  private WriteStored(): void {
    const token: string | undefined = this.token;
    if (token !== undefined && this.view.phase.name !== "ended") {
      const value: StoredResume = { token, seq: this.text.LastSeq };
      this.SafeStorage(() => this.env.storage?.setItem(this.StorageKey, JSON.stringify(value)));
    }
  }

  private RemoveStored(): void {
    this.SafeStorage(() => this.env.storage?.removeItem(this.StorageKey));
  }

  private get StorageKey(): string {
    return this.env.storagePrefix + this.view.code;
  }

  private SafeStorage<Result>(Action: () => Result): Result | undefined {
    try {
      return Action();
    } catch {
      return undefined;
    }
  }
}

/** What a reload needs to resume: the opaque credential and the last sequence number used. */
interface StoredResume {
  readonly token: string;
  readonly seq: number;
}
