/**
 * Validation of the frames the phone input relay sends to BDS. The shapes come from the relay's shared
 * protocol module; this parser checks every field BDS reads and ignores fields it does not know, so a
 * relay that adds fields keeps working with add-ons built earlier.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Wire
 *
 * @file      Wire.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import {
    Ceiling,
    CountdownTimer,
    ErrorCode,
    ImageMediaType,
    Limit,
    type RelayToBds,
    SessionState,
    Status,
    TerminationReason,
    type TimingName,
    UploadRejection
} from "./Protocol.generated.js";

/**
 * One field check: the predicate and whether the field is required.
 *
 * @category Model
 * @since 1.0.0
 */
type Field = readonly [ (Value: unknown) => boolean, boolean ];

/**
 * The checked fields of one frame type.
 *
 * @category Model
 * @since 1.0.0
 */
type Fields = Readonly<Record<string, Field>>;

/**
 * Builds a string check with length bounds and an optional pattern.
 *
 * @category Parsing
 * @since 1.0.0
 */
function IsString(Min: number, Max: number, Pattern?: RegExp): (Value: unknown) => boolean
{
    return (Value: unknown): boolean => typeof Value === "string" && Value.length >= Min &&
        Value.length <= Max && (Pattern === undefined || Pattern.test(Value));
}

/**
 * Builds a safe-integer check with inclusive bounds.
 *
 * @category Parsing
 * @since 1.0.0
 */
function IsInteger(Min: number, Max: number): (Value: unknown) => boolean
{
    return (Value: unknown): boolean => typeof Value === "number" && Number.isSafeInteger(Value) &&
        Value >= Min && Value <= Max;
}

/**
 * Builds a check that accepts one of the given strings.
 *
 * @category Parsing
 * @since 1.0.0
 */
function IsOneOf(Values: Iterable<string>): (Value: unknown) => boolean
{
    const set: ReadonlySet<string> = new Set(Values);
    return (Value: unknown): boolean => typeof Value === "string" && set.has(Value);
}

/**
 * Accepts null in addition to what another check accepts.
 *
 * @category Parsing
 * @since 1.0.0
 */
function OrNull(Check: (Value: unknown) => boolean): (Value: unknown) => boolean
{
    return (Value: unknown): boolean => Value === null || Check(Value);
}

/**
 * True for a non-array object.
 *
 * @category Guard
 * @since 1.0.0
 */
function IsRecord(Value: unknown): Value is Record<string, unknown>
{
    return typeof Value === "object" && Value !== null && !Array.isArray(Value);
}

/**
 * True when every required field is present and every checked field that is present is valid.
 *
 * @category Guard
 * @since 1.0.0
 */
function Matches(Value: unknown, Shape: Fields): boolean
{
    if (!IsRecord(Value))
    {
        return false;
    }

    return Object.entries(Shape).every(([ key, [ check, required ] ]: [ string, Field ]): boolean =>
        Value[key] === undefined ? !required : check(Value[key]));
}

