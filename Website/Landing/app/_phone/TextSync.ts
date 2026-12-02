/**
 * Keyboard sequencing: coalesces live text snapshots, sends any pending snapshot before a key action,
 * tracks which key actions BDS has acknowledged, and resynchronizes after a resume.
 */

import { Limit, type PhoneFrame } from "./Protocol";

/** Schedules a callback; returns a cancel function. */
export type Schedule = (Callback: () => void, DelayMs: number) => () => void;

/** A key action, as the page names it. */
export interface KeyAction {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
}

/** Sends one frame; returns false when the socket cannot take it now. */
export type SendFrame = (Frame: PhoneFrame.Text | PhoneFrame.Key) => boolean;

/** Keyboard state of one session. */
export class TextSync {
  private seq: number;
  private draft: string = "";
  private composing: boolean = false;
  /**
   * The text of the last snapshot handed to the socket, or undefined when one must be resent. An
   * untouched empty draft is not pending, so it never overwrites an add-on's initial text.
   */
  private sentText: string | undefined = "";
  private cancelFlush: (() => void) | undefined;
  private readonly unconfirmedKeys: Map<number, KeyAction> = new Map();
  private readonly textSeqs: Set<number> = new Set();

  public constructor(
    private readonly send: SendFrame,
    private readonly schedule: Schedule,
    private readonly coalesceMs: number,
    InitialSeq: number = 0,
  ) {
    this.seq = InitialSeq;
  }

  /** The last sequence number used, so a reload can continue above it. */
  public get LastSeq(): number {
    return this.seq;
  }

  /** The current draft. */
  public get Draft(): string {
    return this.draft;
  }

  /** Key actions sent but not yet acknowledged. */
  public get Unconfirmed(): number {
    return this.unconfirmedKeys.size;
  }

  /**
   * Records the field's text. While an IME composition is in progress nothing is sent, so only the
   * completed composition reaches Minecraft.
   */
  public SetDraft(Text: string, Composing: boolean): void {
    this.draft = Text.length > Limit.TextMaxLength ? Text.slice(0, Limit.TextMaxLength) : Text;
    this.composing = Composing;
    if (Composing) {
      return;
    }

    if (this.cancelFlush === undefined) {
      this.cancelFlush = this.schedule(() => {
        this.cancelFlush = undefined;
        this.Flush();
      }, this.coalesceMs);
    }
  }

  /** Sends the draft now if it differs from the last snapshot sent. */
  public Flush(): void {
    this.cancelFlush?.();
    this.cancelFlush = undefined;
    if (this.composing || this.draft === this.sentText) {
      return;
    }

    this.SendText(false);
  }

  /** Sends a key action, after any pending text snapshot. Returns false when it could not be sent. */
  public Key(Action: KeyAction): boolean {
    this.composing = false;
    this.Flush();
    const seq: number = ++this.seq;
    const frame: PhoneFrame.Key = { type: "key", seq, key: Action.key };
    if (Action.ctrl) {
      frame.ctrl = true;
    }

    if (Action.alt) {
      frame.alt = true;
    }

    if (!this.send(frame)) {
      return false;
    }

    this.unconfirmedKeys.set(seq, Action);
    return true;
  }

  /** BDS applied frame `Seq`. Every earlier frame was applied or dropped too. */
  public Ack(Seq: number): void {
    for (const seq of [ ...this.unconfirmedKeys.keys() ]) {
      if (seq <= Seq) {
        this.unconfirmedKeys.delete(seq);
      }
    }

    for (const seq of [ ...this.textSeqs ]) {
      if (seq <= Seq) {
        this.textSeqs.delete(seq);
      }
    }
  }

  /**
   * The relay or BDS refused frame `Seq`. A refused key action is discarded and reported; a refused
   * snapshot is resent with the next change. A duplicate was already delivered, so it is confirmed.
   * Returns true when a key action was discarded.
   */
  public Refused(Seq: number, Duplicate: boolean): boolean {
    if (Duplicate) {
      this.Ack(Seq);
      return false;
    }

    if (this.textSeqs.delete(Seq)) {
      this.sentText = undefined;
      return false;
    }

    return this.unconfirmedKeys.delete(Seq);
  }

  /**
   * After a resume or a BDS reconnect: discards key actions above `AckedSeq`, then sends the whole
   * draft as a resync snapshot. Returns the number of discarded key actions.
   */
  public Resync(AckedSeq: number): number {
    this.seq = Math.max(this.seq, AckedSeq);
    let discarded: number = 0;
    for (const seq of [ ...this.unconfirmedKeys.keys() ]) {
      if (seq > AckedSeq) {
        discarded++;
      }

      this.unconfirmedKeys.delete(seq);
    }

    this.textSeqs.clear();
    this.cancelFlush?.();
    this.cancelFlush = undefined;
    this.composing = false;
    this.SendText(true);
    return discarded;
  }

  /** Forgets the draft and every pending action. */
  public Clear(): void {
    this.cancelFlush?.();
    this.cancelFlush = undefined;
    this.draft = "";
    this.sentText = "";
    this.composing = false;
    this.unconfirmedKeys.clear();
    this.textSeqs.clear();
  }

  private SendText(Resync: boolean): void {
    const seq: number = ++this.seq;
    const frame: PhoneFrame.Text = { type: "text", seq, text: this.draft };
    if (Resync) {
      frame.resync = true;
    }

    if (this.send(frame)) {
      this.sentText = this.draft;
      this.textSeqs.add(seq);
    } else {
      this.sentText = undefined;
    }
  }
}
