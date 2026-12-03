/**
 * The phone input relay core: BDS and phone sockets, pairing, routing, the single termination path,
 * relay-owned timers, image uploads and quotas. It depends only on injected store, bus, clock and
 * logger interfaces, so tests can run several simulated workers against one database on a simulated
 * clock. Typed text and image bytes pass through in memory only.
 *
 * @module @bedform/phone-input-relay/Relay
 *
 * @file      Relay.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Address } from "./Address.ts";
import { BdsTopic, type Bus, type BusMessage, PhoneTopic, type ViewPatch } from "./Bus.ts";
import { Digester, NewToken, NewUuid, type RandomSource } from "./Crypto.ts";
import { Close, Deadline, Heartbeat, type IdleState, InitialIdle, MissedHeartbeats, ParseIdle, Pause, RecordInput, Refill, Reopen, Unpause } from "./Idle.ts";
import
{
    type BdsFrame,
    CanonicalAddonId,
    ChunkCount,
    ChunkSize,
    CloseCode,
    CountdownTimer,
    DeclineReasons,
    DropReason,
    EffectiveTiming,
    EncodedSize,
    ErrorCode,
    GenerateCode,
    GenerateProof,
    IsAllowedKey,
    IsBase64OfLength,
    Limit,
    NormalizeCode,
    ParseBdsFrame,
    ParsePhoneFrame,
    type PhoneFrame,
    SanitizeDisplayText,
    SessionKind,
    SessionState,
    Status,
    TerminationReason,
    type Timing,
    UploadRejection
} from "./Protocol.ts";
import type { Ended, SessionRow, Store } from "./Store.ts";

/**
 * One end of a WebSocket, as the relay sees it.
 *
 * @category Model
 * @since 1.0.0
 */
export interface RelaySocket
{
    Send(Text: string): void;
    Close(Code: number, Reason: string): void;
}

/**
 * Events the transport forwards to the relay for one socket.
 *
 * @category Model
 * @since 1.0.0
 */
export interface SocketHandle
{
    Message(Text: string): void;
    Binary(): void;
    Closed(Code: number): void;
}

/**
 * The relay's clock, in epoch milliseconds.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Clock
{
    Now(): number;
}

/**
 * The only fields relay logs may carry: never typed content, image bytes, codes or credentials.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LogFields
{
    readonly reason?: TerminationReason;
    readonly kind?: SessionKind;
    /** Milliseconds since the session opened. */
    readonly ms?: number;
    /** Milliseconds since approval. */
    readonly approvedMs?: number;
    /** A fixed fault label. */
    readonly code?: string;
}

/**
 * Receives relay log records.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Logger
{
    Log(Event: "session_ended" | "fault", Fields: LogFields): void;
}

/**
 * Logs one JSON line per record to the console.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ConsoleLogger: Logger = {
    Log: (Event: string, Fields: LogFields): void => console.log(JSON.stringify({ event: Event, ...Fields }))
};

/**
 * Operational limits. The defaults are q56.3's starting values.
 *
 * @category Model
 * @since 1.0.0
 */
export interface RelayLimits
{
    readonly IpQuotaBytes: number;
    readonly AddonQuotaBytes: number;
    readonly QuotaWindowMs: number;
    /** Bytes a worker reserves from the shared counters at a time. */
    readonly QuotaReservationBytes: number;
    readonly PhoneGuessesPerMinute: number;
    readonly ProjectGuessesPerMinute: number;
    readonly ConnectionsPerIp: number;
    readonly ConnectionsProjectWide: number;
    readonly SessionsPerConnection: number;
    readonly SessionsProjectWide: number;
    readonly LeaseTtlMs: number;
    readonly TouchIntervalMs: number;
    readonly RevalidateIntervalMs: number;
    readonly SweepIntervalMs: number;
    /** Forwarding stops (fails closed) when a session was not verified against Postgres for this long. */
    readonly StaleAfterMs: number;
    /** Image activity counts as input at most once per this interval. */
    readonly ActivityThrottleMs: number;
    readonly CleanupIntervalMs: number;
    readonly RetentionMs: number;
}

/**
 * The default limits.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultRelayLimits: RelayLimits = Object.freeze({
    IpQuotaBytes: 16 * 1_048_576,
    AddonQuotaBytes: 4 * 1_048_576,
    QuotaWindowMs: 60_000,
    QuotaReservationBytes: 65_536,
    PhoneGuessesPerMinute: 20,
    ProjectGuessesPerMinute: 2_000,
    ConnectionsPerIp: 16,
    ConnectionsProjectWide: 2_000,
    SessionsPerConnection: 64,
    SessionsProjectWide: 4_000,
    LeaseTtlMs: 15_000,
    TouchIntervalMs: 5_000,
    RevalidateIntervalMs: 2_000,
    SweepIntervalMs: 2_000,
    StaleAfterMs: 10_000,
    ActivityThrottleMs: 5_000,
    CleanupIntervalMs: 600_000,
    RetentionMs: 30 * 86_400_000
});

/**
 * What a relay worker needs.
 *
 * @category Model
 * @since 1.0.0
 */
export interface RelayOptions
{
    readonly Store: Store;
    readonly Bus: Bus;
    readonly Clock: Clock;
    readonly Logger: Logger;
    readonly Random: RandomSource;
    /** At least 32 bytes; keys the code and player digests. */
    readonly Secret: Uint8Array;
    /** The page URL prefix that a code is appended to, such as `https://bedform.dev/pair/`. */
    readonly PublicUrl: string;
    readonly Limits?: Partial<RelayLimits>;
}

/**
 * An HTTP endpoint's answer.
 *
 * @category Model
 * @since 1.0.0
 */
export interface HttpResult
{
    readonly status: number;
    readonly body: Readonly<Record<string, unknown>>;
}

type Frame = Record<string, unknown>;

/** A worker's view of a session. */
interface View
{
    readonly id: string;
    readonly connectionId: string;
    readonly ip: string;
    readonly addonId: string;
    readonly kind: SessionKind;
    readonly addonName: string;
    readonly purpose: string | null;
    readonly maxEdge: number | null;
    readonly maxBytes: number | null;
    readonly terminalControls: boolean;
    readonly timing: Timing;
    readonly createdAt: number;
    state: SessionState;
    paused: boolean;
    proof: string | null;
    version: number;
    idle: IdleState | undefined;
    idleDeadline: number | undefined;
    graceDeadline: number | undefined;
    approvedAt: number | undefined;
    ackedSeq: number;
    validatedAt: number;
    readonly countdown: Map<CountdownTimer, number>;
    lastActivity: number;
}

interface Link
{
    readonly socket: RelaySocket;
    readonly ip: Address;
    readonly lease: string;
    queue: Promise<void>;
    closed: boolean;
    superseded: boolean;
    unsubscribe: (() => void) | undefined;
}

interface BdsLink extends Link
{
    readonly side: "bds";
    id: string | undefined;
    addonId: string | undefined;
    readonly sessions: Map<string, View>;
    abuse: number;
}

interface Upload
{
    readonly id: string;
    readonly chunkBytes: number;
    readonly byteLength: number;
    readonly chunks: number;
    readonly startedAt: number;
    next: number;
    acked: number;
    lastAt: number;
}

interface PhoneLink extends Link
{
    readonly side: "phone";
    view: View | undefined;
    malformed: number;
    wrongKind: number;
    closing: boolean;
    lastForwarded: number;
    upload: Upload | undefined;
    readonly uploads: Set<string>;
    /** The last heartbeat this worker received (or when input became possible). */
    heartbeatAt: number;
}

interface Reservation
{
    window: number;
    left: number;
}

function ToView(Row: SessionRow, Now: number): View
{
    const idle: IdleState | undefined = ParseIdle(Row.idle);
    return {
        id: Row.id,
        connectionId: Row.connectionId,
        ip: Row.ip,
        addonId: Row.addonId,
        kind: Row.kind,
        addonName: Row.addonName,
        purpose: Row.purpose,
        maxEdge: Row.maxEdge,
        maxBytes: Row.maxBytes,
        terminalControls: Row.terminalControls,
        timing: Row.timing,
        createdAt: Row.createdAt,
        state: Row.state,
        paused: Row.paused,
        proof: Row.proof,
        version: Row.version,
        idle,
        idleDeadline: Row.idleDeadline ?? undefined,
        graceDeadline: Row.graceDeadline ?? undefined,
        approvedAt: Row.approvedAt ?? undefined,
        ackedSeq: Row.ackedSeq,
        validatedAt: Now,
        countdown: new Map(),
        lastActivity: -Infinity
    };
}

function Patch(View: View): ViewPatch
{
    return {
        version: View.version,
        state: View.state,
        paused: View.paused,
        idle: View.idle ?? null,
        idleDeadline: View.idleDeadline ?? null,
        graceDeadline: View.graceDeadline ?? null,
        ackedSeq: View.ackedSeq
    };
}

/**
 * One relay worker. Hosted workers rotate every minute or two; sockets then resume on another worker
 * with fresh leases, and Postgres plus the bus keep every worker consistent.
 *
 * @category Model
 * @since 1.0.0
 */
