/**
 * Durable relay state in the private `phone_input` Postgres schema. Every transition is one SQL
 * function call in its own transaction, so concurrent workers agree; the relay's clock is passed in.
 *
 * @module @bedform/phone-input-relay/Store
 *
 * @file      Store.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import postgres from "postgres";
import type { IdleState } from "./Idle.ts";
import type { SessionKind, SessionState, TerminationReason, Timing } from "./Protocol.ts";

/**
 * A session as workers see it, without any digest.
 *
 * @category Model
 * @since 1.0.0
 */
export interface SessionRow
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
    readonly state: SessionState;
    readonly paused: boolean;
    readonly proof: string | null;
    readonly phoneLease: string | null;
    readonly claimExpiresAt: number | null;
    readonly approvedAt: number | null;
    readonly graceDeadline: number | null;
    readonly idle: unknown;
    readonly idleDeadline: number | null;
    readonly ackedSeq: number;
    readonly rejections: number;
    readonly version: number;
    readonly createdAt: number;
    readonly terminalReason: TerminationReason | null;
}

/**
 * A session that a transition ended, or that was already terminal.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Ended
{
    readonly sessionId: string;
    readonly reason: TerminationReason;
}

/**
 * Result of a transition that may end the session: `ok`, a refusal, or `terminated` with the reason.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Outcome<Status extends string>
{
    readonly status: Status | "terminated";
    readonly ended?: Ended;
    readonly version?: number;
    readonly deadline?: number;
}

/**
 * Inputs to {@link Store.OpenSession}.
 *
 * @category Model
 * @since 1.0.0
 */
export interface OpenSessionInput
{
    readonly id: string;
    readonly connection: string;
    readonly lease: string;
    readonly playerDigest: string;
    readonly kind: SessionKind;
    readonly purpose: string | null;
    readonly maxEdge: number | null;
    readonly maxBytes: number | null;
    readonly terminalControls: boolean;
    readonly timing: Timing;
    readonly codeDigest: string;
    readonly maxPerConnection: number;
    readonly maxProject: number;
}

/**
 * Durable relay operations. Times are epoch milliseconds on the relay's clock.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Store
{
    Connect(Id: string, Ip: string, AddonId: string, AddonName: string, ResumeDigest: string, Lease: string, Now: number, MaxPerIp: number, MaxProject: number): Promise<"ok" | "admission_closed" | "connection_limit" | "capacity">;
    ResumeConnection(ResumeDigest: string, Ip: string, AddonId: string, Lease: string, Now: number): Promise<{ readonly id: string; readonly previousLease: string | null; readonly addonId: string; readonly addonName: string } | undefined>;
    DisconnectConnection(Id: string, Lease: string, Now: number): Promise<boolean>;
    Touch(ConnectionLeases: readonly string[], PhoneLeases: readonly string[], Now: number): Promise<void>;
    OpenSession(Input: OpenSessionInput, Now: number): Promise<{ readonly status: "ok" | "admission_closed" | "lease_lost" | "session_limit" | "capacity" | "code_collision"; readonly superseded: readonly string[] }>;
    Lookup(CodeDigest: string, Now: number): Promise<{ readonly row?: SessionRow; readonly ended?: Ended } | undefined>;
    Claim(CodeDigest: string, Acknowledged: boolean, ResumeDigest: string, Lease: string, Proof: string, Now: number): Promise<{ readonly status: "ok" | "not_found" | "admission_closed" | "acknowledgement_required" | "terminated"; readonly sessionId?: string; readonly ended?: Ended }>;
    Approve(Session: string, Connection: string, Idle: IdleState, IdleDeadline: number | undefined, Now: number): Promise<Outcome<"ok" | "not_found" | "not_claimed">>;
    UpdateIdle(Session: string, Version: number, Idle: IdleState, IdleDeadline: number | undefined, AckedSeq: number | undefined): Promise<number | undefined>;
    PlayerLeft(Session: string, Connection: string, Version: number, Idle: IdleState | null, Now: number): Promise<Outcome<"ok" | "not_found" | "conflict">>;
    PlayerRejoined(Session: string, Connection: string, Version: number, Idle: IdleState | null, IdleDeadline: number | undefined, Now: number): Promise<Outcome<"ok" | "not_found" | "conflict">>;
    ResumePhone(ResumeDigest: string, Lease: string, Now: number): Promise<{ readonly sessionId: string; readonly previousLease: string | null; readonly ended?: Ended } | undefined>;
    PhoneDisconnected(Session: string, Lease: string, Closed: boolean, Now: number): Promise<Outcome<"ok" | "stale">>;
    PageClosed(ResumeDigest: string, Now: number): Promise<{ readonly status: "ok" | "not_found" | "terminated"; readonly sessionId?: string; readonly state?: SessionState }>;
    RecordRejection(Session: string, Connection: string, Limit: number, Now: number): Promise<{ readonly rejections: number; readonly terminated: boolean } | undefined>;
    Decline(CodeDigest: string, Reason: TerminationReason, Now: number): Promise<{ readonly status: "ok" | "not_found" | "claimed" | "invalid"; readonly sessionId?: string }>;
    Terminate(Session: string, Reason: TerminationReason, Now: number, Connection?: string, PhoneLease?: string): Promise<{ readonly terminated: boolean; readonly reason: TerminationReason } | undefined>;
    Sweep(Now: number, Limit: number): Promise<readonly Ended[]>;
    SessionStates(Ids: readonly string[]): Promise<readonly SessionRow[]>;
    LiveSessions(Connection: string): Promise<readonly SessionRow[]>;
    ConnectionStates(Ids: readonly string[]): Promise<readonly { readonly id: string; readonly lease: string | null; readonly ended: boolean }[]>;
    ConsumeQuota(Keys: readonly string[], Limits: readonly number[], Amount: number, Window: number): Promise<boolean>;
    ConsumeGuess(Keys: readonly string[], Limits: readonly number[], Window: number): Promise<boolean>;
    Cleanup(Now: number, WindowMs: number, RetentionMs: number): Promise<void>;
    Close(): Promise<void>;
}

/**
 * Socket timing the store needs to judge lost sockets.
 *
 * @category Model
 * @since 1.0.0
 */
