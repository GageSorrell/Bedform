/**
 * Phone input sessions on BDS: the shared lifecycle, status and single termination path, the in-game
 * conditions that end a session (leaving, AFK, distance, death, teardown), live keyboard dispatch and
 * image reassembly, verification and exactly-once delivery.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Session
 *
 * @file      Session.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Types from "./Types.js";
import {
    type BdsFrame,
    BdsTerminationReasons,
    CanonicalAddonId,
    ChunkCount,
    ChunkSize,
    EffectiveTiming,
    ImageMediaType,
    IsAllowedKey,
    Limit,
    ProtocolVersion,
    type RelayToBds,
    SanitizeDisplayText,
    SessionKind,
    Status,
    TerminationReason,
    type Timing,
    type TimingName,
    UploadRejection
} from "./Protocol.generated.js";
import type { NativePlayer, Point } from "./Services.js";
import { Decode } from "../RasterSource.js";
import { Sha256 } from "./Sha256.js";

/**
 * How often in-game conditions are sampled.
 *
 * @category Constant
 * @since 1.0.0
 */
export const SampleIntervalMs = 500;

/**
 * Countdown warnings start this long before a timer ends.
 *
 * @category Constant
 * @since 1.0.0
 */
export const WarningMs = 30_000;

/**
 * Movement below these thresholds between samples is jitter, not activity.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ActivityThreshold = Object.freeze({
    /** Blocks moved. */
    Distance: 0.15,
    /** Movement input magnitude. */
    Input: 0.1,
    /** Degrees turned. */
    Rotation: 3
} as const);

/**
 * Defaults of BDS-side termination settings, in milliseconds.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Defaults = Object.freeze({
    AfkTimeoutMs: 300_000
} as const);

/**
 * The parts of a relay connection a session uses.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Link
{
    readonly Open: (session: Session, frame: BdsFrame.Open) => void;
    readonly Send: (frame: BdsFrame) => void;
    readonly Detach: (session: Session) => void;
}

/**
 * The parts of the runtime a session uses.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Context
{
    readonly Now: () => number;
    readonly Schedule: (delayMs: number, callback: () => void) => () => void;
    readonly Link: (addonId: string, displayName: string) => Link;
    readonly Released: (session: Session) => void;
}

const Expired: ReadonlySet<TerminationReason> = new Set<TerminationReason>([
    TerminationReason.ProofTimeout,
    TerminationReason.CodeExpiredNeverOpened,
    TerminationReason.CodeExpiredUnclaimed,
    TerminationReason.IdleTimeout,
    TerminationReason.LifetimeReached,
    TerminationReason.ReconnectGraceExpired,
    TerminationReason.PlayerAfk
]);

const Rejected: ReadonlySet<TerminationReason> = new Set<TerminationReason>([
    TerminationReason.ProofRejected,
    TerminationReason.AcknowledgementDeclined,
    TerminationReason.SecondPhoneClaim,
    TerminationReason.UploadRejections,
    TerminationReason.WrongKindFrames,
    TerminationReason.MalformedFrames,
    TerminationReason.QuotaExhausted,
    TerminationReason.OperatorRevoked,
    TerminationReason.AdmissionDisabled
]);

/**
 * The terminal state that reports a termination reason.
 *
 * @category Getter
 * @since 1.0.0
 */
export function TerminalState(Reason: TerminationReason): Types.PhoneInputState
{
    if (Reason === TerminationReason.ImageReceived)
    {
        return "received";
    }

    if (Expired.has(Reason))
    {
        return "expired";
    }

    return Rejected.has(Reason) ? "rejected" : "closed";
}

/**
 * How a termination reaches the relay: as a `terminate` frame, as a `player_left` frame from which the
 * relay derives the reason, or not at all because the relay reported it.
 *
 * @category Model
 * @since 1.0.0
 */
export type Notify = "terminate" | "player_left" | "none";

/**
 * Converts optional seconds to whole milliseconds.
 *
 * @category Parsing
 * @since 1.0.0
 */
function Milliseconds(Seconds: number | undefined): number | undefined
{
    return Seconds === undefined ? undefined : Math.round(Seconds * 1_000);
}

/**
 * Validates termination settings and returns the effective relay timing they request.
 *
 * @throws { RangeError } If a duration is negative, not finite, or below one second where 0 is not
 * allowed, or if an anchor distance is not positive.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function RequestedTiming(Settings: Types.Termination | undefined): Timing
{
    const requested: Partial<Record<TimingName, number>> = {};
    const assign = (Name: TimingName, Seconds: number | undefined): void =>
    {
        const value: number | undefined = Milliseconds(Seconds);
        if (value !== undefined)
        {
            requested[Name] = value;
        }
    };

    assign("disconnectGraceMs", Settings?.DisconnectGrace);
    assign("lifetimeMs", Settings?.MaxLifetime);
    assign("idleInitialMs", Settings?.IdleBudget?.Initial);
    assign("idleMaxMs", Settings?.IdleBudget?.Max);
    const timing: Timing | undefined = EffectiveTiming(requested);
    if (timing === undefined)
    {
        throw new RangeError("Phone input durations must be finite, non-negative and at least one second, " +
            "except DisconnectGrace, which may be 0.");
    }

    const afk: number | undefined = Settings?.AfkTimeout;
    if (afk !== undefined && !(Number.isFinite(afk) && afk >= 1))
    {
        throw new RangeError("AfkTimeout must be at least one second.");
    }

    const anchor: Types.Termination.Anchor | undefined = Settings?.Anchor;
    if (anchor !== undefined)
    {
        if (!(Number.isFinite(anchor.MaxDistance) && anchor.MaxDistance > 0))
        {
            throw new RangeError("Anchor MaxDistance must be a positive number of blocks.");
        }

        const grace: number | undefined = anchor.DistanceGrace;
        if (grace !== undefined && !(Number.isFinite(grace) && grace >= 0))
        {
            throw new RangeError("Anchor DistanceGrace must be a non-negative number of seconds.");
        }
    }

    return timing;
}

/**
 * A short random reference that matches an `open` frame with its answer.
 *
 * @category Constructor
 * @since 1.0.0
 */