export class Relay
{
    private readonly store: Store;
    private readonly bus: Bus;
    private readonly clock: Clock;
    private readonly logger: Logger;
    private readonly random: RandomSource;
    private readonly digester: Digester;
    private readonly publicUrl: string;
    private readonly limits: RelayLimits;

    private readonly bdsLinks: Set<BdsLink> = new Set();
    private readonly bdsById: Map<string, BdsLink> = new Map();
    private readonly phoneLinks: Set<PhoneLink> = new Set();
    private readonly phoneBySession: Map<string, PhoneLink> = new Map();
    private readonly reservations: Map<string, Reservation> = new Map();

    private pending: number = 0;
    private lastTouch: number = -Infinity;
    private lastRevalidate: number = -Infinity;
    private lastSweep: number = -Infinity;
    private lastCleanup: number = -Infinity;
    private ticking: Promise<void> = Promise.resolve();

    /**
     * Creates a worker.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Options: RelayOptions)
    {
        this.store = Options.Store;
        this.bus = Options.Bus;
        this.clock = Options.Clock;
        this.logger = Options.Logger;
        this.random = Options.Random;
        this.digester = new Digester(Options.Secret);
        this.publicUrl = Options.PublicUrl;
        this.limits = Object.freeze({ ...DefaultRelayLimits, ...Options.Limits });
    }

    /**
     * Accepts a BDS socket from the given gateway-observed address.
     *
     * @category Connection
     * @since 1.0.0
     */
    public AttachBds(Socket: RelaySocket, Ip: Address): SocketHandle
    {
        const link: BdsLink = {
            side: "bds",
            socket: Socket,
            ip: Ip,
            lease: NewUuid(this.random),
            queue: Promise.resolve(),
            closed: false,
            superseded: false,
            unsubscribe: undefined,
            id: undefined,
            addonId: undefined,
            sessions: new Map(),
            abuse: 0
        };
        this.bdsLinks.add(link);
        return {
            Message: (Text: string): void => this.Enqueue(link, () => this.OnBdsText(link, Text)),
            Binary: (): void => this.Enqueue(link, () => this.BdsAbuse(link)),
            Closed: (): void => this.Enqueue(link, () => this.BdsGone(link))
        };
    }

    /**
     * Accepts a phone socket from the given gateway-observed address. The transport has already
     * checked the page origin.
     *
     * @category Connection
     * @since 1.0.0
     */
    public AttachPhone(Socket: RelaySocket, Ip: Address): SocketHandle
    {
        const link: PhoneLink = {
            side: "phone",
            socket: Socket,
            ip: Ip,
            lease: NewUuid(this.random),
            queue: Promise.resolve(),
            closed: false,
            superseded: false,
            unsubscribe: undefined,
            view: undefined,
            malformed: 0,
            wrongKind: 0,
            closing: false,
            lastForwarded: 0,
            upload: undefined,
            uploads: new Set(),
            heartbeatAt: this.clock.Now()
        };
        this.phoneLinks.add(link);
        return {
            Message: (Text: string): void => this.Enqueue(link, () => this.OnPhoneText(link, Text)),
            Binary: (): void => this.Enqueue(link, () => this.PhoneAbuse(link, ErrorCode.Malformed)),
            Closed: (Code: number): void => this.Enqueue(link, () => this.PhoneGone(link, link.closing || Code === 1001))
        };
    }

    /**
     * Lookup without claim: the kind, add-on display name, purpose and image limits of a live code.
     * Counts against the phone address's guess limits and never extends the code's deadline.
     *
     * @category Query
     * @since 1.0.0
     */
    public async Lookup(Code: string, Ip: Address): Promise<HttpResult>
    {
        return await this.Guarded(async () =>
        {
            if (!await this.Guess(Ip))
            {
                return { status: 429, body: { error: ErrorCode.RateLimited } };
            }

            const code: string | undefined = NormalizeCode(Code);
            if (code === undefined)
            {
                return { status: 404, body: { error: ErrorCode.NotFound } };
            }

            const result = await this.store.Lookup(await this.CodeDigest(code), this.clock.Now());
            if (result?.ended !== undefined)
            {
                await this.Finish(result.ended);
            }

            const row: SessionRow | undefined = result?.row;
            if (row === undefined)
            {
                return { status: 404, body: { error: ErrorCode.NotFound } };
            }

            return {
                status: 200,
                body: {
                    kind: row.kind,
                    addonName: row.addonName,
                    purpose: row.purpose,
                    image: row.kind === SessionKind.Image ? { maxEdge: row.maxEdge, maxBytes: row.maxBytes } : null
                }
            };
        });
    }

    /**
     * The decline endpoint: ends a session whose code no phone has claimed, for a rejected
     * content-policy modal or End session before the claim. Counts against the guess limits.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Decline(Code: string, Reason: string, Ip: Address): Promise<HttpResult>
    {
        return await this.Guarded(async () =>
        {
            if (!await this.Guess(Ip))
            {
                return { status: 429, body: { error: ErrorCode.RateLimited } };
            }

            const code: string | undefined = NormalizeCode(Code);
            if (code === undefined)
            {
                return { status: 404, body: { error: ErrorCode.NotFound } };
            }

            if (!(DeclineReasons as ReadonlySet<string>).has(Reason))
            {
                return { status: 400, body: { error: ErrorCode.Malformed } };
            }

            const result = await this.store.Decline(await this.CodeDigest(code), Reason as TerminationReason, this.clock.Now());
            if (result.sessionId !== undefined && result.status === "ok")
            {
                await this.Finish({ sessionId: result.sessionId, reason: Reason as TerminationReason });
                return { status: 200, body: { ok: true } };
            }

            if (result.status === "claimed")
            {
                return { status: 409, body: { error: ErrorCode.AlreadyClaimed } };
            }

            return { status: 404, body: { error: ErrorCode.NotFound } };
        });
    }

    /**
     * The page's unload beacon, authenticated by its resume credential.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async PageClosed(Token: string, Ip: Address): Promise<HttpResult>
    {
        return await this.Guarded(async () =>
        {
            if (!/^[A-Za-z0-9_-]{43}$/u.test(Token))
            {
                return { status: 400, body: { error: ErrorCode.Malformed } };
            }

            if (!await this.Guess(Ip))
            {
                return { status: 429, body: { error: ErrorCode.RateLimited } };
            }

            const now: number = this.clock.Now();
            const result = await this.store.PageClosed(await this.digester.Plain(Token), now);
            if (result.status === "terminated" && result.sessionId !== undefined)
            {
                await this.Finish({ sessionId: result.sessionId, reason: TerminationReason.ClaimAbandoned });
            }
            else if (result.status === "ok" && result.sessionId !== undefined)
            {
                // The phone lease ended: whichever worker still holds the closing socket lets it go.
                await this.bus.Publish(PhoneTopic(result.sessionId), { k: "lease", id: result.sessionId, lease: "closed" });
            }

            if (result.status === "ok" && result.sessionId !== undefined && result.state === SessionState.Approved)
            {
                const [ row ] = await this.store.SessionStates([ result.sessionId ]);
                if (row !== undefined)
                {
                    await this.MutateIdle(ToView(row, now), (Idle, Now) => Close(Idle, Now));
                }
            }

            return result.status === "not_found" ? { status: 404, body: { error: ErrorCode.NotFound } } : { status: 200, body: { ok: true } };
        });
    }

    /**
     * Runs the relay's timers: countdown warnings, upload stalls, lease refresh, revalidation against
     * Postgres and the deadline sweep. The host calls it about once a second; tests call it after
     * moving the simulated clock.
     *
     * @category Scheduling
     * @since 1.0.0
     */
    public Tick(): Promise<void>
    {
        this.ticking = this.ticking.then(() => this.RunTick()).catch(() => this.Fault("tick"));
        return this.ticking;
    }

    /**
     * Resolves once every queued socket and bus task has finished.
     *
     * @category Scheduling
     * @since 1.0.0
     */
    public async Settle(): Promise<void>
    {
        await this.ticking;
        while (this.pending > 0)
        {
            await new Promise((Resolve) => setTimeout(Resolve, 0));
        }
    }

