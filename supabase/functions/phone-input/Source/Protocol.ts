/**
 * The versioned JSON WebSocket and HTTP protocol of the Bedform phone input relay: frame shapes,
 * strict frame validation, stable statuses, errors and termination reasons, pairing-code handling and
 * the relay's duration ceilings. This module has no imports, so BDS (q56.4) and the bedform.dev page
 * (q56.5) can consume it unchanged.
 *
 * @module @bedform/phone-input-relay/Protocol
 *
 * @file      Protocol.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The protocol version that every `hello`, `claim` and `resume` frame carries. The relay rejects any
 * other version with {@link ErrorCode.UnsupportedVersion}.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ProtocolVersion = 1 as const;

/**
 * Path suffixes of the relay's endpoints, relative to the function URL. `Bds` and `Phone` are
 * WebSocket endpoints; the others accept `POST` with a JSON body, including `text/plain` bodies sent by
 * `navigator.sendBeacon`.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Endpoint = Object.freeze({
    Bds: "bds",
    Phone: "phone",
    Lookup: "lookup",
    Decline: "decline",
    PageClosed: "page-closed"
} as const);

/**
 * The kind of a session, fixed by BDS when it opens the session.
 *
 * @category Constant
 * @since 1.0.0
 */
export const SessionKind = Object.freeze({
    Keyboard: "keyboard",
    Image: "image"
} as const);

/**
 * A session kind.
 *
 * @category Model
 * @since 1.0.0
 */
export type SessionKind = typeof SessionKind[keyof typeof SessionKind];

/**
 * Durable session states. `Terminal` sessions never resume.
 *
 * @category Constant
 * @since 1.0.0
 */
export const SessionState = Object.freeze({
    Open: "open",
    Claimed: "claimed",
    Approved: "approved",
    Terminal: "terminal"
} as const);

/**
 * A durable session state.
 *
 * @category Model
 * @since 1.0.0
 */
export type SessionState = typeof SessionState[keyof typeof SessionState];

/**
 * Every way a session ends (q56.8). The first reason recorded wins and is reported to both endpoints
 * in the final `status` frame. Logs record only the reason, the session kind and timing.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TerminationReason = Object.freeze({
    /** The player confirmed End session on the phone, in any state. */
    PhoneEnded: "phone_ended",
    /** The player rejected the image acknowledgement (or another content-policy modal). */
    AcknowledgementDeclined: "acknowledgement_declined",
    /** BDS: the player was AFK in Minecraft for the AFK timeout. */
    PlayerAfk: "player_afk",
    /** BDS: the player stayed outside the add-on's configured area. */
    OutOfArea: "out_of_area",
    /** BDS: the entity the area followed was removed. */
    AnchorRemoved: "anchor_removed",
    /** BDS: the player died and the add-on enabled EndOnDeath. */
    PlayerDied: "player_died",
    /** BDS: the player rejected the four-digit proof in game. */
    ProofRejected: "proof_rejected",
    /** BDS: the player pressed Close on the in-game prompt. */
    ClosedInGame: "closed_in_game",
    /** BDS: the add-on disposed the session. */
    SessionDisposed: "session_disposed",
    /** BDS: the add-on disposed the session's prompt. */
    PromptDisposed: "prompt_disposed",
    /** BDS: the add-on removed the spatial widget that the input drives. */
    WidgetRemoved: "widget_removed",
    /** BDS: the world is shutting down or scripts are reloading. */
    BdsShutdown: "bds_shutdown",
    /** The player left BDS before approving the phone. */
    PlayerLeftBeforeApproval: "player_left_before_approval",
    /** The player left BDS after approval and did not rejoin within the reconnect grace. */
    ReconnectGraceExpired: "reconnect_grace_expired",
    /** The 45-second approval window lapsed. */
    ProofTimeout: "proof_timeout",
    /** The phone abandoned a pending claim. */
    ClaimAbandoned: "claim_abandoned",
    /** A second phone presented a code that another phone had claimed, so the code leaked. */
    SecondPhoneClaim: "second_phone_claim",
    /** The code expired and no page ever looked it up. */
    CodeExpiredNeverOpened: "code_expired_never_opened",
    /** The code expired after a page looked it up but never claimed it. */
    CodeExpiredUnclaimed: "code_expired_unclaimed",
    /** The adaptive idle budget ran out. */
    IdleTimeout: "idle_timeout",
    /** The page closed after approval and did not come back within the closed-page budget. */
    PageClosed: "page_closed",
    /** The approval binding reached its hard lifetime. */
    LifetimeReached: "lifetime_reached",
    /** BDS acknowledged the session's one image. */
    ImageReceived: "image_received",
    /** The add-on opened a newer session for the same player. */
    Superseded: "superseded",
    /** The BDS socket was lost and not resumed within the resume window. */
    BdsConnectionLost: "bds_connection_lost",
    /** The phone socket was lost and not resumed within the resume window. */
    PhoneConnectionLost: "phone_connection_lost",
    /** BDS rejected uploads three times in the session. */
    UploadRejections: "upload_rejections",
    /** The session repeatedly sent frames of the wrong kind. */
    WrongKindFrames: "wrong_kind_frames",
    /** The session repeatedly sent malformed frames. */
    MalformedFrames: "malformed_frames",
    /** The session's BDS IP or IP/add-on quota ran out. */
    QuotaExhausted: "quota_exhausted",
    /** An operator ended the session. */
    OperatorRevoked: "operator_revoked",
    /** An operator disabled public admission project-wide. */
    AdmissionDisabled: "admission_disabled"
} as const);

/**
 * A termination reason.
 *
 * @category Model
 * @since 1.0.0
 */
export type TerminationReason = typeof TerminationReason[keyof typeof TerminationReason];

/**
 * The reasons BDS may request in a `terminate` frame.
 *
 * @category Constant
 * @since 1.0.0
 */