function RandomRef(): string
{
    let result: string = "";
    for (let index: number = 0; index < 16; index++)
    {
        result += Math.floor(Math.random() * 36).toString(36);
    }

    return result;
}

/**
 * Calls an add-on callback, reporting rather than propagating its errors.
 *
 * @category Utility
 * @since 1.0.0
 */
function Invoke<Argument>(Callback: ((value: Argument) => void) | undefined, Value: Argument): void
{
    try
    {
        Callback?.(Value);
    }
    catch (error: unknown)
    {
        console.warn(`[bedform] A phone input callback threw: ${ String(error) }`);
    }
}

/**
 * A countdown deadline on the runtime clock.
 *
 * @category Model
 * @since 1.0.0
 */
interface Deadline
{
    readonly EndsAt: number;
}

/**
 * The shared lifecycle of a phone input session of either kind.
 *
 * @category Model
 * @since 1.0.0
 */
export abstract class Session
{
    public readonly Ref: string = RandomRef();

    public readonly AddonId: string;

    public readonly DisplayName: string;

    public readonly PlayerId: string;

    public readonly Requested: Timing;

    public Id: string | undefined;

    public Timing: Timing | undefined;

    public Player: NativePlayer | undefined;

    protected readonly Context: Context;

    protected readonly Options: Types.PhoneInputOptions;

    private readonly Link: Link;

    private readonly Listeners: Set<(status: Types.PhoneInputStatus) => void> = new Set();

    private readonly Countdowns: Map<Types.CountdownKind, Deadline> = new Map();

    private CurrentStatus: Types.PhoneInputStatus = Object.freeze({ State: "connecting" as const });

    private Phase: "opening" | "waiting" | "claimed" | "approved" = "opening";

    private Code: string | undefined;

    private Url: string | undefined;

    private Proof: string | undefined;

    private Reason: TerminationReason | undefined;

    private PlayerAway: boolean = false;

    private OutOfAreaSince: number | undefined;

    private LastWarningSent: number | undefined;

    private LastActivity: number;

    private LastPosition: Point | undefined;

    private LastRotation: { x: number;
        y: number } | undefined;

    private LastActionBar: number = 0;

    private PromptMounts: number = 0;

    private StopSampling: (() => void) | undefined;

    private StopGraceFallback: (() => void) | undefined;

    /**
     * Validates shared options and registers the session; Start opens it.
     *
     * @throws { TypeError } If the add-on ID or display name is invalid.
     *
     * @category Constructor
     * @since 1.0.0
     */
    protected constructor(Context: Context, Options: Types.PhoneInputOptions)
    {
        const addonId: string | undefined = CanonicalAddonId(Options.AddonId);
        if (addonId === undefined)
        {
            throw new TypeError("AddonId must be 1 to 64 characters: a letter or digit, " +
                "then letters, digits, " +
                "'_', '.', ':' or '-'.");
        }

        const displayName: string | undefined =
            SanitizeDisplayText(Options.DisplayName, Limit.AddonNameMaxLength);
        if (displayName === undefined)
        {
            throw new TypeError(`DisplayName must be 1 to ${ Limit.AddonNameMaxLength } visible characters.`);
        }

        this.Context = Context;
        this.Options = Options;
        this.AddonId = addonId;
        this.DisplayName = displayName;
        this.Player = Options.Player;
        this.PlayerId = Options.Player.id;
        this.Requested = RequestedTiming(Options.Termination);
        this.LastActivity = Context.Now();
        this.Link = Context.Link(addonId, displayName);
    }

    /**
     * Whether this is a live keyboard session or an image request, fixed when it opens.
     *
     * @category Getter
     * @since 1.0.0
     */
    public abstract get Kind(): SessionKind;

    /**
     * The latest status snapshot.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Status(): Types.PhoneInputStatus
    {
        return this.CurrentStatus;
    }

    /**
     * True once the session has ended.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Ended(): boolean
    {
        return this.Reason !== undefined;
    }

    /**
     * The termination reason, once ended.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get EndReason(): TerminationReason | undefined
    {
        return this.Reason;
    }

    /**
     * Sends the `open` frame and starts sampling in-game conditions.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public Start(): void
    {
        this.Link.Open(this, this.OpenFrame());
        this.ScheduleSample();
        this.Publish();
    }

    /**
     * Adds a status listener; the returned function removes it.
     *
     * @category Subscription
     * @since 1.0.0
     */
    public Subscribe(Listener: (status: Types.PhoneInputStatus) => void): () => void
    {
        this.Listeners.add(Listener);
        return (): void =>
        {
            this.Listeners.delete(Listener);
        };
    }