    /**
     * True while this worker still has queued work.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Busy(): boolean
    {
        return this.pending > 0;
    }

    /**
     * Leaves the bus when the worker shuts down. Sockets drop with the worker and clients resume.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    public async Shutdown(): Promise<void>
    {
        for (const link of [ ...this.bdsLinks, ...this.phoneLinks ])
        {
            link.unsubscribe?.();
        }

        await this.bus.Close();
    }

    // -----------------------------------------------------------------------------------------------
    // BDS
    // -----------------------------------------------------------------------------------------------

    private async OnBdsText(Link: BdsLink, Text: string): Promise<void>
    {
        if (Link.closed)
        {
            return;
        }

        const parsed = ParseBdsFrame(Text);
        if (!parsed.ok)
        {
            if (parsed.error === ErrorCode.UnsupportedVersion)
            {
                this.SendBds(Link, { type: "error", code: ErrorCode.UnsupportedVersion });
                this.CloseLink(Link, CloseCode.Protocol, ErrorCode.UnsupportedVersion);
                return;
            }

            return await this.BdsAbuse(Link);
        }

        const frame: BdsFrame = parsed.frame;
        if (frame.type === "hello")
        {
            return Link.id === undefined ? await this.BdsHello(Link, frame) : await this.BdsAbuse(Link);
        }

        if (Link.id === undefined)
        {
            return await this.BdsAbuse(Link);
        }

        try
        {
            switch (frame.type)
            {
                case "open":
                    return await this.BdsOpen(Link, frame);
                case "approve":
                    return await this.BdsApprove(Link, frame);
                case "player_left":
                    return await this.BdsPlayerLeft(Link, frame);
                case "player_rejoined":
                    return await this.BdsPlayerRejoined(Link, frame);
                case "ack":
                    return await this.BdsAck(Link, frame);
                case "chunk_ack":
                    return await this.BdsChunkAck(Link, frame);
                case "upload_result":
                    return await this.BdsUploadResult(Link, frame);
                case "terminate":
                    return await this.BdsTerminate(Link, frame);
                case "warning":
                {
                    const view: View | undefined = this.Owned(Link, frame.session);
                    if (view !== undefined)
                    {
                        await this.bus.Publish(PhoneTopic(view.id), {
                            k: "phone",
                            session: view.id,
                            frame: { type: "status", status: Status.Warning, warning: frame.warning, remainingMs: frame.remainingMs }
                        });
                    }

                    return;
                }
                case "ping":
                    this.SendBds(Link, { type: "pong" });
                    return;
            }
        }
        catch
        {
            this.Fault("bds");
            this.SendBds(Link, { type: "error", code: ErrorCode.Unavailable, session: "session" in frame ? frame.session : undefined });
        }
    }

    private async BdsHello(Link: BdsLink, Frame: BdsFrame.Hello): Promise<void>
    {
        const addonId: string | undefined = CanonicalAddonId(Frame.addonId);
        const addonName: string | undefined = SanitizeDisplayText(Frame.addonName, Limit.AddonNameMaxLength);
        if (addonId === undefined || addonName === undefined)
        {
            return await this.BdsAbuse(Link);
        }

        const now: number = this.clock.Now();
        try
        {
            if (Frame.resume !== undefined)
            {
                const resumed = await this.store.ResumeConnection(await this.digester.Plain(Frame.resume), Link.ip.key, addonId, Link.lease, now);
                if (resumed === undefined || resumed.addonId !== addonId)
                {
                    this.SendBds(Link, { type: "error", code: ErrorCode.ResumeFailed });
                    this.CloseLink(Link, CloseCode.ResumeFailed, ErrorCode.ResumeFailed);
                    return;
                }

                await this.BindBds(Link, resumed.id, addonId);
                await this.bus.Publish(BdsTopic(resumed.id), { k: "lease", id: resumed.id, lease: Link.lease });
                const live: readonly SessionRow[] = await this.store.LiveSessions(resumed.id);
                for (const row of live)
                {
                    Link.sessions.set(row.id, ToView(row, now));
                }

                const listed: readonly SessionRow[] = await this.store.SessionStates(Frame.sessions ?? []);
                const byId: Map<string, SessionRow> = new Map(listed.filter((Row) => Row.connectionId === resumed.id).map((Row) => [ Row.id, Row ]));
                this.SendBds(Link, {
                    type: "resumed",
                    connection: resumed.id,
                    sessions: (Frame.sessions ?? []).map((Id) =>
                    {
                        const row: SessionRow | undefined = byId.get(Id);
                        return row === undefined || row.state === SessionState.Terminal
                            ? { session: Id, state: SessionState.Terminal, reason: row?.terminalReason ?? null }
                            : { session: Id, state: row.state, paused: row.paused, proof: row.proof };
                    })
                });
                for (const row of live)
                {
                    await this.bus.Publish(PhoneTopic(row.id), { k: "resync", session: row.id });
                }

                return;
            }

            const id: string = NewUuid(this.random);
            const token: string = NewToken(this.random);
            const status = await this.store.Connect(
                id, Link.ip.key, addonId, addonName, await this.digester.Plain(token), Link.lease, now,
                this.limits.ConnectionsPerIp, this.limits.ConnectionsProjectWide);
            if (status !== "ok")
            {
                const code: ErrorCode = status === "admission_closed" ? ErrorCode.AdmissionClosed
                    : status === "connection_limit" ? ErrorCode.ConnectionLimit : ErrorCode.Capacity;
                this.SendBds(Link, { type: "error", code });
                this.CloseLink(Link, status === "admission_closed" ? CloseCode.Unavailable : CloseCode.Limited, code);
                return;
            }

            await this.BindBds(Link, id, addonId);
            this.SendBds(Link, {
                type: "welcome",
                connection: id,
                resume: token,
                limits: {
                    messageMaxBytes: Limit.BdsMessageMaxBytes,
                    frameMaxBytes: Limit.BdsFrameMaxBytes,
                    resumeWindowMs: Limit.ResumeWindowMs,
                    ceilings: EffectiveTiming(undefined)
                }
            });
        }
        catch
        {
            this.Fault("bds_hello");
            this.SendBds(Link, { type: "error", code: ErrorCode.Unavailable });
            this.CloseLink(Link, CloseCode.Unavailable, ErrorCode.Unavailable);
        }
    }

    private async BindBds(Link: BdsLink, Id: string, AddonId: string): Promise<void>
    {
        Link.id = Id;
        Link.addonId = AddonId;
        this.bdsById.set(Id, Link);
        Link.unsubscribe = await this.bus.Subscribe(BdsTopic(Id), (Message: BusMessage) =>
            this.Enqueue(Link, () => this.OnBdsBus(Link, Message)));
    }

    private async BdsOpen(Link: BdsLink, Frame: BdsFrame.Open): Promise<void>
    {
        const fail = (Code: ErrorCode): void => this.SendBds(Link, { type: "open_failed", ref: Frame.ref, code: Code });
        const timing: Timing | undefined = EffectiveTiming(Frame.timing);
        if (timing === undefined || (Frame.kind === SessionKind.Keyboard && Frame.image !== undefined)
            || (Frame.kind === SessionKind.Image && Frame.terminalControls === true))
        {
            return fail(ErrorCode.Malformed);
        }

        let purpose: string | null = null;
        let maxEdge: number | null = null;
        let maxBytes: number | null = null;
        if (Frame.kind === SessionKind.Image)
        {
            maxEdge = Math.min(Frame.image?.maxEdge ?? Limit.ImageDefaultMaxEdge, Limit.ImageMaxEdge);
            maxBytes = Math.min(Frame.image?.maxBytes ?? Limit.ImageMaxBytes, Limit.ImageMaxBytes);
            const rawPurpose: string | undefined = Frame.image?.purpose;
            if (rawPurpose !== undefined && rawPurpose.trim().length > 0)
            {
                const sanitized: string | undefined = SanitizeDisplayText(rawPurpose, Limit.PurposeMaxLength);
                if (sanitized === undefined)
                {
                    return fail(ErrorCode.Malformed);
                }

                purpose = sanitized;
            }
        }

        const connection: string = Link.id ?? "";
        const playerDigest: string = await this.digester.Keyed("player", Link.ip.key, Link.addonId ?? "", Frame.player);
        const now: number = this.clock.Now();
        for (let Attempt = 0; Attempt < 8; Attempt++)
        {
            const id: string = NewUuid(this.random);
            const code: string = GenerateCode(this.random);
            const result = await this.store.OpenSession({
                id,
                connection,
                lease: Link.lease,
                playerDigest,
                kind: Frame.kind,
                purpose,
                maxEdge,
                maxBytes,
                terminalControls: Frame.terminalControls === true,
                timing,
                codeDigest: await this.CodeDigest(code),
                maxPerConnection: this.limits.SessionsPerConnection,
                maxProject: this.limits.SessionsProjectWide
            }, now);
            for (const superseded of result.superseded)
            {
                await this.Finish({ sessionId: superseded, reason: TerminationReason.Superseded });
            }

            switch (result.status)
            {
                case "code_collision":
                    continue;
                case "ok":
                {
                    const [ row ] = await this.store.SessionStates([ id ]);
                    if (row !== undefined)
                    {
                        Link.sessions.set(id, ToView(row, now));
                    }

                    this.SendBds(Link, {
                        type: "opened",
                        ref: Frame.ref,
                        session: id,
                        code,
                        url: `${this.publicUrl}${code}`,
                        expiresInMs: timing.codeLifetimeMs,
                        timing
                    });
                    return;
                }
                case "admission_closed":
                    return fail(ErrorCode.AdmissionClosed);
                case "lease_lost":
                    return fail(ErrorCode.LeaseLost);
                case "session_limit":
                    return fail(ErrorCode.SessionLimit);
                case "capacity":
                    return fail(ErrorCode.Capacity);
            }
        }

        fail(ErrorCode.Unavailable);
    }

    private async BdsApprove(Link: BdsLink, Frame: BdsFrame.Approve): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        const now: number = this.clock.Now();
        const idle: IdleState = InitialIdle(now, view.timing);
        const deadline: number | undefined = Deadline(idle);
        const result = await this.store.Approve(view.id, view.connectionId, idle, deadline, now);
        if (result.status === "terminated" && result.ended !== undefined)
        {
            return await this.Finish(result.ended);
        }

        if (result.status !== "ok")
        {
            this.SendBds(Link, { type: "error", code: ErrorCode.NotApproved, session: view.id });
            return;
        }

        view.state = SessionState.Approved;
        view.proof = null;
        view.version = result.version ?? view.version;
        view.idle = idle;
        view.idleDeadline = deadline;
        view.approvedAt = now;
        view.validatedAt = now;
        await this.PublishSync(view);
        await this.bus.Publish(PhoneTopic(view.id), { k: "phone", session: view.id, frame: { type: "status", status: Status.Approved } });
        this.SendBds(Link, { type: "status", session: view.id, status: Status.Approved });
    }

    private async BdsPlayerLeft(Link: BdsLink, Frame: BdsFrame.PlayerLeft): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        for (let Attempt = 0; Attempt < 5; Attempt++)
        {
            const now: number = this.clock.Now();
            const idle: IdleState | null = view.idle === undefined ? null : Pause(view.idle, now);
            const result = await this.store.PlayerLeft(view.id, view.connectionId, view.version, idle, now);
            if (result.status === "terminated" && result.ended !== undefined)
            {
                return await this.Finish(result.ended);
            }

            if (result.status === "conflict")
            {
                await this.Reload(view);
                continue;
            }

            if (result.status !== "ok")
            {
                return;
            }

            if (!view.paused)
            {
                view.paused = true;
                view.idle = idle ?? undefined;
                view.idleDeadline = undefined;
                view.graceDeadline = result.deadline;
                view.version = result.version ?? view.version;
                view.validatedAt = now;
                await this.PublishSync(view);
                const remainingMs: number | null = result.deadline === undefined ? null : result.deadline - now;
                await this.bus.Publish(PhoneTopic(view.id), {
                    k: "phone",
                    session: view.id,
                    frame: { type: "status", status: Status.Paused, timer: CountdownTimer.Grace, remainingMs }
                });
                this.SendBds(Link, { type: "status", session: view.id, status: Status.Paused, timer: CountdownTimer.Grace, remainingMs });
            }

            return;
        }
    }

    private async BdsPlayerRejoined(Link: BdsLink, Frame: BdsFrame.PlayerRejoined): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        for (let Attempt = 0; Attempt < 5; Attempt++)
        {
            const now: number = this.clock.Now();
            const idle: IdleState | null = view.idle === undefined ? null : Unpause(view.idle, now);
            const deadline: number | undefined = idle === null ? undefined : Deadline(idle);
            const result = await this.store.PlayerRejoined(view.id, view.connectionId, view.version, idle, deadline, now);
            if (result.status === "terminated" && result.ended !== undefined)
            {
                return await this.Finish(result.ended);
            }

            if (result.status === "conflict")
            {
                await this.Reload(view);
                continue;
            }

            if (result.status !== "ok")
            {
                return;
            }

            if (view.paused)
            {
                view.paused = false;
                view.idle = idle ?? undefined;
                view.idleDeadline = deadline;
                view.graceDeadline = undefined;
                view.version = result.version ?? view.version;
                view.validatedAt = now;
                view.countdown.delete(CountdownTimer.Grace);
                await this.PublishSync(view);
                await this.bus.Publish(PhoneTopic(view.id), { k: "phone", session: view.id, frame: { type: "status", status: Status.Resumed } });
                this.SendBds(Link, { type: "status", session: view.id, status: Status.Resumed });
            }

            return;
        }
    }

    private async BdsAck(Link: BdsLink, Frame: BdsFrame.Ack): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        if (view.kind !== SessionKind.Keyboard)
        {
            return await this.BdsAbuse(Link, view);
        }

        if (Frame.seq <= view.ackedSeq)
        {
            return;
        }

        const forward: Frame = { type: "ack", seq: Frame.seq };
        if (!await this.Charge(view, EncodedSize(JSON.stringify(forward))))
        {
            return await this.Terminate(view, TerminationReason.QuotaExhausted);
        }

        await this.bus.Publish(PhoneTopic(view.id), { k: "phone", session: view.id, frame: forward });
        if (Frame.changed)
        {
            await this.MutateIdle(view, (Idle, Now) => RecordInput(Idle, Now), Frame.seq);
        }
        else
        {
            view.ackedSeq = Frame.seq;
        }
    }

    private async BdsChunkAck(Link: BdsLink, Frame: BdsFrame.ChunkAck): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        if (view.kind !== SessionKind.Image)
        {
            return await this.BdsAbuse(Link, view);
        }

        const message: BusMessage = { k: "chunk_ack", session: view.id, upload: Frame.upload, index: Frame.index };
        if (!await this.Charge(view, EncodedSize(JSON.stringify(message))))
        {
            return await this.Terminate(view, TerminationReason.QuotaExhausted);
        }

        await this.bus.Publish(PhoneTopic(view.id), message);
        await this.CountActivity(view);
    }

    private async BdsUploadResult(Link: BdsLink, Frame: BdsFrame.UploadResult): Promise<void>
    {
        const view: View | undefined = this.Owned(Link, Frame.session);
        if (view === undefined)
        {
            return;
        }

        if (view.kind !== SessionKind.Image || Frame.ok === (Frame.reason !== undefined))
        {
            return await this.BdsAbuse(Link, view);
        }

        if (Frame.ok)
        {
            await this.bus.Publish(PhoneTopic(view.id), { k: "upload_result", session: view.id, upload: Frame.upload, ok: true });
            return await this.Terminate(view, TerminationReason.ImageReceived);
        }

        const result = await this.store.RecordRejection(view.id, view.connectionId, Limit.UploadRejections, this.clock.Now());
        if (result === undefined)
        {
            return;
        }

        await this.bus.Publish(PhoneTopic(view.id), {
            k: "upload_result",
            session: view.id,
            upload: Frame.upload,
            ok: false,
            reason: Frame.reason,
            attemptsLeft: Math.max(0, Limit.UploadRejections - result.rejections)
        });
        if (result.terminated)
        {
            await this.Finish({ sessionId: view.id, reason: TerminationReason.UploadRejections }, view);
        }
    }

    private async BdsTerminate(Link: BdsLink, Frame: BdsFrame.Terminate): Promise<void>
    {
        const result = await this.store.Terminate(Frame.session, Frame.reason, this.clock.Now(), Link.id);
        if (result === undefined)
        {
            this.SendBds(Link, { type: "error", code: ErrorCode.NotFound, session: Frame.session });
            return;
        }

        if (result.terminated)
        {
            return await this.Finish({ sessionId: Frame.session, reason: result.reason }, Link.sessions.get(Frame.session));
        }

        Link.sessions.delete(Frame.session);
        this.SendBds(Link, { type: "status", session: Frame.session, status: Status.Terminated, reason: result.reason });
    }

    private OnBdsBus(Link: BdsLink, Message: BusMessage): void
    {
        if (Link.closed)
        {
            return;
        }

        switch (Message.k)
        {
            case "lease":
                if (Message.id === Link.id && Message.lease !== Link.lease)
                {
                    this.Supersede(Link);
                }

                return;
            case "bds":
            {
                const view: View | undefined = Link.sessions.get(Message.session);
                if (view !== undefined && view.state !== SessionState.Terminal && Message.frame.session === view.id)
                {
                    if (Message.frame.type === "status" && Message.frame.status === Status.Claimed)
                    {
                        view.state = SessionState.Claimed;
                        view.proof = typeof Message.frame.proof === "string" ? Message.frame.proof : null;
                    }

                    this.SendBds(Link, Message.frame);
                }

                return;
            }
            case "sync":
            {
                const view: View | undefined = Link.sessions.get(Message.session);
                if (view !== undefined)
                {
                    this.ApplyPatch(view, Message);
                }

                return;
            }
            case "end":
                return this.EndBdsSession(Link, Message.session, Message.reason);
            default:
                return;
        }
    }

    private EndBdsSession(Link: BdsLink, Session: string, Reason: TerminationReason): void
    {
        if (Link.sessions.delete(Session))
        {
            this.SendBds(Link, { type: "status", session: Session, status: Status.Terminated, reason: Reason });
        }
    }

    private async BdsAbuse(Link: BdsLink, View?: View): Promise<void>
    {
        Link.abuse++;
        this.SendBds(Link, { type: "error", code: ErrorCode.Malformed, session: View?.id });
        if (Link.abuse < Limit.AbuseFrames)
        {
            return;
        }

        for (const view of [ ...Link.sessions.values() ])
        {
            await this.Terminate(view, TerminationReason.MalformedFrames);
            const [ row ] = await this.store.SessionStates([ view.id ]);
            this.EndBdsSession(Link, view.id, row?.terminalReason ?? TerminationReason.MalformedFrames);
        }

        this.CloseLink(Link, CloseCode.Protocol, ErrorCode.Malformed);
    }

    private async BdsGone(Link: BdsLink): Promise<void>
    {
        if (Link.closed && !this.bdsLinks.has(Link))
        {
            return;
        }

        const superseded: boolean = Link.superseded;
        this.DropLink(Link);
        if (Link.id !== undefined && !superseded)
        {
            try
            {
                await this.store.DisconnectConnection(Link.id, Link.lease, this.clock.Now());
            }
            catch
            {
                this.Fault("bds_disconnect");
            }
        }
    }

    // -----------------------------------------------------------------------------------------------
    // Phone
    // -----------------------------------------------------------------------------------------------

    private async OnPhoneText(Link: PhoneLink, Text: string): Promise<void>
    {
        if (Link.closed)
        {
            return;
        }

        const parsed = ParsePhoneFrame(Text);
        if (!parsed.ok)
        {
            if (parsed.error === ErrorCode.UnsupportedVersion)
            {
                this.SendPhone(Link, { type: "error", code: ErrorCode.UnsupportedVersion });
                this.CloseLink(Link, CloseCode.Protocol, ErrorCode.UnsupportedVersion);
                return;
            }

            return await this.PhoneAbuse(Link, ErrorCode.Malformed);
        }

        const frame: PhoneFrame = parsed.frame;
        try
        {
            if (frame.type === "claim" || frame.type === "resume")
            {
                if (Link.view !== undefined)
                {
                    return await this.PhoneAbuse(Link, ErrorCode.Malformed);
                }

                return frame.type === "claim" ? await this.PhoneClaim(Link, frame) : await this.PhoneResume(Link, frame);
            }

            const view: View | undefined = Link.view;
            if (view === undefined)
            {
                return await this.PhoneAbuse(Link, ErrorCode.Malformed);
            }

            switch (frame.type)
            {
                case "heartbeat":
                    return await this.PhoneHeartbeat(Link, view, frame);
                case "text":
                    return await this.PhoneText(Link, view, frame);
                case "key":
                    return await this.PhoneKey(Link, view, frame);
                case "still_here":
                    if (view.state === SessionState.Approved && !view.paused)
                    {
                        await this.MutateIdle(view, (Idle, Now) => Refill(Idle, Now));
                    }

                    return;
                case "activity":
                    if (await this.Gate(Link, view, SessionKind.Image))
                    {
                        await this.CountActivity(view);
                    }

                    return;
                case "upload_start":
                    return await this.PhoneUploadStart(Link, view, frame);
                case "chunk":
                    return await this.PhoneChunk(Link, view, frame);
                case "end":
                {
                    const result = await this.store.Terminate(view.id, TerminationReason.PhoneEnded, this.clock.Now(), undefined, Link.lease);
                    if (result?.terminated === true)
                    {
                        await this.Finish({ sessionId: view.id, reason: result.reason }, view);
                    }

                    return;
                }
                case "bye":
                    Link.closing = true;
                    await this.PhoneGone(Link, true);
                    Link.socket.Close(1000, "bye");
                    return;
            }
        }
        catch
        {
            this.Fault("phone");
            this.SendPhone(Link, { type: "error", code: ErrorCode.Unavailable });
        }
    }

    private async PhoneClaim(Link: PhoneLink, Frame: PhoneFrame.Claim): Promise<void>
    {
        if (!await this.Guess(Link.ip))
        {
            this.SendPhone(Link, { type: "error", code: ErrorCode.RateLimited });
            this.CloseLink(Link, CloseCode.Limited, ErrorCode.RateLimited);
            return;
        }

        const code: string | undefined = NormalizeCode(Frame.code);
        if (code === undefined)
        {
            this.SendPhone(Link, { type: "error", code: ErrorCode.NotFound });
            return;
        }

        const token: string = NewToken(this.random);
        const proof: string = GenerateProof(this.random);
        const now: number = this.clock.Now();
        const result = await this.store.Claim(
            await this.CodeDigest(code), Frame.acknowledged === true, await this.digester.Plain(token), Link.lease, proof, now);
        switch (result.status)
        {
            case "not_found":
                this.SendPhone(Link, { type: "error", code: ErrorCode.NotFound });
                return;
            case "acknowledgement_required":
                this.SendPhone(Link, { type: "error", code: ErrorCode.AcknowledgementRequired });
                return;
            case "admission_closed":
                this.SendPhone(Link, { type: "error", code: ErrorCode.AdmissionClosed });
                this.CloseLink(Link, CloseCode.Unavailable, ErrorCode.AdmissionClosed);
                return;
            case "terminated":
                if (result.ended !== undefined)
                {
                    await this.Finish(result.ended);
                    this.SendPhone(Link, { type: "status", status: Status.Terminated, reason: result.ended.reason });
                }

                this.CloseLink(Link, CloseCode.Terminated, result.ended?.reason ?? ErrorCode.NotFound);
                return;
            case "ok":
                break;
        }

        const [ row ] = await this.store.SessionStates([ result.sessionId ?? "" ]);
        if (row === undefined)
        {
            this.SendPhone(Link, { type: "error", code: ErrorCode.Unavailable });
            return;
        }

        const view: View = ToView(row, now);
        await this.BindPhone(Link, view);
        await this.bus.Publish(BdsTopic(view.connectionId), {
            k: "bds",
            session: view.id,
            frame: { type: "status", session: view.id, status: Status.Claimed, proof }
        });
        this.SendPhone(Link, {
            type: "claimed",
            session: view.id,
            kind: view.kind,
            proof,
            resume: token,
            addonName: view.addonName,
            purpose: view.purpose,
            image: view.kind === SessionKind.Image ? { maxEdge: view.maxEdge, maxBytes: view.maxBytes } : null,
            terminalControls: view.terminalControls,
            approvalMs: view.timing.approvalWindowMs
        });
    }

    private async PhoneResume(Link: PhoneLink, Frame: PhoneFrame.Resume): Promise<void>
    {
        const now: number = this.clock.Now();
        const result = await this.store.ResumePhone(await this.digester.Plain(Frame.token), Link.lease, now);
        if (result === undefined)
        {
            this.SendPhone(Link, { type: "error", code: ErrorCode.ResumeFailed });
            this.CloseLink(Link, CloseCode.ResumeFailed, ErrorCode.ResumeFailed);
            return;
        }

        if (result.ended !== undefined)
        {
            await this.Finish(result.ended);
            this.SendPhone(Link, { type: "status", status: Status.Terminated, reason: result.ended.reason });
            this.CloseLink(Link, CloseCode.Terminated, result.ended.reason);
            return;
        }

        const [ row ] = await this.store.SessionStates([ result.sessionId ]);
        if (row === undefined || row.state === SessionState.Terminal)
        {
            this.SendPhone(Link, { type: "error", code: ErrorCode.ResumeFailed });
            this.CloseLink(Link, CloseCode.ResumeFailed, ErrorCode.ResumeFailed);
            return;
        }

        const view: View = ToView(row, now);
        await this.BindPhone(Link, view);
        Link.lastForwarded = view.ackedSeq;
        Link.heartbeatAt = now;
        await this.bus.Publish(PhoneTopic(view.id), { k: "lease", id: view.id, lease: Link.lease });
        if (view.state === SessionState.Approved && view.idle?.mode === "closed")
        {
            await this.MutateIdle(view, (Idle, Now) => Reopen(Idle, Now));
        }

        this.SendPhone(Link, {
            type: "resumed",
            session: view.id,
            kind: view.kind,
            state: view.state,
            paused: view.paused,
            proof: view.proof,
            ackedSeq: view.ackedSeq,
            addonName: view.addonName,
            purpose: view.purpose,
            image: view.kind === SessionKind.Image ? { maxEdge: view.maxEdge, maxBytes: view.maxBytes } : null,
            terminalControls: view.terminalControls
        });
    }

    private async BindPhone(Link: PhoneLink, View: View): Promise<void>
    {
        Link.view = View;
        this.phoneBySession.set(View.id, Link);
        Link.unsubscribe = await this.bus.Subscribe(PhoneTopic(View.id), (Message: BusMessage) =>
            this.Enqueue(Link, () => this.OnPhoneBus(Link, Message)));
    }

    /** Checks kind, approval, pause and freshness before accepting input; returns false after replying. */
    private async Gate(Link: PhoneLink, View: View, Kind: SessionKind, Seq?: number): Promise<boolean>
    {
        if (View.kind !== Kind)
        {
            await this.PhoneAbuse(Link, ErrorCode.WrongKind, Seq);
            return false;
        }

        const code: ErrorCode | undefined = View.state !== SessionState.Approved ? ErrorCode.NotApproved
            : View.paused ? ErrorCode.Paused
                : this.clock.Now() - View.validatedAt > this.limits.StaleAfterMs ? ErrorCode.Unavailable : undefined;
        if (code !== undefined)
        {
            this.SendPhone(Link, { type: "error", code, seq: Seq });
            return false;
        }

        return true;
    }