export const BdsTerminationReasons: ReadonlySet<TerminationReason> = Object.freeze(new Set<TerminationReason>([
    TerminationReason.PlayerAfk,
    TerminationReason.OutOfArea,
    TerminationReason.AnchorRemoved,
    TerminationReason.PlayerDied,
    TerminationReason.ProofRejected,
    TerminationReason.ClosedInGame,
    TerminationReason.SessionDisposed,
    TerminationReason.PromptDisposed,
    TerminationReason.WidgetRemoved,
    TerminationReason.BdsShutdown
]));

/**
 * The reasons the decline endpoint accepts, for a code that no phone has claimed.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DeclineReasons: ReadonlySet<TerminationReason> = Object.freeze(new Set<TerminationReason>([
    TerminationReason.AcknowledgementDeclined,
    TerminationReason.PhoneEnded
]));

/**
 * Values of the `status` field of `status` frames sent to either endpoint.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Status = Object.freeze({
    /** BDS only: a phone claimed the code; the frame carries the proof to show in game. */
    Claimed: "claimed",
    /** The owning player approved the phone. Input is now accepted. */
    Approved: "approved",
    /** The player left the game; input is rejected until the player rejoins within the grace. */
    Paused: "paused",
    /** The player rejoined within the grace. */
    Resumed: "resumed",
    /** A timer is in its last 30 seconds; `remainingMs` is null when the warning is cleared. */
    Countdown: "countdown",
    /** BDS only: accepted phone activity that the in-game AFK timer should count. */
    Activity: "activity",
    /** Phone only: BDS reported a warning, such as the player leaving the configured area. */
    Warning: "warning",
    /** The final frame of a session, carrying the termination reason. */
    Terminated: "terminated"
} as const);

/**
 * A status value.
 *
 * @category Model
 * @since 1.0.0
 */
export type Status = typeof Status[keyof typeof Status];

/**
 * Timers that produce countdown warnings.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CountdownTimer = Object.freeze({
    Idle: "idle",
    Grace: "grace"
} as const);

/**
 * A countdown timer.
 *
 * @category Model
 * @since 1.0.0
 */
export type CountdownTimer = typeof CountdownTimer[keyof typeof CountdownTimer];

/**
 * WebSocket close codes the relay uses.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CloseCode = Object.freeze({
    /** The session ended; the preceding `status` frame carries the reason. Never resume. */
    Terminated: 4000,
    /** A newer socket resumed this connection or session. Do not reconnect from this socket. */
    LeaseSuperseded: 4001,
    /** The endpoint broke the protocol. */
    Protocol: 4400,
    /** The resume credential is unknown, expired or revoked. Start again. */
    ResumeFailed: 4401,
    /** The origin or address is not allowed. */
    Forbidden: 4403,
    /** A rate or capacity limit applies. */
    Limited: 4429,
    /** Admission is closed or the relay cannot verify state; fail closed. */
    Unavailable: 4503
} as const);

/**
 * Warnings BDS reports so the page can show them (q56.8). The page disables input while one is active.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Warning = Object.freeze({
    /** The player is outside the add-on's configured area; `remainingMs` is the excursion grace left. */
    OutOfArea: "out_of_area"
} as const);

/**
 * A warning.
 *
 * @category Model
 * @since 1.0.0
 */
export type Warning = typeof Warning[keyof typeof Warning];

/**
 * Stable error codes, carried by `error` frames and HTTP error bodies.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ErrorCode = Object.freeze({
    Malformed: "malformed",
    WrongKind: "wrong_kind",
    UnsupportedVersion: "unsupported_version",
    NotFound: "not_found",
    NotApproved: "not_approved",
    Paused: "paused",
    Duplicate: "duplicate",
    RateLimited: "rate_limited",
    AcknowledgementRequired: "acknowledgement_required",
    AlreadyClaimed: "already_claimed",
    AdmissionClosed: "admission_closed",
    Capacity: "capacity",
    ConnectionLimit: "connection_limit",
    SessionLimit: "session_limit",
    ResumeFailed: "resume_failed",
    LeaseLost: "lease_lost",
    Unavailable: "unavailable",
    Forbidden: "forbidden",
    NoUpload: "no_upload"
} as const);

/**
 * An error code.
 *
 * @category Model
 * @since 1.0.0
 */
export type ErrorCode = typeof ErrorCode[keyof typeof ErrorCode];

/**
 * Why an upload did not complete. The `Relay*` values come from the relay's own checks; the others
 * are BDS rejections, of which the third ends the session.
 *
 * @category Constant
 * @since 1.0.0
 */
export const UploadRejection = Object.freeze({
    RelayLimits: "relay_limits",
    RelayOrder: "relay_order",
    RelayChunk: "relay_chunk",
    RelayStalled: "relay_stalled",
    RelayTooSlow: "relay_too_slow",
    RelayInFlight: "relay_in_flight",
    RelayReplaced: "relay_replaced",
    LengthMismatch: "length_mismatch",
    DigestMismatch: "digest_mismatch",
    DecodeFailed: "decode_failed",
    DimensionsMismatch: "dimensions_mismatch",
    UnsupportedMedia: "unsupported_media",
    TooLarge: "too_large",
    Internal: "internal"
} as const);

/**
 * An upload rejection reason.
 *
 * @category Model
 * @since 1.0.0
 */
export type UploadRejection = typeof UploadRejection[keyof typeof UploadRejection];

/**
 * The rejection reasons BDS may send in an `upload_result` frame.
 *
 * @category Constant
 * @since 1.0.0
 */
export const BdsUploadRejections: ReadonlySet<UploadRejection> = Object.freeze(new Set<UploadRejection>([
    UploadRejection.LengthMismatch,
    UploadRejection.DigestMismatch,
    UploadRejection.DecodeFailed,
    UploadRejection.DimensionsMismatch,
    UploadRejection.UnsupportedMedia,
    UploadRejection.TooLarge,
    UploadRejection.Internal
]));

