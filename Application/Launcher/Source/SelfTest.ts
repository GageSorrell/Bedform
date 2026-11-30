/**
 * End-to-end self-test run inside the real webview: it drives the frontend → Tauri → CXX → C++ request
 * path and the reverse event path, then reports the outcome to the host.
 *
 * @module @bedform/application/SelfTest
 *
 * @file      SelfTest.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { CoreDescription, EventMessage } from "./Contract/Protocol.ts";
import { LauncherBridge, OperationFailure } from "./Bridge.ts";

export namespace SelfTestReport
{
    /**
     * One named expectation and whether it held.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface Check
    {
        name: string;
        passed: boolean;
        detail: string;
    }
}

/**
 * Outcome of the self-test, written by the host to the report file.
 *
 * @category Types
 * @since 1.0.0
 */
export interface SelfTestReport
{
    passed: boolean;
    checks: Array<SelfTestReport.Check>;
    core: CoreDescription | null;
    events: Array<EventMessage>;
}

/**
 * Runs every check against the connected core; failures are recorded rather than thrown.
 *
 * @category Functions
 * @since 1.0.0
 */
export async function runSelfTest(bridge: LauncherBridge): Promise<SelfTestReport>
{
    const checks: Array<SelfTestReport.Check> = [];
    const events: Array<EventMessage> = [];
    let core: CoreDescription | null = null;

    const check = (name: string, passed: boolean, detail: string): void =>
    {
        checks.push({
            detail,
            name,
            passed
        });
    };

    const attempt = async (name: string, body: () => Promise<string>): Promise<void> =>
    {
        try
        {
            check(name, true, await body());
        }
        catch (error: unknown)
        {
            check(name, false, error instanceof Error ? error.message : String(error));
        }
    };

    await attempt("session", async (): Promise<string> =>
    {
        const session = await bridge.session();
        if (!session.selfTest)
        {
            throw new Error("The host did not enable the self-test.");
        }

        return `host ${ session.hostVersion }, protocol ${ String(session.protocol) }`;
    });

    await attempt("query", async (): Promise<string> =>
    {
        const description = await bridge.query("core.describe", {});
        core = description;
        if (description.stateSchemaVersion < 1)
        {
            throw new Error("The state database is not migrated.");
        }

        if (typeof description.stateDirectory !== "string" || description.stateDirectory === "")
        {
            throw new Error("The core did not report its state directory as text.");
        }

        return `${ description.coreVersion } (${ description.compiler }) on ${ description.platform }`;
    });

    await attempt("task", async (): Promise<string> =>
    {
        const result = await bridge.start("diagnostics.probe", { steps: 3 }, (event: EventMessage) =>
        {
            events.push(event);
        });
        const types = events.map((event: EventMessage) => event.type).join(",");
        if (types !== "started,progress,progress,progress,completed" || result.steps !== 3)
        {
            throw new Error(`Unexpected event sequence ${ types }.`);
        }

        return `${ String(events.length) } events, result ${ JSON.stringify(result) }`;
    });

    await attempt("structured error", async (): Promise<string> =>
    {
        try
        {
            await bridge.start("registry.search", {
                from: 0,
                size: 5,
                text: "bedform"
            });
        }
        catch (error: unknown)
        {
            if (error instanceof OperationFailure && error.failure.code === "unsupported")
            {
                return error.message;
            }

            throw error;
        }

        throw new Error("An unavailable operation was accepted.");
    });

    await attempt("persistence", async (): Promise<string> =>
    {
        const listed = await bridge.query("operations.list", { states: [ "completed" ] });
        if (listed.operations.length === 0)
        {
            throw new Error("The completed task was not persisted.");
        }

        return `${ String(listed.operations.length) } completed operation(s) recorded`;
    });

    return {
        checks,
        core,
        events,
        passed: checks.every((entry: SelfTestReport.Check) => entry.passed)
    };
}
