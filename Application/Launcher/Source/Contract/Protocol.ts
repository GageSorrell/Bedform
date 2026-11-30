/**
 * Typed launcher operation contract: protocol identifiers, per-operation inputs and results, and the
 * request, response and event envelopes exchanged with the native core.
 *
 * @module @bedform/application/Contract/Protocol
 *
 * @file      Protocol.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Protocol version spoken by this frontend; the core rejects any other with `protocol_mismatch`.
 *
 * @category Constants
 * @since 1.0.0
 */
export const ProtocolVersion = 1 as const;

/**
 * Structured error codes reported by the core.
 *
 * @category Constants
 * @since 1.0.0
 */
export const ErrorCodes = Object.freeze([
    "invalid_request",
    "protocol_mismatch",
    "unknown_operation",
    "unsupported",
    "not_found",
    "conflict",
    "storage",
    "cancelled",
    "interrupted",
    "internal"
] as const);

/**
 * A structured error code reported by the core.
 *
 * @category Types
 * @since 1.0.0
 */
export type ErrorCode = typeof ErrorCodes[number];

/**
 * Lifecycle event types published for a task, in the order they can occur.
 *
 * @category Constants
 * @since 1.0.0
 */
export const EventTypes = Object.freeze([ "started", "progress", "completed", "failed" ] as const);

/**
 * A task lifecycle event type.
 *
 * @category Types
 * @since 1.0.0
 */
export type EventType = typeof EventTypes[number];

/**
 * Persisted operation states; `interrupted` marks work cut short by shutdown or a crash.
 *
 * @category Constants
 * @since 1.0.0
 */
export const OperationStates = Object.freeze([
    "queued",
    "running",
    "completed",
    "failed",
    "interrupted"
] as const);

/**
 * A persisted operation state.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationState = typeof OperationStates[number];

/**
 * Queries answer in their response; tasks return an operation ID and report through events.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationMode = "query" | "task";

/**
 * Any JSON value.
 *
 * @category Types
 * @since 1.0.0
 */
export type JsonValue =
    | boolean
    | number
    | string
    | null
    | ReadonlyArray<JsonValue>
    | { readonly [key: string]: JsonValue };

/**
 * A JSON object.
 *
 * @category Types
 * @since 1.0.0
 */
export type JsonObject = { readonly [key: string]: JsonValue };

/**
 * Input of operations that take no parameters.
 *
 * @category Types
 * @since 1.0.0
 */
export type EmptyInput = Readonly<Record<string, never>>;

/**
 * Result placeholder for operations whose implementation, and therefore result shape, is not part of
 * this build; the core reports `unsupported` for them.
 *
 * @category Types
 * @since 1.0.0
 */
export type UnspecifiedResult = JsonObject;

/**
 * A structured error from the core.
 *
 * @category Types
 * @since 1.0.0
 */
export interface OperationError
{
    code: ErrorCode;
    message: string;
    retryable: boolean;
    details: JsonObject;
}

/**
 * Progress of a running task.
 *
 * @category Types
 * @since 1.0.0
 */
export interface OperationProgress
{
    completed: number;
    total: number;
    message: string;
}

/**
 * A persisted operation, used to recover progress after reconnecting.
 *
 * @category Types
 * @since 1.0.0
 */