/**
 * Why the relay dropped an input frame without forwarding it.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DropReason = Object.freeze({
    /** The sequence number was not above the last one the relay forwarded or BDS acknowledged. */
    Duplicate: "duplicate",
    /** The session ended. */
    Terminated: "terminated"
} as const);

/**
 * A drop reason.
 *
 * @category Model
 * @since 1.0.0
 */
export type DropReason = typeof DropReason[keyof typeof DropReason];

/**
 * Named key actions. Letters are chords and need `ctrl` or `alt`, which only sessions opened with
 * terminal controls accept.
 *
 * @category Constant
 * @since 1.0.0
 */
export const KeyName = Object.freeze({
    Enter: "Enter",
    Escape: "Escape",
    Tab: "Tab",
    ArrowUp: "ArrowUp",
    ArrowDown: "ArrowDown",
    ArrowLeft: "ArrowLeft",
    ArrowRight: "ArrowRight",
    Backspace: "Backspace",
    Delete: "Delete",
    Home: "Home",
    End: "End"
} as const);

/**
 * The image media types an upload may declare.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ImageMediaType = Object.freeze({
    Jpeg: "image/jpeg",
    Png: "image/png"
} as const);

/**
 * An image media type.
 *
 * @category Model
 * @since 1.0.0
 */
export type ImageMediaType = typeof ImageMediaType[keyof typeof ImageMediaType];

/**
 * Relay ceilings for every duration an add-on may configure, in milliseconds. BDS sends its effective
 * values at session open; each may shorten its ceiling but never extend it.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Ceiling = Object.freeze({
    /** How long an unclaimed code stays valid. Lookups never extend it. */
    codeLifetimeMs: 300_000,
    /** How long the owning player has to approve or reject a pending claim. */
    approvalWindowMs: 45_000,
    /** Hard cap on an approved binding. */
    lifetimeMs: 1_800_000,
    /** Reconnect grace after the player leaves BDS; 0 ends the session at once. */
    disconnectGraceMs: 60_000,
    /** Idle budget at approval, before any input. */
    idleInitialMs: 120_000,
    /** Largest idle budget that input can grow. */
    idleMaxMs: 600_000,
    /** Remaining budget after the page closes. */
    closedPageMs: 20_000,
    /** Time a picker or camera may hide the page at real speed. */
    pickerAllowanceMs: 120_000
} as const);

/**
 * A configurable duration.
 *
 * @category Model
 * @since 1.0.0
 */
export type TimingName = keyof typeof Ceiling;

/**
 * Effective session durations in milliseconds.
 *
 * @category Model
 * @since 1.0.0
 */
export type Timing = { readonly [Name in TimingName]: number };

/**
 * Durations that may be 0. Every other duration must be at least one second.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ZeroableTimings: ReadonlySet<TimingName> = Object.freeze(new Set<TimingName>([ "disconnectGraceMs" ]));

/**
 * Fixed protocol limits.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Limit = Object.freeze({
    /** @minecraft/server-net (BDS 1.26.60.6) silently drops larger incoming messages (q56.2). */
    BdsMessageMaxBytes: 20_480,
    /** Largest frame BDS may send. */
    BdsFrameMaxBytes: 8_192,
    /** Largest frame the phone may send. */
    PhoneFrameMaxBytes: 21_000,
    /** Largest HTTP request body. */
    HttpBodyMaxBytes: 1_024,
    /** Longest keyboard text snapshot, in UTF-16 code units. Fits BDS even fully escaped. */
    TextMaxLength: 2_048,
    /** Largest raw image chunk. Its base64 frame stays under {@link Limit.BdsMessageMaxBytes}. */
    ImageChunkMaxBytes: 15_000,
    /** Smallest chunk size an upload may declare (the last chunk may be shorter). */
    ImageChunkMinBytes: 1_024,
    /** Ceiling for an image session's encoded size. */
    ImageMaxBytes: 2_097_152,
    /** Ceiling for an image session's longest edge. */
    ImageMaxEdge: 2_048,
    /** Default longest edge. */
    ImageDefaultMaxEdge: 1_024,
    /** Longest purpose line. */
    PurposeMaxLength: 80,
    /** Longest add-on display name. */
    AddonNameMaxLength: 48,
    /** Chunks the phone may send ahead of BDS acknowledgements. */
    InFlightChunks: 8,
    /** An upload stalls when no chunk arrives for this long. */
    UploadStallMs: 30_000,
    /** An upload must finish within this long of its header. */
    UploadTotalMs: 120_000,
    /** The BDS rejection that ends the session. */
    UploadRejections: 3,
    /** Malformed or wrong-kind frames that end the session. */
    AbuseFrames: 3,
    /** Both sockets may resume within this long of a loss. */
    ResumeWindowMs: 30_000,
    /** Pages send a heartbeat at this interval. */
    HeartbeatIntervalMs: 5_000,
    /** A page that misses heartbeats for this long counts as hidden. */
    HeartbeatTimeoutMs: 15_000,
    /** Countdown warnings start this long before a timer ends. */
    CountdownMs: 30_000,
    /** Idle budget gained per doubling of accepted inputs. */
    IdleGrowthMs: 60_000,
    /** Hidden pages use the idle budget this many times faster. */
    HiddenRate: 3
} as const);