export interface StoreTiming
{
    /** How long a lost socket may take to resume. */
    readonly resumeWindowMs: number;
    /** How long a lease stays live without a touch. */
    readonly leaseTtlMs: number;
}

type Row = Record<string, unknown>;

const Time = (Value: unknown): number | null => Value instanceof Date ? Value.getTime() : null;
const Stamp = (Value: number | undefined | null): Date | null => Value === undefined || Value === null ? null : new Date(Value);

function ToSession(Value: Row): SessionRow
{
    return {
        id: Value.id as string,
        connectionId: Value.connection_id as string,
        ip: Value.ip as string,
        addonId: Value.addon_id as string,
        kind: Value.kind as SessionKind,
        addonName: Value.addon_name as string,
        purpose: (Value.purpose as string | null) ?? null,
        maxEdge: (Value.max_edge as number | null) ?? null,
        maxBytes: (Value.max_bytes as number | null) ?? null,
        terminalControls: Value.terminal_controls as boolean,
        timing: Value.timing as Timing,
        state: Value.state as SessionState,
        paused: Value.paused as boolean,
        proof: (Value.proof as string | null) ?? null,
        phoneLease: (Value.phone_lease as string | null) ?? null,
        claimExpiresAt: Time(Value.claim_expires_at),
        approvedAt: Time(Value.approved_at),
        graceDeadline: Time(Value.grace_deadline),
        idle: Value.idle ?? null,
        idleDeadline: Time(Value.idle_deadline),
        ackedSeq: Number(Value.acked_seq),
        rejections: Number(Value.rejections),
        version: Number(Value.version),
        createdAt: Time(Value.created_at) ?? 0,
        terminalReason: (Value.terminal_reason as TerminationReason | null) ?? null
    };
}

/**
 * The {@link Store} over Postgres, using the database URL that Supabase gives Edge Functions. Prepared
 * statements are off so the transaction pooler works.
 *
 * @category Model
 * @since 1.0.0
 */
export class PostgresStore implements Store
{
    private readonly sql: postgres.Sql;
    private readonly timing: StoreTiming;