    private async PhoneText(Link: PhoneLink, View: View, Frame: PhoneFrame.Text): Promise<void>
    {
        if (!await this.Gate(Link, View, SessionKind.Keyboard, Frame.seq))
        {
            return;
        }

        await this.Forward(Link, View, Frame.seq, { type: "text", session: View.id, seq: Frame.seq, text: Frame.text, resync: Frame.resync === true });
    }

    private async PhoneKey(Link: PhoneLink, View: View, Frame: PhoneFrame.Key): Promise<void>
    {
        if (!await this.Gate(Link, View, SessionKind.Keyboard, Frame.seq))
        {
            return;
        }

        const ctrl: boolean = Frame.ctrl === true;
        const alt: boolean = Frame.alt === true;
        if (!IsAllowedKey(Frame.key, ctrl, alt, View.terminalControls))
        {
            return await this.PhoneAbuse(Link, ErrorCode.Malformed, Frame.seq);
        }

        await this.Forward(Link, View, Frame.seq, { type: "key", session: View.id, seq: Frame.seq, key: Frame.key, ctrl, alt });
    }

    private async Forward(Link: PhoneLink, View: View, Seq: number, Out: Frame): Promise<void>
    {
        if (Seq <= Link.lastForwarded || Seq <= View.ackedSeq)
        {
            this.SendPhone(Link, { type: "dropped", seq: Seq, reason: DropReason.Duplicate });
            return;
        }

        if (!await this.Charge(View, EncodedSize(JSON.stringify(Out))))
        {
            return await this.Terminate(View, TerminationReason.QuotaExhausted);
        }

        Link.lastForwarded = Seq;
        await this.bus.Publish(BdsTopic(View.connectionId), { k: "bds", session: View.id, frame: Out });
    }