/**
 * Crockford Base32 digits, in value order.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CodeAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ" as const;

/**
 * Pairing codes have seven characters.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CodeLength = 7 as const;

/**
 * Canonical pairing codes. The first character is always a decimal digit, so a code can never equal a
 * static bedform.dev route name, which always starts with a letter.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CodePattern = /^[0-9][0-9A-HJKMNP-TV-Z]{6}$/u;

/**
 * Normalizes manually entered or linked codes: case-insensitive, ignoring spaces and hyphens, and
 * reading I and L as 1 and O as 0, as Crockford Base32 does. Returns the canonical code, or
 * `undefined` when the input cannot be one.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function NormalizeCode(input: string): string | undefined
{
    if (input.length > 32)
    {
        return undefined;
    }

    const code: string = input
        .toUpperCase()
        .replace(/[\s-]/gu, "")
        .replace(/[IL]/gu, "1")
        .replace(/O/gu, "0");
    return CodePattern.test(code) ? code : undefined;
}

/**
 * Builds a canonical code from random bytes using rejection sampling, so every code is equally likely.
 * `Random` must fill the given array with cryptographically random bytes.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function GenerateCode(Random: (bytes: Uint8Array) => void): string
{
    let code: string = DrawDigits(Random, 1, 10);
    for (let Index = 1; Index < CodeLength; Index++)
    {
        const byte: Uint8Array = new Uint8Array(1);
        Random(byte);
        code += CodeAlphabet[(byte[0] ?? 0) & 31];
    }

    return code;
}

/**
 * Draws the four-digit pairing proof with rejection sampling.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function GenerateProof(Random: (bytes: Uint8Array) => void): string
{
    return DrawDigits(Random, 4, 10);
}

function DrawDigits(Random: (bytes: Uint8Array) => void, Count: number, Radix: number): string
{
    let result: string = "";
    const byte: Uint8Array = new Uint8Array(1);
    while (result.length < Count)
    {
        Random(byte);
        const value: number = byte[0] ?? 255;
        if (value < 250)
        {
            result += CodeAlphabet[value % Radix];
        }
    }

    return result;
}

/**
 * Sanitizes add-on supplied display text: Unicode NFC, no control or format characters, collapsed
 * whitespace, trimmed. Returns `undefined` when the result is empty or longer than `MaxLength`.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function SanitizeDisplayText(Input: string, MaxLength: number): string | undefined
{
    const text: string = Input
        .normalize("NFC")
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
        .replace(/\s+/gu, " ")
        .trim();
    return text.length === 0 || text.length > MaxLength ? undefined : text;
}

/**
 * Canonical add-on IDs: lowercase, starting with a letter or digit, then letters, digits, `_`, `.`,
 * `:` or `-`, at most 64 characters. Input is trimmed and lowercased first.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function CanonicalAddonId(Input: string): string | undefined
{
    const id: string = Input.trim().toLowerCase();
    return /^[a-z0-9][a-z0-9_.:-]{0,63}$/u.test(id) ? id : undefined;
}

/**
 * Applies add-on requested durations to the relay ceilings. A requested value may shorten its ceiling
 * but never extend it: longer values are clamped. Returns `undefined` when a value is not an integer,
 * is negative, or is below one second for a duration that cannot be 0.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function EffectiveTiming(Requested: Partial<Record<TimingName, number>> | undefined): Timing | undefined
{
    const result: Record<string, number> = {};
    for (const name of Object.keys(Ceiling) as TimingName[])
    {
        const ceiling: number = Ceiling[name];
        const value: number | undefined = Requested?.[name];
        if (value === undefined)
        {
            result[name] = ceiling;
            continue;
        }

        if (!Number.isSafeInteger(value) || value < 0 || (value < 1_000 && !ZeroableTimings.has(name)))
        {
            return undefined;
        }

        result[name] = Math.min(value, ceiling);
    }

    if ((result.idleInitialMs ?? 0) > (result.idleMaxMs ?? 0))
    {
        result.idleInitialMs = result.idleMaxMs ?? 0;
    }

    return Object.freeze(result) as Timing;
}

/**
 * The number of chunks an upload of `ByteLength` bytes in chunks of `ChunkBytes` bytes has.
 *
 * @category Getter
 * @since 1.0.0
 */
export function ChunkCount(ByteLength: number, ChunkBytes: number): number
{
    return Math.ceil(ByteLength / ChunkBytes);
}

/**
 * The exact decoded size of chunk `Index` of an upload. Every chunk is full except possibly the last.
 *
 * @category Getter
 * @since 1.0.0
 */
export function ChunkSize(ByteLength: number, ChunkBytes: number, Index: number): number
{
    return Math.min(ChunkBytes, ByteLength - Index * ChunkBytes);
}

/**
 * The UTF-8 size of a frame's JSON text.
 *
 * @category Getter
 * @since 1.0.0
 */
export function EncodedSize(Text: string): number
{
    return new TextEncoder().encode(Text).byteLength;
}

// ---------------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------------

export namespace PhoneFrame
{
    /**
     * Claims an unclaimed code. Image codes need `acknowledged: true`, sent only after the player
     * accepted the image acknowledgement on this page load. The relay neither stores nor logs it.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Claim
    {
        type: "claim";
        v: number;
        code: string;
        acknowledged?: boolean;
    }

    /**
     * Resumes a session with the opaque resume credential from `claimed`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Resume
    {
        type: "resume";
        v: number;
        token: string;
    }

    /**
     * Sent every {@link Limit.HeartbeatIntervalMs}. `picker` is true while a picker or camera capture
     * that the page opened is in front of it.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Heartbeat
    {
        type: "heartbeat";
        visible: boolean;
        picker: boolean;
    }

    /**
     * A snapshot of the whole draft. `resync` marks the snapshot that follows a resume.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Text
    {
        type: "text";
        seq: number;
        text: string;
        resync?: boolean;
    }

    /**
     * A named key action. Send any pending text snapshot first.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Key
    {
        type: "key";
        seq: number;
        key: string;
        ctrl?: boolean;
        alt?: boolean;
    }

    /**
     * Refills the idle budget without growing it.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface StillHere
    {
        type: "still_here";
    }

    /**
     * Image sessions: picker, capture or screening progress, which counts as input.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Activity
    {
        type: "activity";
    }

    /**
     * Starts an upload. A fresh `upload` ID replaces any unfinished upload, including one interrupted
     * by a resume.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadStart
    {
        type: "upload_start";
        upload: string;
        mediaType: ImageMediaType;
        width: number;
        height: number;
        byteLength: number;
        sha256: string;
        chunkBytes: number;
    }

    /**
     * One base64 chunk, in index order.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Chunk
    {
        type: "chunk";
        upload: string;
        index: number;
        data: string;
    }

    /**
     * The player confirmed End session.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface End
    {
        type: "end";
    }

    /**
     * The page is closing (a `pagehide` that is not persisted).
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Bye
    {
        type: "bye";
    }
}

/**
 * A frame the phone sends.
 *
 * @category Model
 * @since 1.0.0
 */
export type PhoneFrame =
    | PhoneFrame.Claim
    | PhoneFrame.Resume
    | PhoneFrame.Heartbeat
    | PhoneFrame.Text
    | PhoneFrame.Key
    | PhoneFrame.StillHere
    | PhoneFrame.Activity
    | PhoneFrame.UploadStart
    | PhoneFrame.Chunk
    | PhoneFrame.End
    | PhoneFrame.Bye;

export namespace BdsFrame
{
    export namespace Open
    {
        /**
         * Image session limits. Omitted values take the defaults; larger values are clamped.
         *
         * @category Model
         * @since 1.0.0
         */
        export interface Image
        {
            maxEdge?: number;
            maxBytes?: number;
            purpose?: string;
        }
    }

