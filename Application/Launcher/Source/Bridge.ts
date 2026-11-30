/**
 * Frontend bridge to the launcher core: typed queries, tasks that resolve from their event streams, and
 * buffering for events that arrive before the response that names their operation.
 *
 * @module @bedform/application/Bridge
 *
 * @file      Bridge.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type {
    EventMessage,
    OperationError,
    OperationInput,
    OperationName,
    OperationResult,
    QueryName,
    TaskName
} from "./Contract/Protocol.ts";
import { HostCommand, HostEvent } from "./keys.ts";
import { decodeEvent, decodeResponse, encodeRequest } from "./Contract/Codec.ts";

/**
 * The host operations the bridge needs; the Tauri implementation lives in TauriTransport.
 *
 * @category Types
 * @since 1.0.0
 */
export interface BridgeTransport
{
    invoke(command: string, args: Readonly<Record<string, unknown>>): Promise<unknown>;
    listen(event: string, handler: (payload: unknown) => void): Promise<() => void>;
}

/**
 * Session facts reported by the host.
 *
 * @category Types
 * @since 1.0.0
 */
export interface LauncherSession
{
    protocol: number;
    hostVersion: string;
    selfTest: boolean;
}

/**
 * An operation the core rejected or a task that failed, carrying the structured error.
 *
 * @category Errors
 * @since 1.0.0
 */
export class OperationFailure extends Error
{
    public override readonly name: string = "OperationFailure";

    public readonly failure: OperationError;

    public readonly operation: OperationName | null;

    public constructor(operation: OperationName | null, failure: OperationError)
    {
        super(`${ operation ?? "request" } failed (${ failure.code }): ${ failure.message }`);
        this.failure = failure;
        this.operation = operation;
    }
}

/**
 * Receives each event of a task, in sequence order.
 *
 * @category Types
 * @since 1.0.0
 */
export type TaskObserver = (event: EventMessage) => void;

interface Watcher
{
    lastSequence: number;
    observer: TaskObserver | undefined;
    reject: (reason: unknown) => void;
    resolve: (event: EventMessage) => void;
}

/** Events kept for operations that no task has claimed yet, such as those preceding their response. */
const BufferLimit = 256;

/**
 * Typed access to the core through a host transport.
 *
 * @category Bridge
 * @since 1.0.0
 */
export class LauncherBridge
{
    private readonly buffered: Map<string, Array<EventMessage>> = new Map();

    private readonly transport: BridgeTransport;

    private unlisten: (() => void) | undefined;

    private readonly watchers: Map<string, Watcher> = new Map();

    private constructor(transport: BridgeTransport)
    {
        this.transport = transport;
    }

    /**
     * Subscribes to core events, then returns a bridge ready for requests.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public static async connect(transport: BridgeTransport): Promise<LauncherBridge>
    {
        const bridge = new LauncherBridge(transport);
        bridge.unlisten = await transport.listen(HostEvent.Operation, (payload: unknown) =>
        {
            bridge.accept(payload);
        });
        return bridge;
    }

    /**
     * Runs a query and returns its result.
     *
     * @throws { OperationFailure } The core rejected the request.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public async query<K extends QueryName>(
        operation: K,
        input: OperationInput<K>
    ): Promise<OperationResult<K>>
    {
        const response = await this.send(operation, input);
        if (!("result" in response))
        {
            throw new Error(`${ operation } answered without a result.`);
        }

        return response.result as unknown as OperationResult<K>;
    }

    /**
     * Starts a task, reports each of its events to `observer`, and resolves with its result once it
     * completes.
     *
     * @throws { OperationFailure } The core rejected the request or the task failed.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public async start<K extends TaskName>(
        operation: K,
        input: OperationInput<K>,
        observer?: TaskObserver
    ): Promise<OperationResult<K>>
    {
        const response = await this.send(operation, input);
        if (!("operationId" in response))
        {
            throw new Error(`${ operation } answered without an operation ID.`);
        }

        const operationId = response.operationId;
        const final = await new Promise<EventMessage>((resolve: (event: EventMessage) => void,
            reject: (reason: unknown) => void) =>
        {
            this.watchers.set(operationId, {
                lastSequence: -1,
                observer,
                reject,
                resolve
            });
            const early = this.buffered.get(operationId) ?? [];
            this.buffered.delete(operationId);
            for (const event of early)
            {
                this.deliver(event);
            }
        });

        if (final.type === "failed")
        {
            throw new OperationFailure(operation, final.error);
        }

        return (final.type === "completed" ? final.result : null) as unknown as OperationResult<K>;
    }

    /**
     * Reads the host session.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public async session(): Promise<LauncherSession>
    {
        return await this.transport.invoke(HostCommand.LauncherSession, {}) as LauncherSession;
    }

    /**
     * Sends the self-test report; the host writes it and exits.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public async reportSelfTest(report: Readonly<Record<string, unknown>>): Promise<void>
    {
        await this.transport.invoke(HostCommand.SelfTestReport, { report });
    }

    /**
     * Stops listening and rejects tasks still waiting for events.
     *
     * @category Bridge
     * @since 1.0.0
     */
    public dispose(): void
    {
        this.unlisten?.();
        this.unlisten = undefined;
        for (const watcher of this.watchers.values())
        {
            watcher.reject(new Error("The launcher bridge was disposed."));
        }

        this.watchers.clear();
        this.buffered.clear();
    }

    private async send<K extends OperationName>(operation: K, input: OperationInput<K>):
    Promise<Exclude<ReturnType<typeof decodeResponse>, { ok: false }>>
    {
        const raw = await this.transport.invoke(HostCommand.OperationRequest, {
            request: encodeRequest(operation, input)
        });
        const response = decodeResponse(raw);
        if (!response.ok)
        {
            throw new OperationFailure(response.operation, response.error);
        }

        return response;
    }

    private accept(payload: unknown): void
    {
        let event: EventMessage;
        try
        {
            event = decodeEvent(payload);
        }
        catch (error: unknown)
        {
            console.warn("Ignoring a malformed launcher event.", error);
            return;
        }

        if (this.watchers.has(event.operationId))
        {
            this.deliver(event);
            return;
        }

        const pending = this.buffered.get(event.operationId) ?? [];
        pending.push(event);
        this.buffered.set(event.operationId, pending);
        while (this.buffered.size > BufferLimit)
        {
            const oldest = this.buffered.keys().next().value;
            if (oldest === undefined)
            {
                break;
            }

            this.buffered.delete(oldest);
        }
    }

    private deliver(event: EventMessage): void
    {
        const watcher = this.watchers.get(event.operationId);
        if (watcher === undefined || event.sequence <= watcher.lastSequence)
        {
            return;
        }

        watcher.lastSequence = event.sequence;
        watcher.observer?.(event);
        if (event.type === "completed" || event.type === "failed")
        {
            this.watchers.delete(event.operationId);
            watcher.resolve(event);
        }
    }
}