    private async PhoneHeartbeat(Link: PhoneLink, View: View, Frame: PhoneFrame.Heartbeat): Promise<void>
    {
        if (View.state !== SessionState.Approved || View.paused || View.idle === undefined)
        {
            return;
        }

        const now: number = this.clock.Now();
        Link.heartbeatAt = now;
        const next: IdleState = Heartbeat(View.idle, now, Frame.visible, Frame.picker);
        if (next.mode !== View.idle.mode)
        {
            await this.MutateIdle(View, (Idle, Now) => Heartbeat(Idle, Now, Frame.visible, Frame.picker));
        }
    }

    private async PhoneUploadStart(Link: PhoneLink, View: View, Frame: PhoneFrame.UploadStart): Promise<void>
    {
        if (!await this.Gate(Link, View, SessionKind.Image))
        {
            return;
        }

        if (Link.upload !== undefined)
        {
            await this.RejectUpload(Link, View, UploadRejection.RelayReplaced, true);
        }

        const minimum: number = Math.min(Limit.ImageChunkMinBytes, Frame.byteLength);
        const withinLimits: boolean = Math.max(Frame.width, Frame.height) <= (View.maxEdge ?? 0)
            && Frame.byteLength <= (View.maxBytes ?? 0)
            && Frame.chunkBytes >= minimum
            && Frame.chunkBytes <= Limit.ImageChunkMaxBytes;
        if (!withinLimits || Link.uploads.has(Frame.upload))
        {
            this.SendPhone(Link, {
                type: "upload_result",
                upload: Frame.upload,
                ok: false,
                reason: withinLimits ? UploadRejection.RelayOrder : UploadRejection.RelayLimits,
                by: "relay"
            });
            return;
        }

        const chunks: number = ChunkCount(Frame.byteLength, Frame.chunkBytes);
        const out: Frame = {
            type: "upload_start",
            session: View.id,
            upload: Frame.upload,
            mediaType: Frame.mediaType,
            width: Frame.width,
            height: Frame.height,
            byteLength: Frame.byteLength,
            sha256: Frame.sha256,
            chunkBytes: Frame.chunkBytes,
            chunks
        };
        if (!await this.Charge(View, EncodedSize(JSON.stringify(out))))
        {
            return await this.Terminate(View, TerminationReason.QuotaExhausted);
        }

        const now: number = this.clock.Now();
        Link.uploads.add(Frame.upload);
        Link.upload = {
            id: Frame.upload,
            chunkBytes: Frame.chunkBytes,
            byteLength: Frame.byteLength,
            chunks,
            startedAt: now,
            next: 0,
            acked: 0,
            lastAt: now
        };
        await this.bus.Publish(BdsTopic(View.connectionId), { k: "bds", session: View.id, frame: out });
        await this.CountActivity(View);
    }