    /**
     * The first frame on a BDS socket. With `resume`, the relay moves the connection to this socket
     * and reports the state of each listed session.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Hello
    {
        type: "hello";
        v: number;
        addonId: string;
        addonName: string;
        resume?: string;
        sessions?: string[];
    }

    /**
     * Opens a session for one player. `player` is the player's ID, which the relay stores only as a
     * keyed digest. `ref` echoes back in `opened` or `open_failed`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Open
    {
        type: "open";
        ref: string;
        player: string;
        kind: SessionKind;
        terminalControls?: boolean;
        image?: Open.Image;
        timing?: Partial<Record<TimingName, number>>;
    }

    /**
     * The owning player approved the proof.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Approve
    {
        type: "approve";
        session: string;
    }

    /**
     * The owning player left BDS.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface PlayerLeft
    {
        type: "player_left";
        session: string;
    }

    /**
     * The owning player rejoined BDS with the same player ID.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface PlayerRejoined
    {
        type: "player_rejoined";
        session: string;
    }

    /**
     * Acknowledges a text or key frame. `changed` is false for a snapshot that left the draft as it was.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Ack
    {
        type: "ack";
        session: string;
        seq: number;
        changed: boolean;
    }

    /**
     * Acknowledges receipt of one image chunk.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface ChunkAck
    {
        type: "chunk_ack";
        session: string;
        upload: string;
        index: number;
    }

    /**
     * Accepts the complete image or rejects the upload with a stable reason.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadResult
    {
        type: "upload_result";
        session: string;
        upload: string;
        ok: boolean;
        reason?: UploadRejection;
    }

    /**
     * Ends a session for an in-game condition.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Terminate
    {
        type: "terminate";
        session: string;
        reason: TerminationReason;
    }

    /**
     * Starts, updates or (with `remainingMs: null`) clears a warning that the relay forwards to the page.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Warn
    {
        type: "warning";
        session: string;
        warning: Warning;
        remainingMs: number | null;
    }

    /**
     * Keeps the socket busy; the relay answers with `pong`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Ping
    {
        type: "ping";
    }
}

/**
 * A frame BDS sends.
 *
 * @category Model
 * @since 1.0.0
 */
export type BdsFrame =
    | BdsFrame.Hello
    | BdsFrame.Open
    | BdsFrame.Approve
    | BdsFrame.PlayerLeft
    | BdsFrame.PlayerRejoined
    | BdsFrame.Ack
    | BdsFrame.ChunkAck
    | BdsFrame.UploadResult
    | BdsFrame.Terminate
    | BdsFrame.Warn
    | BdsFrame.Ping;

/**
 * Result of parsing a frame: the frame, or why it was rejected.
 *
 * @category Model
 * @since 1.0.0
 */
export type Parsed<Frame> =
    | { readonly ok: true; readonly frame: Frame }
    | { readonly ok: false; readonly error: typeof ErrorCode.Malformed | typeof ErrorCode.UnsupportedVersion };

type Check = (Value: unknown) => boolean;
type Shape = Readonly<Record<string, readonly [ Check, boolean ]>>;

const IsString = (Min: number, Max: number, Pattern?: RegExp): Check =>
    (Value: unknown): boolean => typeof Value === "string"
        && Value.length >= Min
        && Value.length <= Max
        && (Pattern === undefined || Pattern.test(Value));
const IsInteger = (Min: number, Max: number): Check =>
    (Value: unknown): boolean => typeof Value === "number" && Number.isSafeInteger(Value) && Value >= Min && Value <= Max;
const IsBoolean: Check = (Value: unknown): boolean => typeof Value === "boolean";
const IsOneOf = (Values: Iterable<string>): Check =>
{
    const set: Set<string> = new Set(Values);
    return (Value: unknown): boolean => typeof Value === "string" && set.has(Value);
};
const IsRecord = (Value: unknown): Value is Record<string, unknown> =>
    typeof Value === "object" && Value !== null && !Array.isArray(Value) && Object.getPrototypeOf(Value) === Object.prototype;
const IsObject = (Fields: Shape): Check => (Value: unknown): boolean => MatchesShape(Value, Fields);
const IsArray = (Item: Check, Max: number): Check =>
    (Value: unknown): boolean => Array.isArray(Value) && Value.length <= Max && Value.every(Item);

const Required = (Item: Check): readonly [ Check, boolean ] => [ Item, true ];
const Optional = (Item: Check): readonly [ Check, boolean ] => [ Item, false ];

function MatchesShape(Value: unknown, Fields: Shape): boolean
{
    if (!IsRecord(Value))
    {
        return false;
    }

    for (const key of Object.keys(Value))
    {
        const field: readonly [ Check, boolean ] | undefined = Fields[key];
        if (field === undefined || !field[0](Value[key]))
        {
            return false;
        }
    }

    for (const [ key, [ , required ] ] of Object.entries(Fields))
    {
        if (required && !(key in Value))
        {
            return false;
        }
    }

    return true;
}

const Uuid: Check = IsString(36, 36, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
const Token: Check = IsString(43, 43, /^[A-Za-z0-9_-]{43}$/u);
const UploadId: Check = IsString(8, 64, /^[A-Za-z0-9_-]+$/u);
const Sequence: Check = IsInteger(1, Number.MAX_SAFE_INTEGER);
const Version: Check = IsInteger(0, 1_000);
const Base64: RegExp = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

const TimingShape: Shape = Object.freeze(Object.fromEntries(
    (Object.keys(Ceiling) as TimingName[]).map((Name) => [ Name, Optional(IsInteger(0, Number.MAX_SAFE_INTEGER)) ])
));

const PhoneShapes: Readonly<Record<PhoneFrame["type"], Shape>> = Object.freeze({
    claim: { type: Required(IsOneOf([ "claim" ])), v: Required(Version), code: Required(IsString(1, 32)), acknowledged: Optional(IsBoolean) },
    resume: { type: Required(IsOneOf([ "resume" ])), v: Required(Version), token: Required(Token) },
    heartbeat: { type: Required(IsOneOf([ "heartbeat" ])), visible: Required(IsBoolean), picker: Required(IsBoolean) },
    text: {
        type: Required(IsOneOf([ "text" ])),
        seq: Required(Sequence),
        text: Required(IsString(0, Limit.TextMaxLength)),
        resync: Optional(IsBoolean)
    },
    key: {
        type: Required(IsOneOf([ "key" ])),
        seq: Required(Sequence),
        key: Required(IsString(1, 16)),
        ctrl: Optional(IsBoolean),
        alt: Optional(IsBoolean)
    },
    still_here: { type: Required(IsOneOf([ "still_here" ])) },
    activity: { type: Required(IsOneOf([ "activity" ])) },
    upload_start: {
        type: Required(IsOneOf([ "upload_start" ])),
        upload: Required(UploadId),
        mediaType: Required(IsOneOf(Object.values(ImageMediaType))),
        width: Required(IsInteger(1, 65_535)),
        height: Required(IsInteger(1, 65_535)),
        byteLength: Required(IsInteger(1, Number.MAX_SAFE_INTEGER)),
        sha256: Required(IsString(64, 64, /^[0-9a-f]{64}$/u)),
        chunkBytes: Required(IsInteger(1, Number.MAX_SAFE_INTEGER))
    },
    chunk: {
        type: Required(IsOneOf([ "chunk" ])),
        upload: Required(UploadId),
        index: Required(IsInteger(0, Number.MAX_SAFE_INTEGER)),
        data: Required(IsString(4, Math.ceil(Limit.ImageChunkMaxBytes / 3) * 4, Base64))
    },
    end: { type: Required(IsOneOf([ "end" ])) },
    bye: { type: Required(IsOneOf([ "bye" ])) }
});

const BdsShapes: Readonly<Record<BdsFrame["type"], Shape>> = Object.freeze({
    hello: {
        type: Required(IsOneOf([ "hello" ])),
        v: Required(Version),
        addonId: Required(IsString(1, 64)),
        addonName: Required(IsString(1, 200)),
        resume: Optional(Token),
        sessions: Optional(IsArray(Uuid, 256))
    },
    open: {
        type: Required(IsOneOf([ "open" ])),
        ref: Required(IsString(1, 64)),
        player: Required(IsString(1, 64)),
        kind: Required(IsOneOf(Object.values(SessionKind))),
        terminalControls: Optional(IsBoolean),
        image: Optional(IsObject({
            maxEdge: Optional(IsInteger(1, 1_000_000)),
            maxBytes: Optional(IsInteger(1, 1_000_000_000)),
            purpose: Optional(IsString(0, 400))
        })),
        timing: Optional(IsObject(TimingShape))
    },
    approve: { type: Required(IsOneOf([ "approve" ])), session: Required(Uuid) },
    player_left: { type: Required(IsOneOf([ "player_left" ])), session: Required(Uuid) },
    player_rejoined: { type: Required(IsOneOf([ "player_rejoined" ])), session: Required(Uuid) },
    ack: { type: Required(IsOneOf([ "ack" ])), session: Required(Uuid), seq: Required(Sequence), changed: Required(IsBoolean) },
    chunk_ack: {
        type: Required(IsOneOf([ "chunk_ack" ])),
        session: Required(Uuid),
        upload: Required(UploadId),
        index: Required(IsInteger(0, Number.MAX_SAFE_INTEGER))
    },
    upload_result: {
        type: Required(IsOneOf([ "upload_result" ])),
        session: Required(Uuid),
        upload: Required(UploadId),
        ok: Required(IsBoolean),
        reason: Optional(IsOneOf(BdsUploadRejections))
    },
    terminate: { type: Required(IsOneOf([ "terminate" ])), session: Required(Uuid), reason: Required(IsOneOf(BdsTerminationReasons)) },
    warning: {
        type: Required(IsOneOf([ "warning" ])),
        session: Required(Uuid),
        warning: Required(IsOneOf(Object.values(Warning))),
        remainingMs: Required((Value: unknown): boolean => Value === null || IsInteger(0, 86_400_000)(Value))
    },
    ping: { type: Required(IsOneOf([ "ping" ])) }
});

function ParseFrame<Frame>(Text: string, MaxBytes: number, Shapes: Readonly<Record<string, Shape>>): Parsed<Frame>
{
    if (Text.length > MaxBytes || EncodedSize(Text) > MaxBytes)
    {
        return { ok: false, error: ErrorCode.Malformed };
    }

    let value: unknown;
    try
    {
        value = JSON.parse(Text);
    }
    catch
    {
        return { ok: false, error: ErrorCode.Malformed };
    }

    if (!IsRecord(value) || typeof value.type !== "string" || !Object.hasOwn(Shapes, value.type))
    {
        return { ok: false, error: ErrorCode.Malformed };
    }

    const shape: Shape | undefined = Shapes[value.type];
    if (shape === undefined || !MatchesShape(value, shape))
    {
        return { ok: false, error: ErrorCode.Malformed };
    }

    if ("v" in value && value.v !== ProtocolVersion)
    {
        return { ok: false, error: ErrorCode.UnsupportedVersion };
    }

    return { ok: true, frame: value as Frame };
}

/**
 * Strictly parses a phone frame: valid JSON within {@link Limit.PhoneFrameMaxBytes}, a known `type`,
 * exactly the known fields with the right types and bounds, and the current protocol version.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParsePhoneFrame(Text: string): Parsed<PhoneFrame>
{
    return ParseFrame<PhoneFrame>(Text, Limit.PhoneFrameMaxBytes, PhoneShapes);
}

/**
 * Strictly parses a BDS frame, as {@link ParsePhoneFrame} does, within {@link Limit.BdsFrameMaxBytes}.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParseBdsFrame(Text: string): Parsed<BdsFrame>
{
    return ParseFrame<BdsFrame>(Text, Limit.BdsFrameMaxBytes, BdsShapes);
}

/**
 * True when `Data` is canonical base64 that decodes to exactly `Bytes` bytes.
 *
 * @category Guard
 * @since 1.0.0
 */
export function IsBase64OfLength(Data: string, Bytes: number): boolean
{
    if (!Base64.test(Data) || Data.length !== Math.ceil(Bytes / 3) * 4)
    {
        return false;
    }

    const padding: number = Data.endsWith("==") ? 2 : Data.endsWith("=") ? 1 : 0;
    return Data.length / 4 * 3 - padding === Bytes;
}

/**
 * True when `Key` with the given modifiers is a key action the session accepts. Letters need a
 * modifier and, like any modifier, terminal controls.
 *
 * @category Guard
 * @since 1.0.0
 */
export function IsAllowedKey(Key: string, Ctrl: boolean, Alt: boolean, TerminalControls: boolean): boolean
{
    const named: boolean = (Object.values(KeyName) as string[]).includes(Key);
    const letter: boolean = /^[A-Z]$/u.test(Key);
    if (Ctrl || Alt)
    {
        return TerminalControls && (named || letter);
    }

    return named;
}

// ---------------------------------------------------------------------------------------------------
// Frames the relay sends
// ---------------------------------------------------------------------------------------------------

/**
 * Image limits of a session, as the phone sees them.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ImageLimits
{
    maxEdge: number;
    maxBytes: number;
}

export namespace RelayToBds
{
    export namespace Welcome
    {
        /**
         * Protocol limits BDS must respect.
         *
         * @category Model
         * @since 1.0.0
         */
        export interface Limits
        {
            /** Every relay-to-BDS message is at most this many bytes. */
            messageMaxBytes: number;
            /** Every BDS-to-relay frame must be at most this many bytes. */
            frameMaxBytes: number;
            /** A dropped BDS socket must resume within this long, or the relay ends all its sessions. */
            resumeWindowMs: number;
            /** The relay ceilings that `open.timing` may shorten. */
            ceilings: Timing;
        }
    }

