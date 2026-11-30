/**
 * Bridge tests with a scripted transport: typed queries, structured failures, task event streams,
 * events that precede their response, duplicate and malformed events, and disposal.
 *
 * @module @bedform/application/Test/Bridge.test
 *
 * @file      Bridge.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { HostCommand, HostEvent } from "../Source/keys.ts";
import { LauncherBridge, OperationFailure } from "../Source/Bridge.ts";
import type { BridgeTransport } from "../Source/Bridge.ts";
import type { EventMessage } from "../Source/Contract/Protocol.ts";
import assert from "node:assert/strict";
import { it } from "node:test";

const OperationId = "op_0123456789abcdef0123456789abcdef";

type Responder = (
    command: string,
    args: Readonly<Record<string, unknown>>,
    emit: (payload: unknown) => void
) => unknown;

namespace Scripted
{
    /**
     * One recorded host command invocation.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface Call
    {
        args: Readonly<Record<string, unknown>>;
        command: string;
    }
}

interface Scripted
{
    bridge: LauncherBridge;
    calls: Array<Scripted.Call>;
    emit: (payload: unknown) => void;
}

/**
 * Connects a bridge to a transport whose command replies come from `respond`, recording each call.
 *
 * @category Fixtures
 * @since 1.0.0
 */
async function scripted(respond: Responder): Promise<Scripted>
{
    let handler: ((payload: unknown) => void) | undefined;
    const calls: Scripted["calls"] = [];
    const emit = (payload: unknown): void =>
    {
        handler?.(payload);
    };

    const transport: BridgeTransport = {
        invoke: async (command: string, args: Readonly<Record<string, unknown>>): Promise<unknown> =>
        {
            calls.push({
                args,
                command
            });
            return await Promise.resolve(respond(command, args, emit));
        },
        listen: async (event: string, listener: (payload: unknown) => void): Promise<() => void> =>
        {
            assert.equal(event, HostEvent.Operation);
            handler = listener;
            return await Promise.resolve((): void =>
            {
                handler = undefined;
            });
        }
    };
    return {
        bridge: await LauncherBridge.connect(transport),
        calls,
        emit
    };
}

/**
 * Builds a probe event for the shared operation ID.
 *
 * @category Fixtures
 * @since 1.0.0
 */
function event(sequence: number, type: EventMessage["type"], extra: Record<string, unknown> = {}): unknown
{
    return {
        operation: "diagnostics.probe",
        operationId: OperationId,
        protocol: 1,
        sequence,
        type,
        ...extra
    };
}

const Accepted = {
    ok: true,
    operation: "diagnostics.probe",
    operationId: OperationId,
    protocol: 1
};

it("sends typed queries through the operation command and returns the result", async () =>
{
    const { bridge, calls } = await scripted(() => ({
        ok: true,
        operation: "servers.list",
        protocol: 1,
        result: { servers: [] }
    }));
    assert.deepEqual(await bridge.query("servers.list", {}), { servers: [] });
    assert.deepEqual(calls, [ {
        args: { request: { input: {},
            operation: "servers.list",
            protocol: 1 } },
        command: HostCommand.OperationRequest
    } ]);
});

it("turns rejected requests into OperationFailure with the structured error", async () =>
{
    const { bridge } = await scripted(() => ({
        error: { code: "not_found",
            details: { profileId: "x" },
            message: "Unknown client profile.",
            retryable: false },
        ok: false,
        operation: "worlds.list",
        protocol: 1
    }));
    await assert.rejects(bridge.query("worlds.list", { profileId: "x" }), (error: unknown) =>
        error instanceof OperationFailure
        && error.failure.code === "not_found"
        && error.operation === "worlds.list");
});

it("delivers events published before the response that names their operation", async () =>
{
    const { bridge } = await scripted((_command: string, _args: unknown, emit: (payload: unknown) => void) =>
    {
        emit(event(0, "started"));
        emit(event(1, "progress", { progress: { completed: 1,
            message: "Step 1 of 1",
            total: 1 } }));
        emit(event(2, "completed", { result: { stateSchemaVersion: 2,
            steps: 1 } }));
        return Accepted;
    });
    const seen: Array<string> = [];
    const result = await bridge.start("diagnostics.probe", { steps: 1 }, (message: EventMessage) =>
    {
        seen.push(message.type);
    });
    assert.deepEqual(result, { stateSchemaVersion: 2,
        steps: 1 });
    assert.deepEqual(seen, [ "started", "progress", "completed" ]);
});

it("ignores duplicate and malformed events and rejects failed tasks", async () =>
{
    const { bridge, emit } = await scripted(() => Accepted);
    const seen: Array<number> = [];
    const running = bridge.start("diagnostics.probe", { steps: 2 }, (message: EventMessage) =>
    {
        seen.push(message.sequence);
    });
    await new Promise((resolve: (value: unknown) => void) =>
    {
        setImmediate(resolve);
    });
    emit(event(0, "started"));
    emit(event(0, "started"));
    emit({ nonsense: true });
    emit(event(1, "failed", {
        error: { code: "cancelled",
            details: {},
            message: "Shut down.",
            retryable: true }
    }));
    await assert.rejects(running, (error: unknown) =>
        error instanceof OperationFailure && error.failure.code === "cancelled" && error.failure.retryable);
    assert.deepEqual(seen, [ 0, 1 ]);
});

it("rejects waiting tasks when disposed", async () =>
{
    const { bridge } = await scripted(() => Accepted);
    const running = bridge.start("diagnostics.probe", { steps: 1 });
    await new Promise((resolve: (value: unknown) => void) =>
    {
        setImmediate(resolve);
    });
    bridge.dispose();
    await assert.rejects(running, /disposed/u);
});