    /**
     * The owning player approved the proof in the panel.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public Approve(): void
    {
        if (!this.Ended && this.Phase === "claimed" && this.Id !== undefined)
        {
            this.Link.Send({
                session: this.Id,
                type: "approve"
            });
            this.Touch();
        }
    }

    /**
     * Ends the session from BDS, sending the reason to the relay.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public End(Reason: TerminationReason): void
    {
        this.Terminate(Reason, "terminate");
    }

    /**
     * Records that a prompt for this session mounted.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public PromptMounted(): void
    {
        this.PromptMounts++;
    }

    /**
     * Records that a prompt unmounted. Disposing the last prompt ends the session, unless the player
     * has left the game, whose spatial view is torn down with them.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public PromptUnmounted(): void
    {
        this.PromptMounts = Math.max(0, this.PromptMounts - 1);
        if (this.PromptMounts === 0 && !this.PlayerAway && this.Player?.isValid !== false)
        {
            this.End(TerminationReason.PromptDisposed);
        }
    }

    /**
     * Handles the relay's answer to `open`.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public Opened(Frame: RelayToBds.Opened): void
    {
        this.Id = Frame.session;
        this.Code = Frame.code;
        this.Url = Frame.url;
        this.Timing = Object.freeze({ ...Frame.timing });
        if (this.Ended)
        {
            const reason: TerminationReason = this.Reason!;
            this.Link.Send({
                reason: BdsTerminationReasons.has(reason) ? reason : TerminationReason.SessionDisposed,
                session: Frame.session,
                type: "terminate"
            });
            this.Link.Detach(this);
            return;
        }

        this.Phase = "waiting";
        if (this.PlayerAway)
        {
            this.Link.Send({
                session: Frame.session,
                type: "player_left"
            });
        }

        this.Publish();
    }

    /**
     * Handles a relay refusal to open the session.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public OpenFailed(Frame: RelayToBds.OpenFailed): void
    {
        const reason: TerminationReason =
            Frame.code === "admission_closed" ? TerminationReason.AdmissionDisabled :
                [ "rate_limited", "capacity", "connection_limit", "session_limit" ].includes(Frame.code) ?
                    TerminationReason.QuotaExhausted : TerminationReason.BdsConnectionLost;
        this.Terminate(reason, "none");
    }

    /**
     * Handles a relay status frame.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public OnStatus(Frame: RelayToBds.SessionStatus): void
    {
        if (this.Ended)
        {
            return;
        }

        switch (Frame.status)
        {
            case Status.Claimed:
                this.Phase = "claimed";
                this.Proof = Frame.proof;
                break;
            case Status.Approved:
                this.Phase = "approved";
                this.Proof = undefined;
                this.Touch();
                break;
            case Status.Paused:
                this.PlayerAway = true;
                break;
            case Status.Resumed:
                this.PlayerAway = false;
                break;
            case Status.Countdown:
            {
                const kind: Types.CountdownKind = Frame.timer === "grace" ? "grace" : "idle";
                if (Frame.remainingMs === null || Frame.remainingMs === undefined)
                {
                    this.Countdowns.delete(kind);
                }
                else
                {
                    this.Countdowns.set(kind, { EndsAt: this.Context.Now() + Frame.remainingMs });
                }

                break;
            }

            case Status.Activity:
                this.Touch();
                break;
            case Status.Terminated:
                this.Terminate(Frame.reason ?? TerminationReason.BdsConnectionLost, "none");
                return;
            default:
                return;
        }

        this.Publish();
    }

    /**
     * Applies a resumed connection's view of this session.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public OnResumed(State: RelayToBds.Resumed.Session): void
    {
        if (State.state === "terminal")
        {
            this.Terminate(State.reason ?? TerminationReason.BdsConnectionLost, "none");
            return;
        }

        if (State.state === "claimed" && State.proof)
        {
            this.Phase = "claimed";
            this.Proof = State.proof;
        }
        else if (State.state === "approved")
        {
            this.Phase = "approved";
        }

        this.Publish();
    }

    /**
     * Handles a relay frame that carries input for this session.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public abstract OnInput(Frame: RelayToBds): void;

    /**
     * The owning player left the game.
     *
     * @category Event
     * @since 1.0.0
     */
    public PlayerLeft(): void
    {
        if (this.Ended || this.PlayerAway)
        {
            return;
        }

        this.PlayerAway = true;
        this.Player = undefined;
        if (this.Phase !== "approved")
        {
            this.Terminate(TerminationReason.PlayerLeftBeforeApproval, "player_left");
            return;
        }

        if (this.Id !== undefined)
        {
            this.Link.Send({
                session: this.Id,
                type: "player_left"
            });
        }

        const grace: number = this.Timing?.disconnectGraceMs ?? this.Requested.disconnectGraceMs;
        this.StopGraceFallback = this.Context.Schedule(grace + Limit.ResumeWindowMs, (): void =>
            this.Terminate(TerminationReason.ReconnectGraceExpired, "none"));
        this.Publish();
    }

    /**
     * The owning player spawned for the first time since joining.
     *
     * @category Event
     * @since 1.0.0
     */
    public PlayerRejoined(Player: NativePlayer): void
    {
        if (this.Ended || !this.PlayerAway)
        {
            return;
        }

        this.StopGraceFallback?.();
        this.StopGraceFallback = undefined;
        this.Player = Player;
        this.PlayerAway = false;
        this.LastPosition = undefined;
        this.LastRotation = undefined;
        this.Countdowns.delete("grace");
        this.Touch();
        if (this.Id !== undefined)
        {
            this.Link.Send({
                session: this.Id,
                type: "player_rejoined"
            });
        }

        this.Publish();
    }