    /**
     * Answer to a fresh `hello`. Keep `resume` in memory only, to send in `hello.resume` after a drop.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Welcome
    {
        type: "welcome";
        connection: string;
        resume: string;
        limits: Welcome.Limits;
    }

    export namespace Resumed
    {
        /**
         * The state of one session BDS listed in `hello.sessions`. A terminal entry carries the reason,
         * or null when the relay no longer knows the session.
         *
         * @category Model
         * @since 1.0.0
         */
        export interface Session
        {
            session: string;
            state: SessionState;
            paused?: boolean;
            proof?: string | null;
            reason?: TerminationReason | null;
        }
    }

    /**
     * Answer to a resuming `hello`. The resume credential stays the same.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Resumed
    {
        type: "resumed";
        connection: string;
        sessions: Resumed.Session[];
    }

    /**
     * Answer to `open`: the pairing code, the full page link for the QR code, and the effective timing.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Opened
    {
        type: "opened";
        ref: string;
        session: string;
        code: string;
        url: string;
        expiresInMs: number;
        timing: Timing;
    }

    /**
     * `open` failed with a stable error code.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface OpenFailed
    {
        type: "open_failed";
        ref: string;
        code: ErrorCode;
    }

    /**
     * A session status. `claimed` carries `proof`; `paused` and `countdown` carry `timer` and
     * `remainingMs` (null clears a countdown); `terminated` carries `reason` and is final.
     * `activity` means accepted image activity that the in-game AFK timer should count; the relay
     * sends it at most every 5 seconds. Text and key input reach BDS directly and count on their own.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface SessionStatus
    {
        type: "status";
        session: string;
        status: Status;
        proof?: string;
        timer?: CountdownTimer;
        remainingMs?: number | null;
        reason?: TerminationReason;
    }

    /**
     * The phone's whole draft. Acknowledge with `ack`, setting `changed` when it differs from the
     * current draft. A seq at or below the last one applied is a duplicate: acknowledge, do not apply.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Text
    {
        type: "text";
        session: string;
        seq: number;
        text: string;
        resync: boolean;
    }

    /**
     * A named key action, acknowledged like `text`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Key
    {
        type: "key";
        session: string;
        seq: number;
        key: string;
        ctrl: boolean;
        alt: boolean;
    }

    /**
     * Starts an upload; discard any partial upload of the session. `chunks` is the exact chunk count.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadStart
    {
        type: "upload_start";
        session: string;
        upload: string;
        mediaType: ImageMediaType;
        width: number;
        height: number;
        byteLength: number;
        sha256: string;
        chunkBytes: number;
        chunks: number;
    }

    /**
     * One base64 chunk, in index order. Acknowledge with `chunk_ack`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Chunk
    {
        type: "chunk";
        session: string;
        upload: string;
        index: number;
        data: string;
    }

    /**
     * The relay rejected or replaced an upload; discard its partial chunks and send no result for it.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadAbort
    {
        type: "upload_abort";
        session: string;
        upload: string;
        reason: UploadRejection;
    }

    /**
     * An error, for the session it names when it names one.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Error
    {
        type: "error";
        code: ErrorCode;
        session?: string;
    }

    /**
     * Answer to `ping`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Pong
    {
        type: "pong";
    }
}

/**
 * A frame the relay sends to BDS. Every one fits in {@link Limit.BdsMessageMaxBytes}.
 *
 * @category Model
 * @since 1.0.0
 */
export type RelayToBds =
    | RelayToBds.Welcome
    | RelayToBds.Resumed
    | RelayToBds.Opened
    | RelayToBds.OpenFailed
    | RelayToBds.SessionStatus
    | RelayToBds.Text
    | RelayToBds.Key
    | RelayToBds.UploadStart
    | RelayToBds.Chunk
    | RelayToBds.UploadAbort
    | RelayToBds.Error
    | RelayToBds.Pong;

export namespace RelayToPhone
{
    /**
     * Answer to `claim`. Keep `resume` in `sessionStorage` (so a reload can resume) and show `proof`
     * until `status: approved`. `approvalMs` is how long the player has to approve.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Claimed
    {
        type: "claimed";
        session: string;
        kind: SessionKind;
        proof: string;
        resume: string;
        addonName: string;
        purpose: string | null;
        image: ImageLimits | null;
        terminalControls: boolean;
        approvalMs: number;
    }

    /**
     * Answer to `resume`. Discard key actions above `ackedSeq` with visible feedback, then send a
     * `text` snapshot with `resync: true`. Restart an unacknowledged upload from its header.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Resumed
    {
        type: "resumed";
        session: string;
        kind: SessionKind;
        state: SessionState;
        paused: boolean;
        proof: string | null;
        ackedSeq: number;
        addonName: string;
        purpose: string | null;
        image: ImageLimits | null;
        terminalControls: boolean;
    }

    /**
     * BDS reconnected: handle as after `resumed`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Resync
    {
        type: "resync";
        ackedSeq: number;
    }

    /**
     * A session status. `paused` (the player left the game) and `countdown` carry `timer` and
     * `remainingMs` (null clears a countdown); `warning` carries `warning` and `remainingMs` (null
     * clears it); `terminated` carries `reason`, precedes close code {@link CloseCode.Terminated} and
     * is final.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface SessionStatus
    {
        type: "status";
        status: Status;
        timer?: CountdownTimer;
        warning?: Warning;
        remainingMs?: number | null;
        reason?: TerminationReason;
    }

    /**
     * BDS applied the text or key frame `seq`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Ack
    {
        type: "ack";
        seq: number;
    }

    /**
     * The relay dropped the input frame `seq` without forwarding it.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Dropped
    {
        type: "dropped";
        seq: number;
        reason: DropReason;
    }

    /**
     * BDS has received the first `received` chunks.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadProgress
    {
        type: "upload_progress";
        upload: string;
        received: number;
        chunks: number;
    }

    /**
     * The upload's outcome. Success is followed by `status: terminated` with `image_received`. After a
     * rejection the phone may retry with a fresh upload ID; `attemptsLeft` counts the BDS rejections
     * left before the session ends (relay rejections do not count).
     *
     * @category Model
     * @since 1.0.0
     */
    export interface UploadResult
    {
        type: "upload_result";
        upload: string;
        ok: boolean;
        reason?: UploadRejection;
        attemptsLeft?: number;
        by: "relay" | "bds";
    }