    /**
     * Connects lazily to `Url` with at most `MaxConnections` connections.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Url: string, Timing: StoreTiming, MaxConnections: number = 4)
    {
        this.sql = postgres(Url, { prepare: false, max: MaxConnections, idle_timeout: 30, connect_timeout: 10, onnotice: () => {} });
        this.timing = Timing;
    }

    /**
     * Registers a new BDS connection, subject to admission and connection limits.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Connect(Id: string, Ip: string, AddonId: string, AddonName: string, ResumeDigest: string, Lease: string, Now: number, MaxPerIp: number, MaxProject: number): Promise<"ok" | "admission_closed" | "connection_limit" | "capacity">
    {
        const [ row ] = await this.sql<Row[]>`
            select phone_input.connect(${Id}::uuid, ${Ip}, ${AddonId}, ${AddonName}, ${ResumeDigest}, ${Lease}::uuid,
                                       ${new Date(Now)}::timestamptz, ${MaxPerIp}::integer, ${MaxProject}::integer) as status`;
        return row?.status as "ok" | "admission_closed" | "connection_limit" | "capacity";
    }

    /**
     * Moves a BDS connection to a new socket lease, only from the same address and add-on.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async ResumeConnection(ResumeDigest: string, Ip: string, AddonId: string, Lease: string, Now: number): Promise<{ readonly id: string; readonly previousLease: string | null; readonly addonId: string; readonly addonName: string } | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.resume_connection(${ResumeDigest}, ${Ip}, ${AddonId}, ${Lease}::uuid, ${new Date(Now)}::timestamptz,
                                                        ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        return row === undefined ? undefined : {
            id: row.id as string,
            previousLease: (row.previous_lease as string | null) ?? null,
            addonId: row.addon_id as string,
            addonName: row.addon_name as string
        };
    }

    /**
     * Records that a BDS socket closed, if it still held the lease.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async DisconnectConnection(Id: string, Lease: string, Now: number): Promise<boolean>
    {
        const [ row ] = await this.sql<Row[]>`select phone_input.disconnect_connection(${Id}::uuid, ${Lease}::uuid, ${new Date(Now)}::timestamptz) as ok`;
        return row?.ok === true;
    }

    /**
     * Refreshes held leases.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Touch(ConnectionLeases: readonly string[], PhoneLeases: readonly string[], Now: number): Promise<void>
    {
        await this.sql`select phone_input.touch(${[ ...ConnectionLeases ]}::uuid[], ${[ ...PhoneLeases ]}::uuid[], ${new Date(Now)}::timestamptz)`;
    }

    /**
     * Opens a session, superseding the player's older session for the add-on.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async OpenSession(Input: OpenSessionInput, Now: number): Promise<{ readonly status: "ok" | "admission_closed" | "lease_lost" | "session_limit" | "capacity" | "code_collision"; readonly superseded: readonly string[] }>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.open_session(
                ${Input.id}::uuid, ${Input.connection}::uuid, ${Input.lease}::uuid, ${Input.playerDigest}, ${Input.kind},
                ${Input.purpose}, ${Input.maxEdge}::integer, ${Input.maxBytes}::integer, ${Input.terminalControls},
                ${this.Json(Input.timing)}, ${Input.codeDigest}, ${new Date(Now)}::timestamptz,
                ${Input.maxPerConnection}::integer, ${Input.maxProject}::integer)`;
        return {
            status: row?.status as "ok" | "admission_closed" | "lease_lost" | "session_limit" | "capacity" | "code_collision",
            superseded: (row?.superseded as string[] | undefined) ?? []
        };
    }

    /**
     * Looks up a code without claiming it.
     *
     * @category Query
     * @since 1.0.0
     */
    public async Lookup(CodeDigest: string, Now: number): Promise<{ readonly row?: SessionRow; readonly ended?: Ended } | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.lookup(${CodeDigest}, ${new Date(Now)}::timestamptz, ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        if (row === undefined)
        {
            return undefined;
        }

        if (row.expired_reason !== null)
        {
            return { ended: { sessionId: row.session_id as string, reason: row.expired_reason as TerminationReason } };
        }

        const [ session ] = await this.SessionStates([ row.session_id as string ]);
        return { row: session };
    }