    private async PhoneChunk(Link: PhoneLink, View: View, Frame: PhoneFrame.Chunk): Promise<void>
    {
        if (!await this.Gate(Link, View, SessionKind.Image))
        {
            return;
        }

        const upload: Upload | undefined = Link.upload;
        if (upload === undefined || upload.id !== Frame.upload)
        {
            return await this.PhoneAbuse(Link, ErrorCode.NoUpload);
        }

        let rejection: UploadRejection | undefined;
        if (Frame.index !== upload.next)
        {
            rejection = UploadRejection.RelayOrder;
        }
        else if (Frame.index >= upload.chunks
            || !IsBase64OfLength(Frame.data, ChunkSize(upload.byteLength, upload.chunkBytes, Frame.index)))
        {
            rejection = UploadRejection.RelayChunk;
        }
        else if (Frame.index - upload.acked >= Limit.InFlightChunks)
        {
            rejection = UploadRejection.RelayInFlight;
        }

        if (rejection !== undefined)
        {
            await this.RejectUpload(Link, View, rejection, true);
            return await this.PhoneAbuse(Link, ErrorCode.Malformed);
        }

        const out: Frame = { type: "chunk", session: View.id, upload: upload.id, index: Frame.index, data: Frame.data };
        const text: string = JSON.stringify(out);
        if (EncodedSize(text) > Limit.BdsMessageMaxBytes)
        {
            await this.RejectUpload(Link, View, UploadRejection.RelayChunk, true);
            return;
        }

        if (!await this.Charge(View, EncodedSize(text)))
        {
            return await this.Terminate(View, TerminationReason.QuotaExhausted);
        }

        upload.next++;
        upload.lastAt = this.clock.Now();
        await this.bus.Publish(BdsTopic(View.connectionId), { k: "bds", session: View.id, frame: out });
    }

    private async RejectUpload(Link: PhoneLink, View: View, Reason: UploadRejection, Started: boolean): Promise<void>
    {
        const upload: Upload | undefined = Link.upload;
        if (upload === undefined)
        {
            return;
        }

        Link.upload = undefined;
        this.SendPhone(Link, { type: "upload_result", upload: upload.id, ok: false, reason: Reason, by: "relay" });
        if (Started)
        {
            await this.bus.Publish(BdsTopic(View.connectionId), {
                k: "bds",
                session: View.id,
                frame: { type: "upload_abort", session: View.id, upload: upload.id, reason: Reason }
            });
        }
    }

    private OnPhoneBus(Link: PhoneLink, Message: BusMessage): void
    {
        const view: View | undefined = Link.view;
        if (Link.closed || view === undefined || (Message.k !== "lease" && Message.session !== view.id))
        {
            return;
        }

        switch (Message.k)
        {
            case "lease":
                if (Message.id === view.id && Message.lease !== Link.lease)
                {
                    this.Supersede(Link);
                }

                return;
            case "phone":
                if (Message.frame.type === "status")
                {
                    if (Message.frame.status === Status.Approved)
                    {
                        view.state = SessionState.Approved;
                        view.proof = null;
                        Link.heartbeatAt = this.clock.Now();
                    }
                    else if (Message.frame.status === Status.Paused)
                    {
                        view.paused = true;
                    }
                    else if (Message.frame.status === Status.Resumed)
                    {
                        view.paused = false;
                    }
                }

                this.SendPhone(Link, Message.frame);
                return;
            case "sync":
                this.ApplyPatch(view, Message);
                return;
            case "chunk_ack":
            {
                const upload: Upload | undefined = Link.upload;
                if (upload !== undefined && upload.id === Message.upload && Message.index < upload.next)
                {
                    upload.acked = Math.max(upload.acked, Message.index + 1);
                    upload.lastAt = this.clock.Now();
                    this.SendPhone(Link, { type: "upload_progress", upload: upload.id, received: upload.acked, chunks: upload.chunks });
                }

                return;
            }
            case "upload_result":
                if (Link.upload?.id === Message.upload)
                {
                    Link.upload = undefined;
                }

                this.SendPhone(Link, {
                    type: "upload_result",
                    upload: Message.upload,
                    ok: Message.ok,
                    reason: Message.reason,
                    attemptsLeft: Message.attemptsLeft,
                    by: "bds"
                });
                return;
            case "resync":
                this.SendPhone(Link, { type: "resync", ackedSeq: view.ackedSeq });
                return;
            case "end":
                return this.EndPhone(Link, Message.reason);
            default:
                return;
        }
    }

    private EndPhone(Link: PhoneLink, Reason: TerminationReason): void
    {
        if (Link.closed)
        {
            return;
        }

        Link.upload = undefined;
        if (Link.view !== undefined)
        {
            Link.view.state = SessionState.Terminal;
        }

        this.SendPhone(Link, { type: "status", status: Status.Terminated, reason: Reason });
        this.CloseLink(Link, CloseCode.Terminated, Reason);
    }