    /**
     * An error, for the input frame `seq` when it names one.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Error
    {
        type: "error";
        code: ErrorCode;
        seq?: number;
    }
}

/**
 * A frame the relay sends to the phone.
 *
 * @category Model
 * @since 1.0.0
 */
export type RelayToPhone =
    | RelayToPhone.Claimed
    | RelayToPhone.Resumed
    | RelayToPhone.Resync
    | RelayToPhone.SessionStatus
    | RelayToPhone.Ack
    | RelayToPhone.Dropped
    | RelayToPhone.UploadProgress
    | RelayToPhone.UploadResult
    | RelayToPhone.Error;

export namespace Http
{
    /**
     * `POST lookup`. Counts against the address's guess limit.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface LookupRequest
    {
        code: string;
    }

    /**
     * `200` answer to `lookup`. Errors answer {@link Http.ErrorResponse} with 400, 403, 404, 429 or 503.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface LookupResponse
    {
        kind: SessionKind;
        addonName: string;
        purpose: string | null;
        image: ImageLimits | null;
    }

    /**
     * `POST decline`, for an unclaimed code only (409 `already_claimed` otherwise). Send it with
     * `navigator.sendBeacon` or a `keepalive` fetch on unload; a `text/plain` JSON body avoids a
     * preflight.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface DeclineRequest
    {
        code: string;
        reason: typeof TerminationReason.AcknowledgementDeclined | typeof TerminationReason.PhoneEnded;
    }

    /**
     * `POST page-closed`, the unload beacon after a claim, with the resume credential from `claimed`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface PageClosedRequest
    {
        token: string;
    }

    /**
     * `200` answer to `decline` and `page-closed`.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface OkResponse
    {
        ok: true;
    }

    /**
     * Any error answer.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface ErrorResponse
    {
        error: ErrorCode;
    }
}
