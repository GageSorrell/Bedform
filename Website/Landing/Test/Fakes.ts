/**
 * Fake sockets, clocks, storage and relay endpoints for driving the phone input page's logic in tests.
 */

import type { Http } from "../app/_phone/Protocol";
import type { LookupResult, RelayHttp } from "../app/_phone/Relay";
import type { SessionEnvironment, SocketLike } from "../app/_phone/Session";

/** A manually advanced clock with timers and intervals. */
export class FakeClock {
  public now: number = 1_000_000;
  private nextId: number = 1;
  private readonly timers: Map<number, { at: number; callback: () => void; every?: number }> = new Map();

  public SetTimer(Callback: () => void, DelayMs: number): () => void {
    const id: number = this.nextId++;
    this.timers.set(id, { at: this.now + DelayMs, callback: Callback });
    return () => this.timers.delete(id);
  }

  public SetInterval(Callback: () => void, DelayMs: number): () => void {
    const id: number = this.nextId++;
    this.timers.set(id, { at: this.now + DelayMs, callback: Callback, every: DelayMs });
    return () => this.timers.delete(id);
  }

  /** Advances time, firing due timers in order. */
  public Advance(Milliseconds: number): void {
    const end: number = this.now + Milliseconds;
    for (;;) {
      let nextId: number | undefined;
      let next: { at: number; callback: () => void; every?: number } | undefined;
      for (const [ id, timer ] of this.timers) {
        if (timer.at <= end && (next === undefined || timer.at < next.at)) {
          nextId = id;
          next = timer;
        }
      }

      if (next === undefined || nextId === undefined) {
        break;
      }

      this.now = next.at;
      if (next.every === undefined) {
        this.timers.delete(nextId);
      } else {
        next.at += next.every;
      }

      next.callback();
    }

    this.now = end;
  }
}

/** A socket whose frames the test reads and whose relay frames the test pushes. */
export class FakeSocket implements SocketLike {
  public readyState: number = 0;
  public onopen: (() => void) | null = null;
  public onmessage: ((Event: { readonly data: unknown }) => void) | null = null;
  public onclose: ((Event: { readonly code: number }) => void) | null = null;
  public onerror: (() => void) | null = null;
  public readonly sent: Record<string, unknown>[] = [];
  public closedWith: number | undefined;

  public send(Data: string): void {
    if (this.readyState !== 1) {
      throw new Error("Socket not open.");
    }

    this.sent.push(JSON.parse(Data) as Record<string, unknown>);
  }

  public close(Code?: number): void {
    this.closedWith = Code;
    this.readyState = 3;
  }

  /** The relay accepted the connection. */
  public Open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  /** The relay sent a frame. */
  public Push(Frame: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(Frame) });
  }

  /** The relay or the network closed the socket. */
  public Drop(Code: number): void {
    this.readyState = 3;
    this.onclose?.({ code: Code });
  }

  /** Frames of one type. */
  public Of(Type: string): Record<string, unknown>[] {
    return this.sent.filter((Frame) => Frame.type === Type);
  }
}

/** Records HTTP calls and answers lookups with a fixed result. */
export class FakeHttp implements RelayHttp {
  public lookups: number = 0;
  public readonly declines: { code: string; reason: string; unloading: boolean }[] = [];
  public readonly pageClosed: string[] = [];

  public constructor(public lookup: LookupResult) {}

  public async Lookup(): Promise<LookupResult> {
    this.lookups++;
    return this.lookup;
  }

  public async Decline(Code: string, Reason: Http.DeclineRequest["reason"], Unloading: boolean): Promise<void> {
    this.declines.push({ code: Code, reason: Reason, unloading: Unloading });
  }

  public PageClosed(Token: string): void {
    this.pageClosed.push(Token);
  }
}

/** An in-memory `sessionStorage`. */
export class MemoryStorage {
  public readonly items: Map<string, string> = new Map();

  public getItem(Key: string): string | null {
    return this.items.get(Key) ?? null;
  }

  public setItem(Key: string, Value: string): void {
    this.items.set(Key, Value);
  }

  public removeItem(Key: string): void {
    this.items.delete(Key);
  }
}

/** A complete fake environment. */
export class FakeEnvironment implements SessionEnvironment {
  public readonly clock: FakeClock = new FakeClock();
  public readonly sockets: FakeSocket[] = [];
  public readonly storage: MemoryStorage = new MemoryStorage();
  public readonly storagePrefix: string = "test.resume.";
  public visible: boolean = true;

  public constructor(public readonly http: FakeHttp) {}

  public OpenSocket(): SocketLike {
    const socket: FakeSocket = new FakeSocket();
    this.sockets.push(socket);
    return socket;
  }

  public Now(): number {
    return this.clock.now;
  }

  public SetTimer(Callback: () => void, DelayMs: number): () => void {
    return this.clock.SetTimer(Callback, DelayMs);
  }

  public SetInterval(Callback: () => void, DelayMs: number): () => void {
    return this.clock.SetInterval(Callback, DelayMs);
  }

  public Visible(): boolean {
    return this.visible;
  }

  /** The most recent socket. */
  public get Socket(): FakeSocket {
    const socket: FakeSocket | undefined = this.sockets.at(-1);
    if (socket === undefined) {
      throw new Error("No socket was opened.");
    }

    return socket;
  }
}

/** Lets pending promise callbacks run. */
export async function Settle(): Promise<void> {
  for (let index = 0; index < 5; index++) {
    await Promise.resolve();
  }
}

export const Token = "T".repeat(43);

export const KeyboardLookup: LookupResult = {
  ok: true,
  session: { kind: "keyboard", addonName: "Test Add-on", purpose: null, image: null },
};

export const ImageLookup: LookupResult = {
  ok: true,
  session: { kind: "image", addonName: "Test Add-on", purpose: "Profile picture", image: { maxEdge: 1024, maxBytes: 2_097_152 } },
};

/** A `claimed` frame for a session kind. */
export function Claimed(Kind: "keyboard" | "image", TerminalControls: boolean = false): Record<string, unknown> {
  return {
    type: "claimed",
    session: "00000000-0000-4000-8000-000000000000",
    kind: Kind,
    proof: "4821",
    resume: Token,
    addonName: "Test Add-on",
    purpose: Kind === "image" ? "Profile picture" : null,
    image: Kind === "image" ? { maxEdge: 1024, maxBytes: 2_097_152 } : null,
    terminalControls: TerminalControls,
    approvalMs: 45_000,
  };
}