    private async PhoneAbuse(Link: PhoneLink, Code: ErrorCode, Seq?: number): Promise<void>
    {
        const wrongKind: boolean = Code === ErrorCode.WrongKind;
        if (wrongKind)
        {
            Link.wrongKind++;
        }
        else
        {
            Link.malformed++;
        }

        this.SendPhone(Link, { type: "error", code: Code, seq: Seq });
        const count: number = wrongKind ? Link.wrongKind : Link.malformed;
        if (count < Limit.AbuseFrames)
        {
            return;
        }

        if (Link.view !== undefined && Link.view.state !== SessionState.Terminal)
        {
            const reason: TerminationReason = wrongKind ? TerminationReason.WrongKindFrames : TerminationReason.MalformedFrames;
            const result = await this.store.Terminate(Link.view.id, reason, this.clock.Now(), undefined, Link.lease);
            if (result?.terminated === true)
            {
                return await this.Finish({ sessionId: Link.view.id, reason: result.reason }, Link.view);
            }
        }

        this.CloseLink(Link, CloseCode.Protocol, Code);
    }

    private async PhoneGone(Link: PhoneLink, Closed: boolean): Promise<void>
    {
        if (Link.closed && !this.phoneLinks.has(Link))
        {
            return;
        }

        const superseded: boolean = Link.superseded;
        const view: View | undefined = Link.view;
        this.DropLink(Link);
        if (view === undefined || superseded || view.state === SessionState.Terminal)
        {
            return;
        }

        try
        {
            const now: number = this.clock.Now();
            const result = await this.store.PhoneDisconnected(view.id, Link.lease, Closed, now);
            if (result.status === "terminated" && result.ended !== undefined)
            {
                return await this.Finish(result.ended, view);
            }

            if (result.status === "ok" && Closed && view.state === SessionState.Approved)
            {
                view.version = result.version ?? view.version;
                await this.MutateIdle(view, (Idle, Now) => Close(Idle, Now));
            }
        }
        catch
        {
            this.Fault("phone_disconnect");
        }
    }

    // -----------------------------------------------------------------------------------------------
    // Shared
    // -----------------------------------------------------------------------------------------------

    private Owned(Link: BdsLink, Session: string): View | undefined
    {
        const view: View | undefined = Link.sessions.get(Session);
        if (view === undefined || view.state === SessionState.Terminal)
        {
            this.SendBds(Link, { type: "error", code: ErrorCode.NotFound, session: Session });
            return undefined;
        }

        return view;
    }

    private async Terminate(View: View, Reason: TerminationReason): Promise<void>
    {
        const result = await this.store.Terminate(View.id, Reason, this.clock.Now());
        if (result?.terminated === true)
        {
            await this.Finish({ sessionId: View.id, reason: result.reason }, View);
        }
    }

    /**
     * Completes a termination that Postgres recorded: logs it once and tells both endpoints' workers,
     * which send the final status frame and close the phone socket.
     */
    private async Finish(Ended: Ended, Known?: View): Promise<void>
    {
        let connectionId: string | undefined = Known?.connectionId;
        let kind: SessionKind | undefined = Known?.kind;
        let createdAt: number | undefined = Known?.createdAt;
        let approvedAt: number | undefined = Known?.approvedAt;
        if (connectionId === undefined)
        {
            const [ row ] = await this.store.SessionStates([ Ended.sessionId ]);
            connectionId = row?.connectionId;
            kind = row?.kind;
            createdAt = row?.createdAt;
            approvedAt = row?.approvedAt ?? undefined;
        }

        const now: number = this.clock.Now();
        this.logger.Log("session_ended", {
            reason: Ended.reason,
            kind,
            ms: createdAt === undefined ? undefined : now - createdAt,
            approvedMs: approvedAt === undefined ? undefined : now - approvedAt
        });
        const message: BusMessage = { k: "end", session: Ended.sessionId, reason: Ended.reason };
        await this.bus.Publish(PhoneTopic(Ended.sessionId), message);
        if (connectionId !== undefined)
        {
            await this.bus.Publish(BdsTopic(connectionId), message);
        }
    }

    /** Applies an idle-budget change with optimistic concurrency, then shares it with both workers. */
    private async MutateIdle(View: View, Change: (Idle: IdleState, Now: number) => IdleState, AckedSeq?: number): Promise<boolean>
    {
        for (let Attempt = 0; Attempt < 5; Attempt++)
        {
            if (View.idle === undefined || View.state !== SessionState.Approved)
            {
                await this.Reload(View);
                if (View.idle === undefined || View.state !== SessionState.Approved)
                {
                    return false;
                }
            }

            const now: number = this.clock.Now();
            const next: IdleState = Change(View.idle, now);
            const deadline: number | undefined = View.paused ? undefined : Deadline(next);
            const version: number | undefined = await this.store.UpdateIdle(View.id, View.version, next, deadline, AckedSeq);
            if (version === undefined)
            {
                await this.Reload(View);
                continue;
            }

            View.idle = next;
            View.idleDeadline = deadline;
            View.version = version;
            View.validatedAt = now;
            if (AckedSeq !== undefined)
            {
                View.ackedSeq = Math.max(View.ackedSeq, AckedSeq);
            }

            await this.PublishSync(View);
            return true;
        }

        return false;
    }

    private async CountActivity(View: View): Promise<void>
    {
        const now: number = this.clock.Now();
        if (now - View.lastActivity < this.limits.ActivityThrottleMs)
        {
            return;
        }

        View.lastActivity = now;
        await this.MutateIdle(View, (Idle, Now) => RecordInput(Idle, Now));
        await this.bus.Publish(BdsTopic(View.connectionId), {
            k: "bds",
            session: View.id,
            frame: { type: "status", session: View.id, status: Status.Activity }
        });
    }

    private async PublishSync(View: View): Promise<void>
    {
        const message: BusMessage = { k: "sync", session: View.id, ...Patch(View) };
        await this.bus.Publish(PhoneTopic(View.id), message);
        await this.bus.Publish(BdsTopic(View.connectionId), message);
    }

    private ApplyPatch(View: View, Patch: ViewPatch): void
    {
        if (Patch.version <= View.version)
        {
            return;
        }

        View.version = Patch.version;
        View.state = Patch.state;
        View.paused = Patch.paused;
        View.idle = ParseIdle(Patch.idle);
        View.idleDeadline = Patch.idleDeadline ?? undefined;
        View.graceDeadline = Patch.graceDeadline ?? undefined;
        View.ackedSeq = Math.max(View.ackedSeq, Patch.ackedSeq);
        View.validatedAt = this.clock.Now();
    }

    private async Reload(View: View): Promise<void>
    {
        const [ row ] = await this.store.SessionStates([ View.id ]);
        if (row === undefined)
        {
            View.state = SessionState.Terminal;
            return;
        }

        this.ApplyRow(View, row);
    }

    private ApplyRow(View: View, Row: SessionRow): void
    {
        View.version = Row.version;
        View.state = Row.state;
        View.paused = Row.paused;
        View.proof = Row.proof;
        View.idle = ParseIdle(Row.idle);
        View.idleDeadline = Row.idleDeadline ?? undefined;
        View.graceDeadline = Row.graceDeadline ?? undefined;
        View.approvedAt = Row.approvedAt ?? undefined;
        View.ackedSeq = Math.max(View.ackedSeq, Row.ackedSeq);
        View.validatedAt = this.clock.Now();
    }

    /**
     * Charges application bytes to the session's BDS IP and IP/add-on quotas, reserving blocks from the
     * shared Postgres counters so that every worker together stays within the limits.
     */
    private async Charge(View: View, Bytes: number): Promise<boolean>
    {
        const now: number = this.clock.Now();
        const window: number = Math.floor(now / this.limits.QuotaWindowMs) * this.limits.QuotaWindowMs;
        const key: string = `${View.ip}|${View.addonId}`;
        let reservation: Reservation | undefined = this.reservations.get(key);
        if (reservation === undefined || reservation.window !== window)
        {
            reservation = { window, left: 0 };
            this.reservations.set(key, reservation);
        }

        if (reservation.left >= Bytes)
        {
            reservation.left -= Bytes;
            return true;
        }

        const keys: string[] = [ `ip:${View.ip}`, `addon:${key}` ];
        const limits: number[] = [ this.limits.IpQuotaBytes, this.limits.AddonQuotaBytes ];
        const block: number = Math.max(Bytes - reservation.left, this.limits.QuotaReservationBytes);
        if (await this.store.ConsumeQuota(keys, limits, block, window))
        {
            reservation.left += block - Bytes;
            return true;
        }

        const exact: number = Bytes - reservation.left;
        if (exact < block && await this.store.ConsumeQuota(keys, limits, exact, window))
        {
            reservation.left = 0;
            return true;
        }

        return false;
    }

    private async Guess(Ip: Address): Promise<boolean>
    {
        const now: number = this.clock.Now();
        const window: number = Math.floor(now / 60_000) * 60_000;
        return await this.store.ConsumeGuess(
            [ `guess:${Ip.key}`, "guess:*" ],
            [ this.limits.PhoneGuessesPerMinute, this.limits.ProjectGuessesPerMinute ],
            window);
    }

    private async CodeDigest(Code: string): Promise<string>
    {
        return await this.digester.Keyed("code", Code);
    }