const IsBoolean = (Value: unknown): boolean => typeof Value === "boolean";
const IsSession = IsString(36, 36, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
const IsSequence = IsInteger(1, Number.MAX_SAFE_INTEGER);
const IsUpload = IsString(8, 64, /^[A-Za-z0-9_-]+$/u);
const IsDuration = IsInteger(0, Number.MAX_SAFE_INTEGER);
const IsReason = IsOneOf(Object.values(TerminationReason));
const IsProof = IsString(4, 4, /^[0-9]{4}$/u);
const IsTiming = (Value: unknown): boolean => Matches(Value, Object.fromEntries(
    (Object.keys(Ceiling) as Array<TimingName>)
        .map((Name: TimingName): [ string, Field ] => [ Name, [ IsDuration, true ] ])
));
const IsResumedSession = (Value: unknown): boolean => Matches(Value, {
    paused: [ IsBoolean, false ],
    proof: [ OrNull(IsProof), false ],
    reason: [ OrNull(IsReason), false ],
    session: [ IsSession, true ],
    state: [ IsOneOf(Object.values(SessionState)), true ]
});

const Shapes: Readonly<Record<RelayToBds["type"], Fields>> = Object.freeze({
    chunk: {
        data: [ IsString(4, Math.ceil(Limit.ImageChunkMaxBytes / 3) * 4), true ],
        index: [ IsInteger(0, Number.MAX_SAFE_INTEGER), true ],
        session: [ IsSession, true ],
        upload: [ IsUpload, true ]
    },
    error: {
        code: [ IsOneOf(Object.values(ErrorCode)), true ],
        session: [ IsSession, false ]
    },
    key: {
        alt: [ IsBoolean, true ],
        ctrl: [ IsBoolean, true ],
        key: [ IsString(1, 16), true ],
        seq: [ IsSequence, true ],
        session: [ IsSession, true ]
    },
    open_failed: {
        code: [ IsOneOf(Object.values(ErrorCode)), true ],
        ref: [ IsString(1, 64), true ]
    },
    opened: {
        code: [ IsString(7, 7), true ],
        expiresInMs: [ IsDuration, true ],
        ref: [ IsString(1, 64), true ],
        session: [ IsSession, true ],
        timing: [ IsTiming, true ],
        url: [ IsString(1, 256, /^https?:\/\/[^\s]+$/u), true ]
    },
    pong: {},
    resumed: {
        connection: [ IsString(1, 64), true ],
        sessions: [ (Value: unknown): boolean => Array.isArray(Value) && Value.every(IsResumedSession), true ]
    },
    status: {
        proof: [ IsProof, false ],
        reason: [ IsReason, false ],
        remainingMs: [ OrNull(IsDuration), false ],
        session: [ IsSession, true ],
        status: [ IsOneOf(Object.values(Status)), true ],
        timer: [ IsOneOf(Object.values(CountdownTimer)), false ]
    },
    text: {
        resync: [ IsBoolean, true ],
        seq: [ IsSequence, true ],
        session: [ IsSession, true ],
        text: [ IsString(0, Limit.TextMaxLength), true ]
    },
    upload_abort: {
        reason: [ IsOneOf(Object.values(UploadRejection)), true ],
        session: [ IsSession, true ],
        upload: [ IsUpload, true ]
    },
    upload_start: {
        byteLength: [ IsInteger(1, Limit.ImageMaxBytes), true ],
        chunkBytes: [ IsInteger(1, Limit.ImageChunkMaxBytes), true ],
        chunks: [ IsInteger(1, Limit.ImageMaxBytes), true ],
        height: [ IsInteger(1, 65_535), true ],
        mediaType: [ IsOneOf(Object.values(ImageMediaType)), true ],
        session: [ IsSession, true ],
        sha256: [ IsString(64, 64, /^[0-9a-f]{64}$/u), true ],
        upload: [ IsUpload, true ],
        width: [ IsInteger(1, 65_535), true ]
    },
    welcome: {
        connection: [ IsString(1, 64), true ],
        limits: [ IsRecord, true ],
        resume: [ IsString(1, 128), true ]
    }
});

/**
 * Parses a relay frame. Returns `undefined` for anything that is not JSON within
 * {@link Limit.BdsMessageMaxBytes} with a known type and valid known fields.
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParseRelayFrame(Text: string): RelayToBds | undefined
{
    if (Text.length > Limit.BdsMessageMaxBytes)
    {
        return undefined;
    }

    let value: unknown;
    try
    {
        value = JSON.parse(Text);
    }
    catch
    {
        return undefined;
    }

    if (!IsRecord(value) || typeof value.type !== "string" || !Object.hasOwn(Shapes, value.type))
    {
        return undefined;
    }

    const shape: Fields = (Shapes as Readonly<Record<string, Fields>>)[value.type]!;
    return Matches(value, shape) ? value as unknown as RelayToBds : undefined;
}

/**
 * The UTF-8 size of a string, without `TextEncoder`, which Bedrock scripts lack.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Utf8Size(Text: string): number
{
    let size: number = 0;
    for (let index: number = 0; index < Text.length; index++)
    {
        const unit: number = Text.charCodeAt(index);
        if (unit < 0x80)
        {
            size += 1;
        }
        else if (unit < 0x8_00)
        {
            size += 2;
        }
        else if (unit >= 0xd8_00 && unit <= 0xdb_ff && index + 1 < Text.length)
        {
            size += 4;
            index++;
        }
        else
        {
            size += 3;
        }
    }

    return size;
}
