/**
 * Deterministic fakes for phone input qualification: a simulated clock, native world and system
 * signals, players and entities, and a scripted relay socket that records every frame BDS sends.
 *
 * @module bedform/Test/PhoneInputHarness
 *
 * @file      PhoneInputHarness.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Fixtures keep protocol fields in wire order and infer callback types from the contracts. */
/* eslint-disable sort-keys, @typescript-eslint/typedef */

import * as PhoneInput from "../Source/Spatial/PhoneInput.js";
import type {
    Clock,
    Host,
    NativeEntity,
    NativePlayer,
    NativeSocket,
    Point,
    Signal
} from "../Source/Spatial/Internal/PhoneInput/Services.js";
import { Ceiling } from "../Source/Spatial/Internal/PhoneInput/Protocol.Generated.js";
import { Runtime } from "../Source/Spatial/Internal/PhoneInput/Runtime.js";

/**
 * A recording signal that tests fire.
 *
 * @category Testing
 * @since 1.0.0
 */
export class FakeSignal<Event> implements Signal<Event>
{
    public readonly Listeners: Set<(event: Event) => void> = new Set();

    public subscribe = (Callback: (event: Event) => void): unknown =>
    {
        this.Listeners.add(Callback);
        return Callback;
    };

    public unsubscribe = (Callback: (event: Event) => void): void =>
    {
        this.Listeners.delete(Callback);
    };

    /**
     * Calls every listener.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Fire(Event: Event): void
    {
        for (const listener of [ ...this.Listeners ])
        {
            listener(Event);
        }
    }
}

/**
 * A clock whose time only moves when a test advances it.
 *
 * @category Testing
 * @since 1.0.0
 */
export class SimulatedClock implements Clock
{
    public Time: number = 1_000_000;

    private readonly Timers: Array<{ At: number;
        Order: number;
        Callback: () => void;
        Live: boolean }> = [];

    private Order: number = 0;

    public Now = (): number => this.Time;

    public Schedule = (DelayMs: number, Callback: () => void): (() => void) =>
    {
        const timer = { At: this.Time + Math.max(0, DelayMs),
            Order: this.Order++,
            Callback,
            Live: true };
        this.Timers.push(timer);
        return (): void =>
        {
            timer.Live = false;
        };
    };

    /**
     * Moves time forward, firing due timers in order.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Advance(Ms: number): void
    {
        const end = this.Time + Ms;
        for (;;)
        {
            this.Timers.sort((A, B) => A.At - B.At || A.Order - B.Order);
            const index = this.Timers.findIndex((Timer) => Timer.Live && Timer.At <= end);
            if (index < 0)
            {
                break;
            }

            const [ timer ] = this.Timers.splice(index, 1);
            this.Time = Math.max(this.Time, timer!.At);
            timer!.Callback();
        }

        this.Time = end;
        for (let index = this.Timers.length - 1; index >= 0; index--)
        {
            if (!this.Timers[index]!.Live)
            {
                this.Timers.splice(index, 1);
            }
        }
    }
}

/**
 * A mutable native player.
 *
 * @category Testing
 * @since 1.0.0
 */
export class FakePlayer implements NativePlayer
{
    public isValid = true;

    public location: Point = { x: 0,
        y: 64,
        z: 0 };

    public dimension = { id: "minecraft:overworld" };

    public Rotation = { x: 0,
        y: 0 };

    public Movement = { x: 0,
        y: 0 };

    public readonly ActionBar: Array<string> = [];

    public readonly inputInfo = { getMovementVector: () => this.Movement };

    public readonly onScreenDisplay = { setActionBar: (Text: string) => void this.ActionBar.push(Text) };

    /**
     * Creates a player with an ID.
     *
     * @category Testing
     * @since 1.0.0
     */
    public constructor(public readonly id: string, public readonly name: string = id)
    {
    }

    public getRotation = () => this.Rotation;

    /**
     * Moves the player.
     *
     * @category Testing
     * @since 1.0.0
     */
    public MoveTo(X: number, Y: number, Z: number): void
    {
        this.location = { x: X,
            y: Y,
            z: Z };
    }
}

/**
 * A mutable native entity.
 *
 * @category Testing
 * @since 1.0.0
 */
export class FakeEntity implements NativeEntity
{
    public isValid = true;

    public location: Point = { x: 0,
        y: 64,
        z: 0 };

    public dimension = { id: "minecraft:overworld" };

    /**
     * Creates an entity with an ID.
     *
     * @category Testing
     * @since 1.0.0
     */
    public constructor(public readonly id: string)
    {
    }
}

/**
 * One scripted relay socket.
 *
 * @category Testing
 * @since 1.0.0
 */
export class FakeSocket implements NativeSocket
{
    public isOpen = true;

    public readonly Sent: Array<Record<string, unknown>> = [];

    public readonly Message = new FakeSignal<NativeSocket.Message>();

    public readonly Closed = new FakeSignal<NativeSocket.Close>();

    public readonly afterEvents = { message: this.Message,
        close: this.Closed };

    public close = (): void =>
    {
        this.isOpen = false;
    };

    public send = (Payload: string): void =>
    {
        if (!this.isOpen)
        {
            throw new Error("Socket is closed.");
        }

        this.Sent.push(JSON.parse(Payload) as Record<string, unknown>);
    };