    /**
     * Claims a code for one phone.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Claim(CodeDigest: string, Acknowledged: boolean, ResumeDigest: string, Lease: string, Proof: string, Now: number): Promise<{ readonly status: "ok" | "not_found" | "admission_closed" | "acknowledgement_required" | "terminated"; readonly sessionId?: string; readonly ended?: Ended }>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.claim(${CodeDigest}, ${Acknowledged}, ${ResumeDigest}, ${Lease}::uuid, ${Proof},
                                            ${new Date(Now)}::timestamptz, ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        const status = row?.status as "ok" | "not_found" | "admission_closed" | "acknowledgement_required" | "terminated";
        const sessionId: string | undefined = (row?.session_id as string | null) ?? undefined;
        return status === "terminated" && sessionId !== undefined
            ? { status, sessionId, ended: { sessionId, reason: row?.reason as TerminationReason } }
            : { status, sessionId };
    }

    /**
     * Approves the claimed phone and starts the idle budget and lifetime.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Approve(Session: string, Connection: string, Idle: IdleState, IdleDeadline: number | undefined, Now: number): Promise<Outcome<"ok" | "not_found" | "not_claimed">>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.approve(${Session}::uuid, ${Connection}::uuid, ${this.Json(Idle)},
                                              ${Stamp(IdleDeadline)}::timestamptz, ${new Date(Now)}::timestamptz,
                                              ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        return this.ToOutcome(Session, row);
    }

    /**
     * Saves a new idle budget if `Version` is still current.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async UpdateIdle(Session: string, Version: number, Idle: IdleState, IdleDeadline: number | undefined, AckedSeq: number | undefined): Promise<number | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select phone_input.update_idle(${Session}::uuid, ${Version}::bigint, ${this.Json(Idle)},
                                           ${Stamp(IdleDeadline)}::timestamptz, ${AckedSeq ?? null}::bigint) as version`;
        return row?.version === null || row?.version === undefined ? undefined : Number(row.version);
    }

    /**
     * Records that the owning player left BDS.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async PlayerLeft(Session: string, Connection: string, Version: number, Idle: IdleState | null, Now: number): Promise<Outcome<"ok" | "not_found" | "conflict">>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.player_left(${Session}::uuid, ${Connection}::uuid, ${Version}::bigint,
                                                  ${Idle === null ? null : this.Json(Idle)}, ${new Date(Now)}::timestamptz)`;
        const outcome = this.ToOutcome<"ok" | "not_found" | "conflict">(Session, row);
        return { ...outcome, deadline: Time(row?.grace_deadline) ?? undefined };
    }

    /**
     * Records that the owning player rejoined within the grace.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async PlayerRejoined(Session: string, Connection: string, Version: number, Idle: IdleState | null, IdleDeadline: number | undefined, Now: number): Promise<Outcome<"ok" | "not_found" | "conflict">>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.player_rejoined(${Session}::uuid, ${Connection}::uuid, ${Version}::bigint,
                                                      ${Idle === null ? null : this.Json(Idle)}, ${Stamp(IdleDeadline)}::timestamptz,
                                                      ${new Date(Now)}::timestamptz, ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        return this.ToOutcome(Session, row);
    }

    /**
     * Moves a phone to a new socket lease.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async ResumePhone(ResumeDigest: string, Lease: string, Now: number): Promise<{ readonly sessionId: string; readonly previousLease: string | null; readonly ended?: Ended } | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.resume_phone(${ResumeDigest}, ${Lease}::uuid, ${new Date(Now)}::timestamptz,
                                                   ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        if (row === undefined)
        {
            return undefined;
        }

        const sessionId: string = row.session_id as string;
        return row.reason === null
            ? { sessionId, previousLease: (row.previous_lease as string | null) ?? null }
            : { sessionId, previousLease: null, ended: { sessionId, reason: row.reason as TerminationReason } };
    }

    /**
     * Records that a phone socket went away.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async PhoneDisconnected(Session: string, Lease: string, Closed: boolean, Now: number): Promise<Outcome<"ok" | "stale">>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.phone_disconnected(${Session}::uuid, ${Lease}::uuid, ${Closed}, ${new Date(Now)}::timestamptz)`;
        return this.ToOutcome(Session, row);
    }

    /**
     * Applies the page's unload beacon.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async PageClosed(ResumeDigest: string, Now: number): Promise<{ readonly status: "ok" | "not_found" | "terminated"; readonly sessionId?: string; readonly state?: SessionState }>
    {
        const [ row ] = await this.sql<Row[]>`select * from phone_input.page_closed(${ResumeDigest}, ${new Date(Now)}::timestamptz)`;
        return {
            status: row?.status as "ok" | "not_found" | "terminated",
            sessionId: (row?.session_id as string | null) ?? undefined,
            state: (row?.state as SessionState | null) ?? undefined
        };
    }

    /**
     * Counts a BDS upload rejection.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async RecordRejection(Session: string, Connection: string, Limit: number, Now: number): Promise<{ readonly rejections: number; readonly terminated: boolean } | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.record_rejection(${Session}::uuid, ${Connection}::uuid, ${Limit}::integer, ${new Date(Now)}::timestamptz)`;
        return row === undefined ? undefined : { rejections: Number(row.rejections), terminated: row.terminated === true };
    }

    /**
     * Ends an unclaimed code at the phone's request.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Decline(CodeDigest: string, Reason: TerminationReason, Now: number): Promise<{ readonly status: "ok" | "not_found" | "claimed" | "invalid"; readonly sessionId?: string }>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.decline(${CodeDigest}, ${Reason}, ${new Date(Now)}::timestamptz,
                                              ${this.timing.resumeWindowMs}::integer, ${this.timing.leaseTtlMs}::integer)`;
        return { status: row?.status as "ok" | "not_found" | "claimed" | "invalid", sessionId: (row?.session_id as string | null) ?? undefined };
    }

    /**
     * The single terminal transition; the first reason wins.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Terminate(Session: string, Reason: TerminationReason, Now: number, Connection?: string, PhoneLease?: string): Promise<{ readonly terminated: boolean; readonly reason: TerminationReason } | undefined>
    {
        const [ row ] = await this.sql<Row[]>`
            select * from phone_input.terminate(${Session}::uuid, ${Reason}, ${new Date(Now)}::timestamptz,
                                                ${Connection ?? null}::uuid, ${PhoneLease ?? null}::uuid)`;
        return row === undefined ? undefined : { terminated: row.terminated === true, reason: row.reason as TerminationReason };
    }

    /**
     * Ends every session with a due deadline.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Sweep(Now: number, Limit: number): Promise<readonly Ended[]>
    {
        const rows = await this.sql<Row[]>`
            select * from phone_input.sweep(${new Date(Now)}::timestamptz, ${this.timing.resumeWindowMs}::integer,
                                            ${this.timing.leaseTtlMs}::integer, ${Limit}::integer)`;
        return rows.map((Value) => ({ sessionId: Value.session_id as string, reason: Value.reason as TerminationReason }));
    }

    /**
     * Loads sessions by ID.
     *
     * @category Query
     * @since 1.0.0
     */
    public async SessionStates(Ids: readonly string[]): Promise<readonly SessionRow[]>
    {
        if (Ids.length === 0)
        {
            return [];
        }

        const rows = await this.sql<Row[]>`select * from phone_input.session_states(${[ ...Ids ]}::uuid[])`;
        return rows.map(ToSession);
    }