    private async Guarded(Work: () => Promise<HttpResult>): Promise<HttpResult>
    {
        this.pending++;
        try
        {
            return await Work();
        }
        catch
        {
            this.Fault("http");
            return { status: 503, body: { error: ErrorCode.Unavailable } };
        }
        finally
        {
            this.pending--;
        }
    }

    private SendBds(Link: BdsLink, Out: Frame): void
    {
        if (Link.closed)
        {
            return;
        }

        const text: string = JSON.stringify(Out);
        if (EncodedSize(text) > Limit.BdsMessageMaxBytes)
        {
            this.Fault("bds_oversize");
            return;
        }

        try
        {
            Link.socket.Send(text);
        }
        catch
        {
            this.Fault("bds_send");
        }
    }

    private SendPhone(Link: PhoneLink, Out: Frame): void
    {
        if (Link.closed)
        {
            return;
        }

        try
        {
            Link.socket.Send(JSON.stringify(Out));
        }
        catch
        {
            this.Fault("phone_send");
        }
    }

    private Supersede(Link: BdsLink | PhoneLink): void
    {
        Link.superseded = true;
        this.CloseLink(Link, CloseCode.LeaseSuperseded, "lease_superseded");
    }

    private CloseLink(Link: BdsLink | PhoneLink, Code: number, Reason: string): void
    {
        if (Link.closed)
        {
            return;
        }

        this.DropLink(Link);
        try
        {
            Link.socket.Close(Code, Reason);
        }
        catch
        {
            this.Fault("close");
        }
    }

    private DropLink(Link: BdsLink | PhoneLink): void
    {
        Link.closed = true;
        Link.unsubscribe?.();
        Link.unsubscribe = undefined;
        if (Link.side === "bds")
        {
            this.bdsLinks.delete(Link);
            if (Link.id !== undefined && this.bdsById.get(Link.id) === Link)
            {
                this.bdsById.delete(Link.id);
            }
        }
        else
        {
            this.phoneLinks.delete(Link);
            if (Link.view !== undefined && this.phoneBySession.get(Link.view.id) === Link)
            {
                this.phoneBySession.delete(Link.view.id);
            }
        }
    }

    private Enqueue(Link: Link, Work: () => Promise<void> | void): void
    {
        this.pending++;
        Link.queue = Link.queue
            .then(Work)
            .catch(() => this.Fault("queue"))
            .finally(() =>
            {
                this.pending--;
            });
    }

    private Fault(Code: string): void
    {
        this.logger.Log("fault", { code: Code });
    }

    // -----------------------------------------------------------------------------------------------
    // Timers
    // -----------------------------------------------------------------------------------------------

    private async RunTick(): Promise<void>
    {
        const now: number = this.clock.Now();
        for (const link of this.phoneLinks)
        {
            this.Enqueue(link, () => this.PhoneTimers(link));
        }

        for (const link of this.bdsLinks)
        {
            this.Enqueue(link, () =>
            {
                for (const view of link.sessions.values())
                {
                    this.Countdown(view, (Out) => this.SendBds(link, { ...Out, session: view.id }));
                }
            });
        }

        if (now - this.lastTouch >= this.limits.TouchIntervalMs)
        {
            this.lastTouch = now;
            const connections: string[] = [ ...this.bdsLinks ].filter((Link) => Link.id !== undefined && !Link.closed).map((Link) => Link.lease);
            const phones: string[] = [ ...this.phoneLinks ].filter((Link) => Link.view !== undefined && !Link.closed).map((Link) => Link.lease);
            if (connections.length + phones.length > 0)
            {
                await this.store.Touch(connections, phones, now);
            }
        }

        if (now - this.lastRevalidate >= this.limits.RevalidateIntervalMs)
        {
            this.lastRevalidate = now;
            await this.Revalidate();
        }

        if (now - this.lastSweep >= this.limits.SweepIntervalMs)
        {
            this.lastSweep = now;
            for (const ended of await this.store.Sweep(now, 200))
            {
                await this.Finish(ended);
            }
        }

        if (now - this.lastCleanup >= this.limits.CleanupIntervalMs)
        {
            this.lastCleanup = now;
            await this.store.Cleanup(now, this.limits.QuotaWindowMs, this.limits.RetentionMs);
        }
    }

    private async PhoneTimers(Link: PhoneLink): Promise<void>
    {
        const view: View | undefined = Link.view;
        if (Link.closed || view === undefined)
        {
            return;
        }

        const now: number = this.clock.Now();
        if (view.state === SessionState.Approved && !view.paused && view.idle?.mode === "visible"
            && now - Link.heartbeatAt > Limit.HeartbeatTimeoutMs)
        {
            const last: number = Link.heartbeatAt;
            await this.MutateIdle(view, (Idle, Now) => MissedHeartbeats(Idle, Math.max(last, Idle.at), Now));
        }

        this.Countdown(view, (Out) => this.SendPhone(Link, Out));
        const upload: Upload | undefined = Link.upload;
        if (upload !== undefined)
        {
            if (now - upload.startedAt > Limit.UploadTotalMs)
            {
                await this.RejectUpload(Link, view, UploadRejection.RelayTooSlow, true);
            }
            else if (upload.next < upload.chunks && now - upload.lastAt > Limit.UploadStallMs)
            {
                await this.RejectUpload(Link, view, UploadRejection.RelayStalled, true);
            }
        }
    }

    /** Sends countdown warnings for the last 30 seconds of the idle budget and the reconnect grace. */
    private Countdown(View: View, Send: (Out: Frame) => void): void
    {
        if (View.state !== SessionState.Approved)
        {
            return;
        }

        const now: number = this.clock.Now();
        const timers: [ CountdownTimer, number | undefined ][] = [
            [ CountdownTimer.Idle, View.paused ? undefined : View.idleDeadline ],
            [ CountdownTimer.Grace, View.paused ? View.graceDeadline : undefined ]
        ];
        for (const [ timer, deadline ] of timers)
        {
            const remaining: number | undefined = deadline === undefined ? undefined : deadline - now;
            const last: number | undefined = View.countdown.get(timer);
            if (remaining !== undefined && remaining > 0 && remaining <= Limit.CountdownMs)
            {
                const bucket: number = Math.ceil(remaining / 5_000);
                if (bucket !== last)
                {
                    View.countdown.set(timer, bucket);
                    Send({ type: "status", status: Status.Countdown, timer, remainingMs: remaining });
                }
            }
            else if (last !== undefined)
            {
                View.countdown.delete(timer);
                Send({ type: "status", status: Status.Countdown, timer, remainingMs: null });
            }
        }
    }

    /**
     * Checks every session and connection this worker serves against Postgres. Sessions that ended
     * elsewhere (an operator revocation, another worker's sweep) get their final status here; sockets
     * whose lease moved elsewhere close; views refresh, keeping forwarding fail-closed when stale.
     */
    private async Revalidate(): Promise<void>
    {
        const ids: Set<string> = new Set();
        for (const link of this.phoneLinks)
        {
            if (link.view !== undefined)
            {
                ids.add(link.view.id);
            }
        }

        for (const link of this.bdsLinks)
        {
            for (const id of link.sessions.keys())
            {
                ids.add(id);
            }
        }

        const rows: Map<string, SessionRow> = new Map((await this.store.SessionStates([ ...ids ])).map((Row) => [ Row.id, Row ]));
        const connections = await this.store.ConnectionStates([ ...this.bdsLinks ].flatMap((Link) => Link.id === undefined ? [] : [ Link.id ]));
        const byConnection = new Map(connections.map((Row) => [ Row.id, Row ]));
        for (const link of [ ...this.phoneLinks ])
        {
            this.Enqueue(link, () =>
            {
                const view: View | undefined = link.view;
                if (link.closed || view === undefined)
                {
                    return;
                }

                const row: SessionRow | undefined = rows.get(view.id);
                if (row === undefined || row.state === SessionState.Terminal)
                {
                    return this.EndPhone(link, row?.terminalReason ?? TerminationReason.OperatorRevoked);
                }

                if (row.phoneLease !== link.lease)
                {
                    return this.Supersede(link);
                }

                this.ApplyRow(view, row);
            });
        }

        for (const link of [ ...this.bdsLinks ])
        {
            this.Enqueue(link, () =>
            {
                if (link.closed || link.id === undefined)
                {
                    return;
                }

                for (const view of [ ...link.sessions.values() ])
                {
                    const row: SessionRow | undefined = rows.get(view.id);
                    if (row === undefined || row.state === SessionState.Terminal)
                    {
                        this.EndBdsSession(link, view.id, row?.terminalReason ?? TerminationReason.OperatorRevoked);
                    }
                    else
                    {
                        this.ApplyRow(view, row);
                    }
                }

                const connection = byConnection.get(link.id);
                if (connection === undefined || connection.ended)
                {
                    this.SendBds(link, { type: "error", code: ErrorCode.AdmissionClosed });
                    this.CloseLink(link, CloseCode.Unavailable, ErrorCode.AdmissionClosed);
                }
                else if (connection.lease !== link.lease)
                {
                    this.Supersede(link);
                }
            });
        }
    }
}
