/**
 * One lazy outbound relay socket per add-on, shared by every keyboard and image session that add-on
 * opens. It says hello, resumes after socket loss within the relay's resume window, routes frames only
 * to the session that owns them, and closes once no session needs it.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Connection
 *
 * @file      Connection.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { type BdsFrame, Limit, type RelayToBds, TerminationReason } from "./Protocol.Generated.js";
import { Hello, type Link, type Session } from "./Session.js";
import type { Host, NativeSocket } from "./Services.js";
import { ParseRelayFrame, Utf8Size } from "./Wire.js";

/**
 * Connection timing, in milliseconds.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ConnectionTiming = Object.freeze({
    /** The longest wait between reconnection attempts. */
    BackoffMaxMs: 8_000,
    /** The first wait between reconnection attempts. */
    BackoffMs: 500,
    /** How long an idle connection stays open for a following session. */
    LingerMs: 5_000,
    /** How often a ready connection pings the relay. */
    PingMs: 15_000,
    /** The most frames held while the socket is not ready. */
    QueueMax: 256
} as const);

/**
 * A connection's lifecycle.
 *
 * @category Model
 * @since 1.0.0
 */
export type ConnectionState = "idle" | "connecting" | "ready" | "lost";

/**
 * The relay connection of one add-on.
 *
 * @category Model
 * @since 1.0.0
 */
export class Connection implements Link
{
    public State: ConnectionState = "idle";

    private readonly Members: Set<Session> = new Set();

    private readonly Bound: Map<string, Session> = new Map();

    private readonly Pending: Map<string, BdsFrame.Open> = new Map();

    private readonly PendingSessions: Map<string, Session> = new Map();

    private readonly Queue: Array<string> = [];

    private Socket: NativeSocket | undefined;

    private Resume: string | undefined;

    private ResumeWindowMs: number = Limit.ResumeWindowMs;

    private LostAt: number | undefined;

    private Attempts: number = 0;

    private Generation: number = 0;

    private StopTimer: (() => void) | undefined;

    private StopPing: (() => void) | undefined;

    private Unsubscribe: (() => void) | undefined;