export interface OperationRecord
{
    operationId: string;
    operation: string;
    state: OperationState;
    sequence: number;
    progress: OperationProgress | null;
    result: JsonValue;
    error: OperationError | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * Identity, versions and state location of the core.
 *
 * @category Types
 * @since 1.0.0
 */
export interface CoreDescription
{
    protocol: number;
    coreVersion: string;
    compiler: string;
    platform: "linux" | "macos" | "windows";
    database: "agent" | "application";
    stateSchemaVersion: number;
    stateDirectory: string;
    recoveredOperations: number;
}

/**
 * An installed Minecraft client profile.
 *
 * @category Types
 * @since 1.0.0
 */
export interface ClientProfile
{
    profileId: string;
    name: string;
    kind: "external" | "gdk" | "override" | "uwp";
    platform: string;
    contentRoot: string;
}

/**
 * A local world of a client profile.
 *
 * @category Types
 * @since 1.0.0
 */
export interface WorldSummary
{
    levelId: string;
    name: string;
    profileId: string;
}

/**
 * A local or remote server known to the launcher.
 *
 * @category Types
 * @since 1.0.0
 */
export interface ServerSummary
{
    serverId: string;
    name: string;
    location: "local" | "remote";
    state: string;
}

/**
 * Where an installation or backup applies.
 *
 * @category Types
 * @since 1.0.0
 */
export type TargetKind = "client-library" | "server" | "world";

export namespace OperationContracts
{
    /**
     * Contract of `core.describe`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface CoreDescribe
    {
        mode: "query";
        input: EmptyInput;
        result: CoreDescription;
    }

    export namespace OperationsList
    {
        /**
         * Optional state filter for `operations.list`.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            states?: ReadonlyArray<OperationState>;
        }

        /**
         * Persisted operations, oldest first.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Result
        {
            operations: Array<OperationRecord>;
        }
    }

    /**
     * Contract of `operations.list`, optionally filtered by state.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface OperationsList
    {
        mode: "query";
        input: OperationsList.Input;
        result: OperationsList.Result;
    }

    export namespace OperationsGet
    {
        /**
         * The operation to look up.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            operationId: string;
        }
    }

    /**
     * Contract of `operations.get`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface OperationsGet
    {
        mode: "query";
        input: OperationsGet.Input;
        result: OperationRecord;
    }

    export namespace DiagnosticsProbe
    {
        /**
         * Number of progress steps, from 1 to 16.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            steps: number;
        }

        /**
         * Steps run and the state schema version observed.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Result
        {
            steps: number;
            stateSchemaVersion: number;
        }
    }

    /**
     * Contract of `diagnostics.probe`, a task that exercises persistence and event delivery.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface DiagnosticsProbe
    {
        mode: "task";
        input: DiagnosticsProbe.Input;
        result: DiagnosticsProbe.Result;
    }

    export namespace ProfilesList
    {
        /**
         * Known client profiles.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Result
        {
            profiles: Array<ClientProfile>;
        }
    }

    /**
     * Contract of `profiles.list`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface ProfilesList
    {
        mode: "query";
        input: EmptyInput;
        result: ProfilesList.Result;
    }

    export namespace WorldsList
    {
        /**
         * The client profile whose worlds to list.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            profileId: string;
        }

        /**
         * Worlds of the profile.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Result
        {
            worlds: Array<WorldSummary>;
        }
    }

    /**
     * Contract of `worlds.list`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface WorldsList
    {
        mode: "query";
        input: WorldsList.Input;
        result: WorldsList.Result;
    }

    export namespace ServersList
    {
        /**
         * Known servers.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Result
        {
            servers: Array<ServerSummary>;
        }
    }

    /**
     * Contract of `servers.list`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface ServersList
    {
        mode: "query";
        input: EmptyInput;
        result: ServersList.Result;
    }

    export namespace RegistrySearch
    {
        /**
         * Search text and page window.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            text: string;
            from: number;
            size: number;
        }
    }

    /**
     * Contract of `registry.search`, a paginated npm search for the `bedform-addon` keyword.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface RegistrySearch
    {
        mode: "task";
        input: RegistrySearch.Input;
        result: UnspecifiedResult;
    }

    export namespace InstallationsPlan
    {
        /**
         * The package to install and its destination.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            packageName: string;
            packageVersion: string;
            destinationKind: TargetKind;
            destinationId: string;
        }
    }

    /**
     * Contract of `installations.plan`, which computes pack changes without applying them.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface InstallationsPlan
    {
        mode: "task";
        input: InstallationsPlan.Input;
        result: UnspecifiedResult;
    }

    export namespace InstallationsApply
    {
        /**
         * The plan to apply.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            planId: string;
        }
    }

    /**
     * Contract of `installations.apply`, which applies a previously computed plan.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface InstallationsApply
    {
        mode: "task";
        input: InstallationsApply.Input;
        result: UnspecifiedResult;
    }

    export namespace BackupsCreate
    {
        /**
         * What to back up.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            targetKind: TargetKind;
            targetId: string;
        }
    }

    /**
     * Contract of `backups.create`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface BackupsCreate
    {
        mode: "task";
        input: BackupsCreate.Input;
        result: UnspecifiedResult;
    }

    export namespace BackupsRestore
    {
        /**
         * The backup to restore.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            backupId: string;
        }
    }

    /**
     * Contract of `backups.restore`.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface BackupsRestore
    {
        mode: "task";
        input: BackupsRestore.Input;
        result: UnspecifiedResult;
    }

    export namespace PairingBegin
    {
        /**
         * The remote agent's address.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            host: string;
            port: number;
        }
    }

    /**
     * Contract of `pairing.begin`, which starts pairing with a provisioned remote agent.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface PairingBegin
    {
        mode: "task";
        input: PairingBegin.Input;
        result: UnspecifiedResult;
    }

    export namespace PairingConfirm
    {
        /**
         * The pending pairing and its one-time code.
         *
         * @category Types
         * @since 1.0.0
         */
        export interface Input
        {
            pairingId: string;
            code: string;
        }
    }