    /**
     * The owning player died.
     *
     * @category Event
     * @since 1.0.0
     */
    public PlayerDied(): void
    {
        if (this.Options.Termination?.EndOnDeath === true)
        {
            this.End(TerminationReason.PlayerDied);
        }
    }

    /**
     * The single termination path. The first reason wins; later calls do nothing. Stops every timer,
     * discards partial input, publishes the terminal status, tells the relay when needed and calls the
     * end callback once.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public Terminate(Reason: TerminationReason, How: Notify): void
    {
        if (this.Ended)
        {
            return;
        }

        this.Reason = Reason;
        this.StopSampling?.();
        this.StopSampling = undefined;
        this.StopGraceFallback?.();
        this.StopGraceFallback = undefined;
        this.Countdowns.clear();
        this.Discard();
        if (this.Id !== undefined && How !== "none")
        {
            this.Link.Send(How === "terminate" ? {
                reason: BdsTerminationReasons.has(Reason) ? Reason : TerminationReason.SessionDisposed,
                session: this.Id,
                type: "terminate"
            } : {
                session: this.Id,
                type: "player_left"
            });
        }

        if (this.Id !== undefined || How === "none")
        {
            this.Link.Detach(this);
        }

        this.Context.Released(this);
        this.Publish();
        Invoke(this.Options.OnEnd, Reason);
    }

    /**
     * True when input may be applied now.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected get Accepting(): boolean
    {
        return !this.Ended && this.Phase === "approved" && !this.PlayerAway &&
            this.OutOfAreaSince === undefined;
    }

    /**
     * True while the player is out of the anchor's range.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected get OutOfArea(): boolean
    {
        return this.OutOfAreaSince !== undefined;
    }

    /**
     * Sends a frame for this session if it is open.
     *
     * @category Protocol
     * @since 1.0.0
     */
    protected Send(Frame: BdsFrame): void
    {
        if (!this.Ended)
        {
            this.Link.Send(Frame);
        }
    }

    /**
     * Counts accepted input or in-game activity for the AFK timer.
     *
     * @category Mutation
     * @since 1.0.0
     */
    protected Touch(): void
    {
        this.LastActivity = this.Context.Now();
        if (this.Countdowns.delete("afk"))
        {
            this.Publish();
        }
    }

    /**
     * Republishes the status, notifying listeners when it changed.
     *
     * @category Mutation
     * @since 1.0.0
     */
    protected Publish(): void
    {
        const next: Types.PhoneInputStatus = this.Snapshot();
        const previous: Types.PhoneInputStatus = this.CurrentStatus;
        if (JSON.stringify(next) === JSON.stringify(previous))
        {
            return;
        }

        this.CurrentStatus = next;
        for (const listener of [ ...this.Listeners ])
        {
            Invoke(listener, next);
        }
    }

    /**
     * Kind-specific status fields, such as upload progress.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected abstract Extra(): Partial<Types.PhoneInputStatus>;

    /**
     * Kind-specific `open` fields.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected abstract OpenFields(): Partial<BdsFrame.Open>;

    /**
     * Discards partial input when the session ends.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected abstract Discard(): void;

    /**
     * Applies input held back while the player was out of range.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected abstract BackInRange(): void;

    /**
     * Builds the `open` frame.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private OpenFrame(): BdsFrame.Open
    {
        return {
            kind: this.Kind,
            player: this.PlayerId,
            ref: this.Ref,
            timing: { ...this.Requested },
            type: "open",
            ...this.OpenFields()
        };
    }

    /**
     * Builds the current status snapshot.
     *
     * @category Getter
     * @since 1.0.0
     */
    private Snapshot(): Types.PhoneInputStatus
    {
        const status: Record<string, unknown> = {};
        if (this.Code !== undefined)
        {
            status.Code = this.Code;
            status.Url = this.Url;
        }

        if (this.Ended)
        {
            status.State = TerminalState(this.Reason!);
            status.Reason = this.Reason;
            return Object.freeze(status) as unknown as Types.PhoneInputStatus;
        }

        const extra: Partial<Types.PhoneInputStatus> = this.Extra();
        if (this.Phase === "opening")
        {
            status.State = "connecting";
        }
        else if (this.PlayerAway || this.OutOfAreaSince !== undefined)
        {
            status.State = "paused";
            status.PauseCause = this.PlayerAway ? "player_left" : "out_of_area";
        }
        else if (extra.State !== undefined)
        {
            Object.assign(status, extra);
        }
        else
        {
            status.State = this.Phase;
        }

        if (this.Phase === "claimed" && this.Proof !== undefined)
        {
            status.Proof = this.Proof;
        }

        const now: number = this.Context.Now();
        let urgent: Types.Countdown | undefined;
        for (const [ kind, deadline ] of this.Countdowns)
        {
            const remaining: number = Math.max(0, deadline.EndsAt - now);
            if (urgent === undefined || remaining < urgent.RemainingMs)
            {
                urgent = Object.freeze({
                    Kind: kind,
                    RemainingMs: Math.ceil(remaining / 1_000) * 1_000
                });
            }
        }

        if (urgent !== undefined)
        {
            status.Countdown = urgent;
        }

        return Object.freeze(status) as unknown as Types.PhoneInputStatus;
    }