    /**
     * Delivers a relay frame to BDS.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Deliver(Frame: Record<string, unknown>): void
    {
        this.Message.Fire({ message: JSON.stringify(Frame) });
    }

    /**
     * Loses the socket as the hosted relay's worker rotation does.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Drop(): void
    {
        this.isOpen = false;
        this.Closed.Fire({ reason: 0 });
    }

    /**
     * Frames of one type, optionally for one session.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Of(Type: string, Session?: string): Array<Record<string, unknown>>
    {
        return this.Sent.filter((Frame) =>
            Frame.type === Type && (Session === undefined || Frame.session === Session));
    }
}

/**
 * The full effective timing the relay echoes for default settings.
 *
 * @category Testing
 * @since 1.0.0
 */
export const DefaultTiming = Object.freeze({ ...Ceiling });

let sessionCounter = 0;

/**
 * A fresh relay session ID.
 *
 * @category Testing
 * @since 1.0.0
 */
export function SessionId(): string
{
    sessionCounter++;
    return `00000000-0000-4000-8000-${ sessionCounter.toString(16).padStart(12, "0") }`;
}

/**
 * A complete simulated host with a configured public runtime.
 *
 * @category Testing
 * @since 1.0.0
 */
export class Harness
{
    public readonly Clock = new SimulatedClock();

    public readonly Leave = new FakeSignal<{ readonly playerId: string }>();

    public readonly Spawn = new FakeSignal<{ readonly player: NativePlayer;
        readonly initialSpawn: boolean }>();

    public readonly Die = new FakeSignal<{ readonly deadEntity: { readonly id: string } }>();

    public readonly Shutdown = new FakeSignal<unknown>();

    public readonly Sockets: Array<FakeSocket> = [];

    public readonly Urls: Array<string> = [];

    public FailConnect = false;

    private readonly Answered = new Set<unknown>();

    private readonly Welcomed = new Set<FakeSocket>();

    public readonly Runtime: Runtime;

    /**
     * Builds the host and installs it as the public runtime.
     *
     * @category Testing
     * @since 1.0.0
     */
    public constructor()
    {
        const host: Host = {
            Clock: this.Clock,
            RelayUrl: "wss://relay.test/functions/v1/phone-input/bds",
            System: {
                beforeEvents: { shutdown: this.Shutdown },
                clearRun: () => undefined,
                runTimeout: () => 0
            },
            WebSocket: {
                connect: async (Uri: string) =>
                {
                    this.Urls.push(Uri);
                    if (this.FailConnect)
                    {
                        throw new Error("connection failed");
                    }

                    const socket = new FakeSocket();
                    this.Sockets.push(socket);
                    return socket;
                }
            },
            World: {
                afterEvents: {
                    entityDie: this.Die,
                    playerLeave: this.Leave,
                    playerSpawn: this.Spawn
                }
            }
        };
        this.Runtime = new Runtime(host);
        PhoneInput.UseRuntime(this.Runtime);
    }

    /**
     * The most recent socket.
     *
     * @throws { Error } If no socket has connected yet.
     *
     * @category Testing
     * @since 1.0.0
     */
    public get Socket(): FakeSocket
    {
        const socket = this.Sockets.at(-1);
        if (socket === undefined)
        {
            throw new Error("No socket has connected.");
        }

        return socket;
    }

    /**
     * Lets pending connection promises settle.
     *
     * @category Testing
     * @since 1.0.0
     */
    public async Settle(): Promise<void>
    {
        for (let index = 0; index < 10; index++)
        {
            await Promise.resolve();
        }
    }

    /**
     * Connects the latest socket with a fresh welcome.
     *
     * @category Testing
     * @since 1.0.0
     */
    public async Welcome(Socket?: FakeSocket): Promise<FakeSocket>
    {
        await this.Settle();
        const socket = Socket ?? this.Socket;
        this.Welcomed.add(socket);
        socket.Deliver({
            type: "welcome",
            connection: "c1",
            resume: "r".repeat(43),
            limits: { messageMaxBytes: 20_480,
                frameMaxBytes: 8_192,
                resumeWindowMs: 30_000,
                ceilings: DefaultTiming }
        });
        return socket;
    }

    /**
     * The latest socket, welcomed if it has not been yet.
     *
     * @category Testing
     * @since 1.0.0
     */
    public async Ready(): Promise<FakeSocket>
    {
        await this.Settle();
        return this.Welcomed.has(this.Socket) ? this.Socket : this.Welcome();
    }

    /**
     * Answers the first unanswered `open` on a socket and returns the session ID.
     *
     * @throws { Error } If every open frame has been answered.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Opened(Socket: FakeSocket, Code: string = "1ABCDEF"): string
    {
        const open = Socket.Of("open").find((Frame) => !this.Answered.has(Frame.ref));
        if (open === undefined)
        {
            throw new Error("No open frame was sent.");
        }

        this.Answered.add(open.ref);

        const session = SessionId();
        Socket.Deliver({
            type: "opened",
            ref: open.ref,
            session,
            code: Code,
            url: `https://bedform.dev/${ Code }`,
            expiresInMs: 300_000,
            timing: { ...DefaultTiming,
                ...(open.timing as object) }
        });
        return session;
    }

    /**
     * Drives a session through claim and approval.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Approve(Socket: FakeSocket, Session: string, Approve: () => void): void
    {
        Socket.Deliver({ type: "status",
            session: Session,
            status: "claimed",
            proof: "4821" });
        Approve();
        Socket.Deliver({ type: "status",
            session: Session,
            status: "approved" });
    }

    /**
     * Uninstalls the runtime.
     *
     * @category Testing
     * @since 1.0.0
     */
    public Dispose(): void
    {
        this.Runtime.Shutdown();
        PhoneInput.UseRuntime(undefined);
    }
}