    /**
     * Contract of `pairing.confirm`, which completes pairing with the agent's one-time code.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface PairingConfirm
    {
        mode: "task";
        input: PairingConfirm.Input;
        result: UnspecifiedResult;
    }
}

/**
 * Every operation of the protocol, keyed by its wire name.
 *
 * @category Types
 * @since 1.0.0
 */
export interface OperationContracts
{
    "core.describe": OperationContracts.CoreDescribe;
    "operations.list": OperationContracts.OperationsList;
    "operations.get": OperationContracts.OperationsGet;
    "diagnostics.probe": OperationContracts.DiagnosticsProbe;
    "profiles.list": OperationContracts.ProfilesList;
    "worlds.list": OperationContracts.WorldsList;
    "servers.list": OperationContracts.ServersList;
    "registry.search": OperationContracts.RegistrySearch;
    "installations.plan": OperationContracts.InstallationsPlan;
    "installations.apply": OperationContracts.InstallationsApply;
    "backups.create": OperationContracts.BackupsCreate;
    "backups.restore": OperationContracts.BackupsRestore;
    "pairing.begin": OperationContracts.PairingBegin;
    "pairing.confirm": OperationContracts.PairingConfirm;
}

/**
 * An operation's wire name.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationName = keyof OperationContracts;

/**
 * Wire names of query operations.
 *
 * @category Types
 * @since 1.0.0
 */
export type QueryName = {
    [K in OperationName]: OperationContracts[K]["mode"] extends "query" ? K : never
}[OperationName];

/**
 * Wire names of task operations.
 *
 * @category Types
 * @since 1.0.0
 */
export type TaskName = Exclude<OperationName, QueryName>;

/**
 * The input type of an operation.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationInput<K extends OperationName> = OperationContracts[K]["input"];

/**
 * The result type of an operation.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationResult<K extends OperationName> = OperationContracts[K]["result"];

/**
 * Mode and availability of one operation.
 *
 * @category Types
 * @since 1.0.0
 */
export interface OperationDescriptor<K extends OperationName = OperationName>
{
    available: boolean;
    mode: OperationContracts[K]["mode"];
}

/**
 * Descriptors of every operation, keyed by wire name.
 *
 * @category Types
 * @since 1.0.0
 */
export type OperationTable = { readonly [K in OperationName]: OperationDescriptor<K> };

/**
 * Mode and availability of every operation. Unavailable operations have fixed inputs but are
 * implemented by later work; the core answers them with `unsupported`.
 *
 * @category Constants
 * @since 1.0.0
 */
export const Operations = Object.freeze({
    "backups.create": { available: false,
        mode: "task" },
    "backups.restore": { available: false,
        mode: "task" },
    "core.describe": { available: true,
        mode: "query" },
    "diagnostics.probe": { available: true,
        mode: "task" },
    "installations.apply": { available: false,
        mode: "task" },
    "installations.plan": { available: false,
        mode: "task" },
    "operations.get": { available: true,
        mode: "query" },
    "operations.list": { available: true,
        mode: "query" },
    "pairing.begin": { available: false,
        mode: "task" },
    "pairing.confirm": { available: false,
        mode: "task" },
    "profiles.list": { available: true,
        mode: "query" },
    "registry.search": { available: false,
        mode: "task" },
    "servers.list": { available: true,
        mode: "query" },
    "worlds.list": { available: true,
        mode: "query" }
} as const satisfies OperationTable);

/**
 * A request message sent to the core.
 *
 * @category Types
 * @since 1.0.0
 */
export interface RequestMessage<K extends OperationName = OperationName>
{
    protocol: typeof ProtocolVersion;
    operation: K;
    input: OperationInput<K>;
}

/**
 * A successful query response.
 *
 * @category Types
 * @since 1.0.0
 */
export interface QueryResponse
{
    protocol: typeof ProtocolVersion;
    ok: true;
    operation: OperationName;
    result: JsonValue;
}

/**
 * A task accepted by the core; its outcome arrives as events.
 *
 * @category Types
 * @since 1.0.0
 */
export interface AcceptedResponse
{
    protocol: typeof ProtocolVersion;
    ok: true;
    operation: OperationName;
    operationId: string;
}

/**
 * A rejected request. `operation` is null when the request named no known operation.
 *
 * @category Types
 * @since 1.0.0
 */
export interface FailureResponse
{
    protocol: typeof ProtocolVersion;
    ok: false;
    operation: OperationName | null;
    error: OperationError;
}

/**
 * Any response message from the core.
 *
 * @category Types
 * @since 1.0.0
 */
export type ResponseMessage = AcceptedResponse | FailureResponse | QueryResponse;

/**
 * Fields shared by every event message.
 *
 * @category Types
 * @since 1.0.0
 */
export interface EventBase
{
    protocol: typeof ProtocolVersion;
    operationId: string;
    operation: string;
    sequence: number;
}

/**
 * A task began running.
 *
 * @category Types
 * @since 1.0.0
 */
export interface StartedEvent extends EventBase
{
    type: "started";
}

/**
 * A task reported progress.
 *
 * @category Types
 * @since 1.0.0
 */
export interface ProgressEvent extends EventBase
{
    type: "progress";
    progress: OperationProgress;
}

/**
 * A task finished successfully.
 *
 * @category Types
 * @since 1.0.0
 */
export interface CompletedEvent extends EventBase
{
    type: "completed";
    result: JsonValue;
}

/**
 * A task failed or was cancelled.
 *
 * @category Types
 * @since 1.0.0
 */
export interface FailedEvent extends EventBase
{
    type: "failed";
    error: OperationError;
}

/**
 * Any event message from the core.
 *
 * @category Types
 * @since 1.0.0
 */
export type EventMessage = CompletedEvent | FailedEvent | ProgressEvent | StartedEvent;