    /**
     * Schedules the next sample of in-game conditions.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private ScheduleSample(): void
    {
        this.StopSampling = this.Context.Schedule(SampleIntervalMs, (): void =>
        {
            this.StopSampling = undefined;
            if (this.Ended)
            {
                return;
            }

            this.Sample();
            if (!this.Ended)
            {
                this.ScheduleSample();
            }
        });
    }

    /**
     * Samples widget, AFK and distance conditions.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Sample(): void
    {
        if (this.Options.Widget?.Disposed === true)
        {
            this.End(TerminationReason.WidgetRemoved);
            return;
        }

        const player: NativePlayer | undefined = this.Player;
        if (this.PlayerAway || player === undefined || !player.isValid)
        {
            return;
        }

        const now: number = this.Context.Now();
        if (this.Active(player))
        {
            this.Touch();
        }

        const afk: number = Milliseconds(this.Options.Termination?.AfkTimeout) ?? Defaults.AfkTimeoutMs;
        const afkEnds: number = this.LastActivity + afk;
        if (now >= afkEnds)
        {
            this.End(TerminationReason.PlayerAfk);
            return;
        }

        this.Warn("afk", afkEnds, now);
        if (!this.CheckAnchor(player, now))
        {
            return;
        }

        this.ShowActionBar(player, now);
        this.Publish();
    }

    /**
     * Updates a local countdown, which is active during the last {@link WarningMs}.
     *
     * @category Mutation
     * @since 1.0.0
     */
    private Warn(Kind: Types.CountdownKind, EndsAt: number, Now: number): void
    {
        if (EndsAt - Now <= WarningMs)
        {
            this.Countdowns.set(Kind, { EndsAt });
        }
        else
        {
            this.Countdowns.delete(Kind);
        }
    }

    /**
     * True when the player moved, turned or pressed movement input beyond the jitter thresholds since
     * the previous sample.
     *
     * @category Getter
     * @since 1.0.0
     */
    private Active(Player: NativePlayer): boolean
    {
        let active: boolean = false;
        try
        {
            const position: Point = Player.location;
            const rotation: { x: number;
                y: number } = Player.getRotation();
            if (this.LastPosition !== undefined && this.LastRotation !== undefined)
            {
                const last: Point = this.LastPosition;
                const moved: number = Math.hypot(position.x - last.x, position.y - last.y,
                    position.z - last.z);
                const yaw: number = Math.abs(((rotation.y - this.LastRotation.y) % 360 + 540) % 360 - 180);
                const pitch: number = Math.abs(rotation.x - this.LastRotation.x);
                active = moved > ActivityThreshold.Distance ||
                    Math.max(yaw, pitch) > ActivityThreshold.Rotation;
            }

            this.LastPosition = { x: position.x,
                y: position.y,
                z: position.z };
            this.LastRotation = { x: rotation.x,
                y: rotation.y };
            const input: { x: number;
                y: number } | undefined = Player.inputInfo?.getMovementVector();
            if (input !== undefined && Math.hypot(input.x, input.y) > ActivityThreshold.Input)
            {
                active = true;
            }
        }
        catch
        {
            return false;
        }

        return active;
    }

    /**
     * Checks the anchor range and its grace. Returns false when the session ended.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private CheckAnchor(Player: NativePlayer, Now: number): boolean
    {
        const anchor: Types.Termination.Anchor | undefined = this.Options.Termination?.Anchor;
        if (anchor === undefined)
        {
            return true;
        }

        let dimension: string;
        let location: Point;
        if ("Entity" in anchor)
        {
            if (!anchor.Entity.isValid)
            {
                this.End(TerminationReason.AnchorRemoved);
                return false;
            }

            dimension = anchor.Entity.dimension.id;
            location = anchor.Entity.location;
        }
        else
        {
            dimension = anchor.Dimension.id;
            location = anchor.Location;
        }

        const here: Point = Player.location;
        const distance: number = Math.hypot(here.x - location.x, here.y - location.y, here.z - location.z);
        const inRange: boolean = Player.dimension.id === dimension && distance <= anchor.MaxDistance;
        if (inRange)
        {
            if (this.OutOfAreaSince !== undefined)
            {
                this.OutOfAreaSince = undefined;
                this.Countdowns.delete("distance");
                this.SendWarning(null, Now);
                this.BackInRange();
            }

            return true;
        }

        const grace: number = Milliseconds(anchor.DistanceGrace) ?? 0;
        if (grace <= 0)
        {
            this.End(TerminationReason.OutOfArea);
            return false;
        }

        this.OutOfAreaSince ??= Now;
        const endsAt: number = this.OutOfAreaSince + grace;
        if (Now >= endsAt)
        {
            this.End(TerminationReason.OutOfArea);
            return false;
        }

        this.Warn("distance", endsAt, Now);
        this.SendWarning(endsAt - Now, Now);
        return true;
    }

    /**
     * Forwards the out-of-area warning to the page, at most every five seconds while it lasts.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private SendWarning(RemainingMs: number | null, Now: number): void
    {
        if (this.Id === undefined)
        {
            return;
        }

        if (RemainingMs !== null && this.LastWarningSent !== undefined && Now - this.LastWarningSent < 5_000)
        {
            return;
        }

        this.LastWarningSent = RemainingMs === null ? undefined : Now;
        this.Send({
            remainingMs: RemainingMs === null ? null : Math.max(0, Math.round(RemainingMs)),
            session: this.Id,
            type: "warning",
            warning: "out_of_area"
        });
    }

    /**
     * Shows the most urgent countdown on the player's action bar, once per second.
     *
     * @category Presentation
     * @since 1.0.0
     */
    private ShowActionBar(Player: NativePlayer, Now: number): void
    {
        const countdown: Types.Countdown | undefined = this.Snapshot().Countdown;
        if (countdown === undefined || Now - this.LastActionBar < 1_000)
        {
            return;
        }

        this.LastActionBar = Now;
        const cause: Readonly<Record<Types.CountdownKind, string>> = {
            afk: "you seem to be away",
            distance: "you are out of range",
            grace: "you left the game",
            idle: "the phone has been idle"
        };
        try
        {
            Player.onScreenDisplay?.setActionBar(`${ this.DisplayName }: phone input ends in ` +
                `${ Math.ceil(countdown.RemainingMs / 1_000) }s (${ cause[countdown.Kind] })`);
        }
        catch
        {
            // The action bar is a courtesy; the panel shows the same countdown.
        }
    }
}

