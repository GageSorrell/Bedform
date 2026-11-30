/**
 * Strict codecs for launcher protocol messages: request encoding and validated decoding of the
 * responses and events that arrive from the host as untyped JSON.
 *
 * @module @bedform/application/Contract/Codec
 *
 * @file      Codec.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type {
    ErrorCode,
    EventMessage,
    JsonObject,
    JsonValue,
    OperationError,
    OperationInput,
    OperationName,
    OperationProgress,
    RequestMessage,
    ResponseMessage
} from "./Protocol.ts";
import {
    ErrorCodes,
    EventTypes,
    Operations,
    ProtocolVersion
} from "./Protocol.ts";

/**
 * A message that does not satisfy the protocol.
 *
 * @category Errors
 * @since 1.0.0
 */
export class ProtocolError extends Error
{
    public override readonly name: string = "ProtocolError";
}

const OperationIdPattern = /^op_[0-9a-f]{32}$/u;

/**
 * Whether a value is a plain JSON object rather than an array or null.
 *
 * @category Validation
 * @since 1.0.0
 */
function isObject(value: unknown): value is Record<string, unknown>
{
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether a value is a non-negative safe integer.
 *
 * @category Validation
 * @since 1.0.0
 */
function isCount(value: unknown): value is number
{
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Rejects fields outside `allowed`, naming the message kind in the error.
 *
 * @throws { ProtocolError } The object has a field outside the allowed set.
 *
 * @category Validation
 * @since 1.0.0
 */
function onlyKeys(value: Record<string, unknown>, allowed: ReadonlyArray<string>, what: string): void
{
    for (const key of Object.keys(value))
    {
        if (!allowed.includes(key))
        {
            throw new ProtocolError(`${ what } has an unexpected field "${ key }".`);
        }
    }
}

/**
 * Rejects messages from another protocol version.
 *
 * @throws { ProtocolError } The message names another protocol version.
 *
 * @category Validation
 * @since 1.0.0
 */
function requireProtocol(value: Record<string, unknown>, what: string): void
{
    if (value.protocol !== ProtocolVersion)
    {
        throw new ProtocolError(`${ what } uses an unsupported protocol version.`);
    }
}

/**
 * Whether a string names an operation of this protocol.
 *
 * @category Functions
 * @since 1.0.0
 */
export function isOperationName(value: unknown): value is OperationName
{
    return typeof value === "string" && Object.hasOwn(Operations, value);
}

/**
 * Whether a string is a core operation identifier (`op_` and 32 lowercase hexadecimal digits).
 *
 * @category Functions
 * @since 1.0.0
 */
export function isOperationId(value: unknown): value is string
{
    return typeof value === "string" && OperationIdPattern.test(value);
}

/**
 * Builds the request message for an operation; the core validates the input in full.
 *
 * @category Functions
 * @since 1.0.0
 */
export function encodeRequest<K extends OperationName>(
    operation: K,
    input: OperationInput<K>
): RequestMessage<K>
{
    return {
        input,
        operation,
        protocol: ProtocolVersion
    };
}

/**
 * Validates a structured error.
 *
 * @throws { ProtocolError } The value is not a structured error with a known code.
 *
 * @category Functions
 * @since 1.0.0
 */
export function decodeError(value: unknown): OperationError
{
    if (!isObject(value))
    {
        throw new ProtocolError("An error must be an object.");
    }

    onlyKeys(value, [ "code", "details", "message", "retryable" ], "An error");
    const { code, details, message, retryable } = value;
    if (!ErrorCodes.includes(code as ErrorCode))
    {
        throw new ProtocolError("An error has an unknown code.");
    }

    if (typeof message !== "string" || typeof retryable !== "boolean" || !isObject(details))
    {
        throw new ProtocolError("An error requires message, retryable and details.");
    }

    return {
        code: code as ErrorCode,
        details: details as JsonObject,
        message,
        retryable
    };
}

/**
 * Validates a response message from the core.
 *
 * @throws { ProtocolError } The value is not a well-formed response of this protocol.
 *
 * @category Functions
 * @since 1.0.0
 */
export function decodeResponse(value: unknown): ResponseMessage
{
    if (!isObject(value))
    {
        throw new ProtocolError("A response must be an object.");
    }

    requireProtocol(value, "A response");
    onlyKeys(value, [ "error", "ok", "operation", "operationId", "protocol", "result" ], "A response");
    const operation = value.operation;
    if (typeof value.ok !== "boolean" || !(operation === null || isOperationName(operation)))
    {
        throw new ProtocolError("A response requires ok and a known or null operation.");
    }

    const payloads = [ "error", "operationId", "result" ].filter((key: string) => key in value);
    if (payloads.length !== 1)
    {
        throw new ProtocolError("A response must carry exactly one of result, operationId or error.");
    }

    if (!value.ok)
    {
        if (!("error" in value))
        {
            throw new ProtocolError("A failed response requires an error.");
        }

        return {
            error: decodeError(value.error),
            ok: false,
            operation,
            protocol: ProtocolVersion
        };
    }

    if (operation === null)
    {
        throw new ProtocolError("A successful response requires its operation.");
    }

    if ("operationId" in value)
    {
        if (!isOperationId(value.operationId))
        {
            throw new ProtocolError("A response has a malformed operation ID.");
        }

        return {
            ok: true,
            operation,
            operationId: value.operationId,
            protocol: ProtocolVersion
        };
    }

    if (!("result" in value))
    {
        throw new ProtocolError("A successful response requires a result or an operation ID.");
    }

    return {
        ok: true,
        operation,
        protocol: ProtocolVersion,
        result: value.result as JsonValue
    };
}

/**
 * Validates the progress payload of a progress event.
 *
 * @throws { ProtocolError } The payload is malformed or exceeds its total.
 *
 * @category Validation
 * @since 1.0.0
 */
function decodeProgress(value: unknown): OperationProgress
{
    if (!isObject(value))
    {
        throw new ProtocolError("Progress must be an object.");
    }

    onlyKeys(value, [ "completed", "message", "total" ], "Progress");
    const { completed, message, total } = value;
    if (!isCount(completed) || !isCount(total) || typeof message !== "string")
    {
        throw new ProtocolError("Progress requires completed, total and message.");
    }

    if (completed > total)
    {
        throw new ProtocolError("Progress exceeds its total.");
    }

    return {
        completed,
        message,
        total
    };
}

/**
 * Validates an event message from the core.
 *
 * @throws { ProtocolError } The value is not a well-formed event of this protocol.
 *
 * @category Functions
 * @since 1.0.0
 */
export function decodeEvent(value: unknown): EventMessage
{
    if (!isObject(value))
    {
        throw new ProtocolError("An event must be an object.");
    }

    requireProtocol(value, "An event");
    onlyKeys(
        value,
        [ "error", "operation", "operationId", "progress", "protocol", "result", "sequence", "type" ],
        "An event"
    );
    const { operation, operationId, sequence, type } = value;
    if (!isOperationId(operationId) || typeof operation !== "string" || !isCount(sequence))
    {
        throw new ProtocolError("An event requires operationId, operation and sequence.");
    }

    if (!EventTypes.includes(type as EventMessage["type"]))
    {
        throw new ProtocolError("An event has an unknown type.");
    }

    const base = {
        operation,
        operationId,
        protocol: ProtocolVersion,
        sequence
    };
    const payloads = [ "error", "progress", "result" ].filter((key: string) => key in value);
    const expected: Record<EventMessage["type"], Array<string>> = {
        completed: [ "result" ],
        failed: [ "error" ],
        progress: [ "progress" ],
        started: []
    };
    if (payloads.join() !== expected[type as EventMessage["type"]].join())
    {
        throw new ProtocolError(`A ${ String(type) } event carries the wrong payload.`);
    }

    switch (type as EventMessage["type"])
    {
        case "started":
            return { ...base,
                type: "started" };

        case "progress":
            return { ...base,
                progress: decodeProgress(value.progress),
                type: "progress" };

        case "completed":
            return { ...base,
                result: value.result as JsonValue,
                type: "completed" };

        case "failed":
            return { ...base,
                error: decodeError(value.error),
                type: "failed" };
    }
}