    /**
     * Loads a connection's live sessions.
     *
     * @category Query
     * @since 1.0.0
     */
    public async LiveSessions(Connection: string): Promise<readonly SessionRow[]>
    {
        const rows = await this.sql<Row[]>`select * from phone_input.live_sessions(${Connection}::uuid)`;
        return rows.map(ToSession);
    }

    /**
     * Loads connection leases.
     *
     * @category Query
     * @since 1.0.0
     */
    public async ConnectionStates(Ids: readonly string[]): Promise<readonly { readonly id: string; readonly lease: string | null; readonly ended: boolean }[]>
    {
        if (Ids.length === 0)
        {
            return [];
        }

        const rows = await this.sql<Row[]>`select * from phone_input.connection_states(${[ ...Ids ]}::uuid[])`;
        return rows.map((Value) => ({ id: Value.id as string, lease: (Value.lease as string | null) ?? null, ended: Value.ended_at !== null }));
    }

    /**
     * Atomically reserves quota on every key, or on none.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async ConsumeQuota(Keys: readonly string[], Limits: readonly number[], Amount: number, Window: number): Promise<boolean>
    {
        const [ row ] = await this.sql<Row[]>`
            select phone_input.consume_quota(${[ ...Keys ]}::text[], ${[ ...Limits ]}::bigint[], ${Amount}::bigint, ${new Date(Window)}::timestamptz) as ok`;
        return row?.ok === true;
    }

    /**
     * Atomically counts one guess on every key, or on none.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async ConsumeGuess(Keys: readonly string[], Limits: readonly number[], Window: number): Promise<boolean>
    {
        const [ row ] = await this.sql<Row[]>`
            select phone_input.consume_guess(${[ ...Keys ]}::text[], ${[ ...Limits ]}::integer[], ${new Date(Window)}::timestamptz) as ok`;
        return row?.ok === true;
    }

    /**
     * Expires stale counters and old rows.
     *
     * @category Mutation
     * @since 1.0.0
     */
    public async Cleanup(Now: number, WindowMs: number, RetentionMs: number): Promise<void>
    {
        await this.sql`select phone_input.cleanup(${new Date(Now)}::timestamptz, ${WindowMs}::integer, ${RetentionMs}::bigint)`;
    }

    /**
     * Closes the connection pool.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    public async Close(): Promise<void>
    {
        await this.sql.end({ timeout: 5 });
    }

    private Json(Value: unknown): ReturnType<postgres.Sql["json"]>
    {
        return this.sql.json(Value as postgres.JSONValue);
    }

    private ToOutcome<Status extends string>(Session: string, Value: Row | undefined): Outcome<Status>
    {
        const status = Value?.status as Status | "terminated";
        const version: number | undefined = Value?.version === null || Value?.version === undefined ? undefined : Number(Value.version);
        if (status === "terminated")
        {
            return { status, ended: { sessionId: Session, reason: Value?.reason as TerminationReason }, version };
        }

        return { status, version, deadline: Time(Value?.lifetime_deadline) ?? undefined };
    }
}