/**
 * A live keyboard session.
 *
 * @category Model
 * @since 1.0.0
 */
export class KeyboardSession extends Session
{
    private Draft: string;

    private LastSeq: number = 0;

    private Pending: string | undefined;

    /**
     * Validates keyboard options; Start opens the session.
     *
     * @throws { TypeError } If an option is invalid.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Context: Context, private readonly Keyboard: Types.LiveKeyboardOptions)
    {
        super(Context, Keyboard);
        this.Draft = Keyboard.InitialText ?? "";
        if (typeof Keyboard.OnInput !== "function")
        {
            throw new TypeError("OnInput must be a function.");
        }
    }

    /**
     * Always `keyboard`.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Kind(): SessionKind
    {
        return SessionKind.Keyboard;
    }

    /**
     * Applies text snapshots and key actions in order, deduplicating by sequence number and
     * acknowledging every frame.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public OnInput(Frame: RelayToBds): void
    {
        if (this.Ended || this.Id === undefined || (Frame.type !== "text" && Frame.type !== "key"))
        {
            return;
        }

        const duplicate: boolean = Frame.seq <= this.LastSeq;
        this.LastSeq = Math.max(this.LastSeq, Frame.seq);
        if (duplicate || (!this.Accepting && !(Frame.type === "text" && this.OutOfArea)))
        {
            this.Ack(Frame.seq, false);
            return;
        }

        if (Frame.type === "text")
        {
            if (this.OutOfArea)
            {
                this.Pending = Frame.text;
                this.Ack(Frame.seq, false);
                return;
            }

            const changed: boolean = Frame.text !== this.Draft;
            this.Draft = Frame.text;
            this.Ack(Frame.seq, changed);
            if (changed)
            {
                this.Touch();
                Invoke(this.Keyboard.OnInput, Object.freeze({
                    Kind: "text" as const,
                    Text: Frame.text
                }));
            }

            return;
        }

        if (!IsAllowedKey(Frame.key, Frame.ctrl, Frame.alt, this.Keyboard.TerminalControls === true))
        {
            this.Ack(Frame.seq, false);
            return;
        }

        this.Ack(Frame.seq, true);
        this.Touch();
        Invoke(this.Keyboard.OnInput, Object.freeze({
            Alt: Frame.alt,
            Ctrl: Frame.ctrl,
            Key: Frame.key,
            Kind: "key" as const,
            Text: this.Draft
        }));
    }

    /**
     * No kind-specific status.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected Extra(): Partial<Types.PhoneInputStatus>
    {
        return {};
    }

    /**
     * Requests terminal controls when enabled.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected OpenFields(): Partial<BdsFrame.Open>
    {
        return this.Keyboard.TerminalControls === true ? { terminalControls: true } : {};
    }

    /**
     * Drops any held-back snapshot.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected Discard(): void
    {
        this.Pending = undefined;
    }

    /**
     * Applies the latest snapshot that arrived while the player was out of range.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected BackInRange(): void
    {
        const pending: string | undefined = this.Pending;
        this.Pending = undefined;
        if (pending !== undefined && pending !== this.Draft && !this.Ended)
        {
            this.Draft = pending;
            this.Touch();
            Invoke(this.Keyboard.OnInput, Object.freeze({
                Kind: "text" as const,
                Text: pending
            }));
        }
    }

    /**
     * Acknowledges one input frame.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Ack(Seq: number, Changed: boolean): void
    {
        this.Send({
            changed: Changed,
            seq: Seq,
            session: this.Id!,
            type: "ack"
        });
    }
}

/**
 * An upload being reassembled.
 *
 * @category Model
 * @since 1.0.0
 */
interface Upload
{
    readonly Header: RelayToBds.UploadStart;
    readonly Bytes: Uint8Array;
    readonly Digest: Sha256;
    Next: number;
    Verifying: boolean;
}

/**
 * True when a PNG declares animation (an `acTL` chunk before its image data).
 *
 * @category Guard
 * @since 1.0.0
 */
function IsAnimatedPng(Bytes: Uint8Array): boolean
{
    let offset: number = 8;
    while (offset + 8 <= Bytes.length)
    {
        const length: number = (Bytes[offset]! << 24 | Bytes[offset + 1]! << 16 | Bytes[offset + 2]! << 8 |
            Bytes[offset + 3]!) >>> 0;
        const type: string = String.fromCharCode(Bytes[offset + 4]!, Bytes[offset + 5]!, Bytes[offset + 6]!,
            Bytes[offset + 7]!);
        if (type === "acTL")
        {
            return true;
        }

        if (type === "IDAT" || type === "IEND")
        {
            return false;
        }

        offset += 12 + length;
    }

    return false;
}

/**
 * True when the bytes start with the signature of the declared media type.
 *
 * @category Guard
 * @since 1.0.0
 */
function HasSignature(Bytes: Uint8Array, MediaType: string): boolean
{
    if (MediaType === ImageMediaType.Png)
    {
        const signature: Array<number> = [ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ];
        return signature.every((Byte: number, Index: number): boolean =>
            Bytes[Index] === Byte);
    }

    return MediaType === ImageMediaType.Jpeg && Bytes[0] === 0xff && Bytes[1] === 0xd8 && Bytes[2] === 0xff;
}

const Base64Values: Int16Array = ((): Int16Array =>
{
    const table: Int16Array = new Int16Array(128).fill(-1);
    const alphabet: string = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (let index: number = 0; index < alphabet.length; index++)
    {
        table[alphabet.charCodeAt(index)] = index;
    }

    return table;
})();

/**
 * Decodes canonical base64 into a target at an offset. Returns the number of bytes written, or -1 when
 * the text is not canonical base64 or does not fit.
 *
 * @category Decoding
 * @since 1.0.0
 */
export function DecodeBase64Into(Text: string, Target: Uint8Array, Offset: number): number
{
    if (Text.length % 4 !== 0)
    {
        return -1;
    }

    const padding: number = Text.endsWith("==") ? 2 : Text.endsWith("=") ? 1 : 0;
    const length: number = Text.length / 4 * 3 - padding;
    if (Offset + length > Target.length)
    {
        return -1;
    }

    let written: number = 0;
    for (let index: number = 0; index < Text.length; index += 4)
    {
        const values: Array<number> = [];
        for (let part: number = 0; part < 4; part++)
        {
            const code: number = Text.charCodeAt(index + part);
            const last: boolean = index + 4 === Text.length;
            if (code === 61 && last && part >= 4 - padding)
            {
                values.push(0);
                continue;
            }

            const value: number = code < 128 ? Base64Values[code]! : -1;
            if (value < 0)
            {
                return -1;
            }

            values.push(value);
        }

        const triple: number = values[0]! << 18 | values[1]! << 12 | values[2]! << 6 | values[3]!;
        for (let shift: number = 16; shift >= 0 && written < length; shift -= 8)
        {
            Target[Offset + written++] = triple >>> shift & 0xff;
        }
    }

    return written;
}

/**
 * A one-image request.
 *
 * @category Model
 * @since 1.0.0
 */
export class ImageSession extends Session
{
    public readonly MaxEdge: number;