    /**
     * Creates an idle connection; the first session connects it.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(private readonly Host: Host, public readonly AddonId: string,
        private DisplayName: string)
    {
    }

    /**
     * Registers a session and sends its `open` frame, connecting first when needed.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public Open(Session: Session, Frame: BdsFrame.Open): void
    {
        this.Members.add(Session);
        this.Pending.set(Frame.ref, Frame);
        this.PendingSessions.set(Frame.ref, Session);
        if (this.State === "idle")
        {
            this.CancelTimer();
            this.DisplayName = Session.DisplayName;
            this.Connect();
        }
        else if (this.State === "ready" && this.Socket !== undefined && this.Members.size === 1)
        {
            this.CancelTimer();
        }

        this.Send(Frame);
    }

    /**
     * Sends a frame now, or queues it until the socket is ready.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public Send(Frame: BdsFrame): void
    {
        const text: string = JSON.stringify(Frame);
        if (Utf8Size(text) > Limit.BdsFrameMaxBytes)
        {
            console.warn(`[bedform] Dropped an oversized phone input ${ Frame.type } frame.`);
            return;
        }

        if (this.State === "ready" && this.Socket !== undefined)
        {
            try
            {
                this.Socket.send(text);
                return;
            }
            catch
            {
                this.Lost();
            }
        }

        if (Frame.type === "ping")
        {
            return;
        }

        if (this.Queue.length < ConnectionTiming.QueueMax)
        {
            this.Queue.push(text);
        }
    }

    /**
     * Stops routing frames to a session, and closes the socket shortly after the last one leaves.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public Detach(Session: Session): void
    {
        this.Members.delete(Session);
        this.Pending.delete(Session.Ref);
        this.PendingSessions.delete(Session.Ref);
        if (Session.Id !== undefined)
        {
            this.Bound.delete(Session.Id);
        }

        if (this.Members.size === 0)
        {
            this.StopTimer?.();
            this.StopTimer = this.Host.Clock.Schedule(ConnectionTiming.LingerMs, (): void => this.Close());
        }
    }

    /**
     * Closes the socket and forgets the resume credential. Sessions still attached end with
     * `bds_connection_lost`.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public Close(): void
    {
        this.CancelTimer();
        for (const session of [ ...this.Members ])
        {
            session.Terminate(TerminationReason.BdsConnectionLost, "none");
        }

        this.CancelTimer();
        this.Reset();
        this.State = "idle";
    }

    /**
     * Ends every session with a reason that BDS reports, such as `bds_shutdown`, sending the frames
     * synchronously where the socket allows.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public EndAll(Reason: TerminationReason): void
    {
        for (const session of [ ...this.Members ])
        {
            session.End(Reason);
        }
    }

    /**
     * Cancels the pending linger or reconnection timer.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private CancelTimer(): void
    {
        const stop: (() => void) | undefined = this.StopTimer;
        this.StopTimer = undefined;
        stop?.();
    }

    /**
     * Opens a socket and says hello, resuming when a credential is held.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Connect(): void
    {
        this.State = this.LostAt === undefined ? "connecting" : "lost";
        const generation: number = ++this.Generation;
        let promise: Promise<NativeSocket>;
        try
        {
            promise = this.Host.WebSocket.connect(this.Host.RelayUrl);
        }
        catch (error: unknown)
        {
            promise = Promise.reject(error);
        }

        promise.then((Socket: NativeSocket): void =>
        {
            if (generation !== this.Generation || this.Members.size === 0)
            {
                Socket.close();
                return;
            }

            this.Attach(Socket, generation);
        }, (): void =>
        {
            if (generation === this.Generation)
            {
                this.Lost();
            }
        });
    }

    /**
     * Subscribes to a fresh socket and sends hello.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Attach(Socket: NativeSocket, Generation: number): void
    {
        this.Socket = Socket;
        const onMessage = (Event: NativeSocket.Message): void =>
        {
            if (Generation === this.Generation)
            {
                this.Receive(Event.message);
            }
        };

        const onClose = (): void =>
        {
            if (Generation === this.Generation)
            {
                this.Lost();
            }
        };

        Socket.afterEvents.message.subscribe(onMessage);
        Socket.afterEvents.close.subscribe(onClose);
        this.Unsubscribe = (): void =>
        {
            Socket.afterEvents.message.unsubscribe(onMessage);
            Socket.afterEvents.close.unsubscribe(onClose);
        };

        const hello: BdsFrame.Hello = Hello(this.AddonId, this.DisplayName, this.Resume,
            this.Resume === undefined ? undefined : [ ...this.Bound.keys() ]);
        try
        {
            Socket.send(JSON.stringify(hello));
        }
        catch
        {
            this.Lost();
        }
    }

    /**
     * Parses and routes one relay message.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Receive(Text: string): void
    {
        const frame: RelayToBds | undefined = ParseRelayFrame(Text);
        if (frame === undefined)
        {
            return;
        }

        switch (frame.type)
        {
            case "welcome":
                this.Welcome(frame);
                break;
            case "resumed":
                this.Resumed(frame);
                break;
            case "opened":
            {
                const session: Session | undefined = this.PendingSessions.get(frame.ref);
                this.Pending.delete(frame.ref);
                this.PendingSessions.delete(frame.ref);
                if (session !== undefined)
                {
                    this.Bound.set(frame.session, session);
                    session.Opened(frame);
                }

                break;
            }

            case "open_failed":
            {
                const session: Session | undefined = this.PendingSessions.get(frame.ref);
                this.Pending.delete(frame.ref);
                this.PendingSessions.delete(frame.ref);
                session?.OpenFailed(frame);
                break;
            }

            case "status":
                this.Bound.get(frame.session)?.OnStatus(frame);
                break;
            case "error":
                this.Error(frame);
                break;
            case "pong":
                break;
            default:
                this.Bound.get(frame.session)?.OnInput(frame);
                break;
        }
    }

    /**
     * A fresh hello was accepted: remember the credential, re-send unanswered opens and flush.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Welcome(Frame: RelayToBds.Welcome): void
    {
        for (const session of [ ...this.Bound.values() ])
        {
            session.Terminate(TerminationReason.BdsConnectionLost, "none");
        }

        this.Resume = Frame.resume;
        this.ResumeWindowMs = Frame.limits.resumeWindowMs ?? Limit.ResumeWindowMs;
        this.Ready();
    }

    /**
     * A resume was accepted: reconcile each session with the relay's view and flush.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Resumed(Frame: RelayToBds.Resumed): void
    {
        const known: Set<string> = new Set();
        for (const state of Frame.sessions)
        {
            known.add(state.session);
            this.Bound.get(state.session)?.OnResumed(state);
        }

        for (const [ id, session ] of [ ...this.Bound ])
        {
            if (!known.has(id))
            {
                session.Terminate(TerminationReason.BdsConnectionLost, "none");
            }
        }

        this.Ready();
    }

    /**
     * Marks the socket ready, flushes queued frames and starts pinging.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Ready(): void
    {
        const reopen: Array<string> = [ ...this.Pending.values() ]
            .map((Open: BdsFrame.Open): string => JSON.stringify(Open));
        const rest: Array<string> = this.Queue.filter((Text: string): boolean =>
            (JSON.parse(Text) as { readonly type: string }).type !== "open");
        this.Queue.splice(0, this.Queue.length, ...reopen, ...rest);
        this.State = "ready";
        this.LostAt = undefined;
        this.Attempts = 0;
        this.CancelTimer();
        const queued: Array<string> = this.Queue.splice(0);
        for (const text of queued)
        {
            try
            {
                this.Socket?.send(text);
            }
            catch
            {
                this.Queue.push(text);
                this.Lost();
                return;
            }
        }

        this.SchedulePing();
        if (this.Members.size === 0)
        {
            this.StopTimer = this.Host.Clock.Schedule(ConnectionTiming.LingerMs, (): void => this.Close());
        }
    }

    /**
     * Handles a relay error frame. A failed resume means the relay ended every session this socket owned.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Error(Frame: RelayToBds.Error): void
    {
        if (Frame.code === "resume_failed")
        {
            for (const session of [ ...this.Bound.values() ])
            {
                session.Terminate(TerminationReason.BdsConnectionLost, "none");
            }

            this.Resume = undefined;
            return;
        }

        if (Frame.session !== undefined && Frame.code === "not_found")
        {
            this.Bound.get(Frame.session)?.Terminate(TerminationReason.BdsConnectionLost, "none");
        }
    }

    /**
     * Pings the ready socket periodically.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private SchedulePing(): void
    {
        this.StopPing?.();
        this.StopPing = this.Host.Clock.Schedule(ConnectionTiming.PingMs, (): void =>
        {
            this.StopPing = undefined;
            if (this.State === "ready")
            {
                this.Send({ type: "ping" });
                this.SchedulePing();
            }
        });
    }

    /**
     * Handles a lost or failed socket: retry with backoff within the resume window, or end every
     * session once the window has passed.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Lost(): void
    {
        this.Reset(false);
        this.Generation++;
        if (this.Members.size === 0)
        {
            this.State = "idle";
            this.Resume = undefined;
            return;
        }

        const now: number = this.Host.Clock.Now();
        this.LostAt ??= now;
        this.State = "lost";
        if (now - this.LostAt >= this.ResumeWindowMs)
        {
            this.LostAt = undefined;
            this.Resume = undefined;
            for (const session of [ ...this.Members ])
            {
                session.Terminate(TerminationReason.BdsConnectionLost, "none");
            }

            this.Reset();
            this.State = "idle";
            return;
        }

        const delay: number = Math.min(ConnectionTiming.BackoffMaxMs,
            ConnectionTiming.BackoffMs * 2 ** this.Attempts++);
        const deadline: number = this.LostAt + this.ResumeWindowMs;
        this.StopTimer?.();
        this.StopTimer = this.Host.Clock.Schedule(Math.min(delay, Math.max(0, deadline - now)),
            (): void =>
            {
                this.StopTimer = undefined;
                if (this.Members.size > 0 && this.Host.Clock.Now() >= deadline)
                {
                    this.Lost();
                    return;
                }

                this.Connect();
            });
    }

    /**
     * Drops the socket and its subscriptions; with Everything, also queued frames and routing.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Reset(Everything: boolean = true): void
    {
        this.StopPing?.();
        this.StopPing = undefined;
        this.Unsubscribe?.();
        this.Unsubscribe = undefined;
        const socket: NativeSocket | undefined = this.Socket;
        this.Socket = undefined;
        try
        {
            if (socket?.isOpen === true)
            {
                socket.close();
            }
        }
        catch
        {
            // The socket is already gone.
        }

        if (Everything)
        {
            this.Generation++;
            this.Queue.length = 0;
            this.Bound.clear();
            this.Pending.clear();
            this.PendingSessions.clear();
            this.Members.clear();
            this.Resume = undefined;
            this.LostAt = undefined;
            this.Attempts = 0;
        }
    }
}