    public readonly Purpose: string | undefined;

    private Current: Upload | undefined;

    private Delivered: boolean = false;

    /**
     * Validates image options; Start opens the request.
     *
     * @throws { TypeError } If OnImage is not a function or Purpose is invalid.
     * @throws { RangeError } If MaxEdge is not an integer from 1 to 2048.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Context: Context, private readonly Image: Types.PhoneImageOptions)
    {
        super(Context, Image);
        if (typeof Image.OnImage !== "function")
        {
            throw new TypeError("OnImage must be a function.");
        }

        const maxEdge: number = Image.MaxEdge ?? Limit.ImageDefaultMaxEdge;
        if (!Number.isSafeInteger(maxEdge) || maxEdge < 1 || maxEdge > Limit.ImageMaxEdge)
        {
            throw new RangeError(`MaxEdge must be an integer from 1 to ${ Limit.ImageMaxEdge }.`);
        }

        this.MaxEdge = maxEdge;
        if (Image.Purpose !== undefined)
        {
            this.Purpose = SanitizeDisplayText(Image.Purpose, Limit.PurposeMaxLength);
            if (this.Purpose === undefined)
            {
                throw new TypeError(`Purpose must be 1 to ${ Limit.PurposeMaxLength } visible characters.`);
            }
        }
    }

    /**
     * Always `image`.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Kind(): SessionKind
    {
        return SessionKind.Image;
    }

    /**
     * Handles upload headers, chunks and relay aborts.
     *
     * @category Protocol
     * @since 1.0.0
     */
    public OnInput(Frame: RelayToBds): void
    {
        if (this.Ended || this.Id === undefined || this.Delivered)
        {
            return;
        }

        switch (Frame.type)
        {
            case "upload_start":
                this.Begin(Frame);
                break;
            case "chunk":
                this.Receive(Frame);
                break;
            case "upload_abort":
                if (this.Current?.Header.upload === Frame.upload && !this.Current.Verifying)
                {
                    this.Current = undefined;
                    this.Publish();
                }

                break;
            default:
                break;
        }
    }

    /**
     * Upload progress while receiving.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected Extra(): Partial<Types.PhoneInputStatus>
    {
        const upload: Upload | undefined = this.Current;
        if (upload === undefined)
        {
            return {};
        }

        return {
            Progress: Object.freeze({
                Received: upload.Next,
                Total: upload.Header.chunks
            }),
            State: "receiving"
        };
    }

    /**
     * Sends the image limits and purpose.
     *
     * @category Getter
     * @since 1.0.0
     */
    protected OpenFields(): Partial<BdsFrame.Open>
    {
        return {
            image: {
                maxBytes: Limit.ImageMaxBytes,
                maxEdge: this.MaxEdge,
                ...this.Purpose === undefined ? {} : { purpose: this.Purpose }
            }
        };
    }

    /**
     * Discards partial chunks.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected Discard(): void
    {
        this.Current = undefined;
    }

    /**
     * Nothing is held back for images; the relay keeps the upload going.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    protected BackInRange(): void
    {
        // Image chunks keep arriving while out of range and are verified as usual.
    }

    /**
     * Starts reassembling an upload after checking its header against this request's limits. A new
     * header replaces any partial upload.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Begin(Header: RelayToBds.UploadStart): void
    {
        if (this.Current?.Verifying === true)
        {
            return;
        }

        this.Current = undefined;
        const chunksMatch: boolean = Header.chunks === ChunkCount(Header.byteLength, Header.chunkBytes);
        if (Header.byteLength > Limit.ImageMaxBytes || Math.max(Header.width, Header.height) > this.MaxEdge)
        {
            this.Result(Header.upload, UploadRejection.TooLarge);
            return;
        }

        if (!chunksMatch)
        {
            this.Result(Header.upload, UploadRejection.LengthMismatch);
            return;
        }

        this.Current = {
            Bytes: new Uint8Array(Header.byteLength),
            Digest: new Sha256(),
            Header,
            Next: 0,
            Verifying: false
        };
        this.Touch();
        this.Publish();
    }

    /**
     * Adds one in-order chunk, hashing it as it arrives, and verifies the image after the last one.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Receive(Frame: RelayToBds.Chunk): void
    {
        const upload: Upload | undefined = this.Current;
        if (upload === undefined || upload.Header.upload !== Frame.upload || upload.Verifying)
        {
            return;
        }

        const header: RelayToBds.UploadStart = upload.Header;
        if (Frame.index !== upload.Next)
        {
            this.Fail(UploadRejection.Internal);
            return;
        }

        const offset: number = Frame.index * header.chunkBytes;
        const expected: number = ChunkSize(header.byteLength, header.chunkBytes, Frame.index);
        const written: number = DecodeBase64Into(Frame.data, upload.Bytes, offset);
        if (written !== expected)
        {
            this.Fail(UploadRejection.LengthMismatch);
            return;
        }

        upload.Digest.Update(upload.Bytes.subarray(offset, offset + written));
        upload.Next++;
        this.Send({
            index: Frame.index,
            session: this.Id!,
            type: "chunk_ack",
            upload: Frame.upload
        });
        this.Touch();
        if (upload.Next < header.chunks)
        {
            this.Publish();
            return;
        }

        upload.Verifying = true;
        this.Publish();
        void this.Verify(upload);
    }

    /**
     * Verifies the digest, signature, stillness, dimensions and decodability, then acknowledges the
     * upload and delivers it once, or rejects it so the phone can retry.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private async Verify(Upload: Upload): Promise<void>
    {
        const header: RelayToBds.UploadStart = Upload.Header;
        const bytes: Uint8Array = Upload.Bytes;
        if (Upload.Digest.HexDigest() !== header.sha256)
        {
            this.Fail(UploadRejection.DigestMismatch);
            return;
        }

        const animated: boolean = header.mediaType === ImageMediaType.Png && IsAnimatedPng(bytes);
        if (!HasSignature(bytes, header.mediaType) || animated)
        {
            this.Fail(UploadRejection.UnsupportedMedia);
            return;
        }

        let width: number;
        let height: number;
        try
        {
            const raster: Awaited<ReturnType<typeof Decode>> = await Decode(bytes);
            if (raster.Animation !== undefined)
            {
                this.Fail(UploadRejection.UnsupportedMedia, Upload);
                return;
            }

            width = raster.Width;
            height = raster.Height;
        }
        catch
        {
            this.Fail(UploadRejection.DecodeFailed, Upload);
            return;
        }

        if (this.Ended || this.Current !== Upload)
        {
            return;
        }

        if (width !== header.width || height !== header.height)
        {
            this.Fail(UploadRejection.DimensionsMismatch);
            return;
        }

        if (Math.max(width, height) > this.MaxEdge)
        {
            this.Fail(UploadRejection.TooLarge);
            return;
        }

        this.Current = undefined;
        this.Delivered = true;
        this.Send({
            ok: true,
            session: this.Id!,
            type: "upload_result",
            upload: header.upload
        });
        Invoke(this.Image.OnImage, Object.freeze({
            Bytes: bytes,
            Height: height,
            MediaType: header.mediaType,
            Width: width
        }));
        this.Terminate(TerminationReason.ImageReceived, "none");
    }

    /**
     * Rejects the current upload and discards its chunks.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Fail(Reason: UploadRejection, Expected?: Upload): void
    {
        const upload: Upload | undefined = this.Current;
        if (upload === undefined || (Expected !== undefined && upload !== Expected) || this.Ended)
        {
            return;
        }

        this.Current = undefined;
        this.Result(upload.Header.upload, Reason);
        this.Publish();
    }

    /**
     * Sends a rejecting `upload_result`.
     *
     * @category Protocol
     * @since 1.0.0
     */
    private Result(UploadId: string, Reason: UploadRejection): void
    {
        this.Send({
            ok: false,
            reason: Reason,
            session: this.Id!,
            type: "upload_result",
            upload: UploadId
        });
    }
}

/**
 * The `hello` frame for a connection.
 *
 * @category Protocol
 * @since 1.0.0
 */
export function Hello(AddonId: string, DisplayName: string, Resume?: string,
    Sessions?: Array<string>): BdsFrame.Hello
{
    return {
        addonId: AddonId,
        addonName: DisplayName,
        type: "hello",
        v: ProtocolVersion,
        ...Resume === undefined ? {} : { resume: Resume,
            sessions: Sessions ?? [] }
    };
}
