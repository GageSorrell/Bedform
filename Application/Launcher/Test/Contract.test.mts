/**
 * Contract tests for the frontend: TypeScript identifiers against Contract/Protocol.json, codec round
 * trips of the shared wire fixtures, and version agreement across package, Cargo and Tauri manifests.
 *
 * @module @bedform/application/Test/Contract.test
 *
 * @file      Contract.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import {
    ErrorCodes,
    EventTypes,
    OperationStates,
    Operations,
    ProtocolVersion
} from "../Source/Contract/Protocol.ts";
import { HostCommand, HostEvent } from "../Source/keys.ts";
import {
    ProtocolError,
    decodeEvent,
    decodeResponse,
    encodeRequest,
    isOperationName
} from "../Source/Contract/Codec.ts";
import { describe, it } from "node:test";
import type { OperationName } from "../Source/Contract/Protocol.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

interface Fixture
{
    code?: string;
    message: Record<string, unknown>;
    name: string;
    valid: boolean;
}

interface Fixtures
{
    events: Array<Fixture>;
    requests: Array<Fixture>;
    responses: Array<Fixture>;
}

namespace Manifest
{
    /**
     * Mode and availability of one operation in the manifest.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface Operation
    {
        available: boolean;
        mode: string;
    }
}

interface Manifest
{
    commands: Record<string, string>;
    errorCodes: Array<string>;
    event: string;
    eventTypes: Array<string>;
    operationStates: Array<string>;
    operations: Record<string, Manifest.Operation>;
    protocol: number;
}

const Root = new URL("../", import.meta.url);

/**
 * Reads and parses a JSON file relative to the workspace root.
 *
 * @category Fixtures
 * @since 1.0.0
 */
async function readJson<Value>(relative: string): Promise<Value>
{
    return JSON.parse(await readFile(new URL(relative, Root), "utf8")) as Value;
}

const manifest = await readJson<Manifest>("Contract/Protocol.json");
const fixtures = await readJson<Fixtures>("Contract/Fixture/Messages.json");

describe("protocol manifest", () =>
{
    it("matches the TypeScript identifiers", () =>
    {
        assert.equal(manifest.protocol, ProtocolVersion);
        assert.equal(manifest.event, HostEvent.Operation);
        assert.deepEqual(manifest.errorCodes, [ ...ErrorCodes ]);
        assert.deepEqual(manifest.eventTypes, [ ...EventTypes ]);
        assert.deepEqual(manifest.operationStates, [ ...OperationStates ]);
        assert.deepEqual(manifest.commands, {
            launcherSession: HostCommand.LauncherSession,
            operationRequest: HostCommand.OperationRequest,
            selfTestReport: HostCommand.SelfTestReport
        });
    });

    it("describes every operation with the same mode and availability", () =>
    {
        assert.deepEqual(Object.keys(manifest.operations).sort(), Object.keys(Operations).sort());
        for (const [ name, descriptor ] of Object.entries(manifest.operations))
        {
            assert.deepEqual(descriptor, { ...Operations[name as OperationName] }, name);
        }
    });

    it("agrees on the release version across manifests", async () =>
    {
        const packageJson = await readJson<{ version: string }>("package.json");
        const cargo = await readFile(new URL("Host/Cargo.toml", Root), "utf8");
        const tauri = await readJson<{ version: string }>("Host/tauri.conf.json");
        const version = packageJson.version.replaceAll(".", "\\.");
        assert.match(cargo, new RegExp(`^version = "${ version }"$`, "mu"));
        assert.equal(tauri.version, "../package.json");
    });
});

describe("wire fixtures", () =>
{
    it("encodes every valid request fixture exactly", () =>
    {
        for (const fixture of fixtures.requests.filter((entry: Fixture) => entry.valid))
        {
            const { input, operation } = fixture.message;
            assert.ok(isOperationName(operation), fixture.name);
            assert.deepEqual(encodeRequest(operation, input as never), fixture.message, fixture.name);
        }
    });

    it("decodes valid responses unchanged and rejects malformed ones", () =>
    {
        for (const fixture of fixtures.responses)
        {
            if (fixture.valid)
            {
                assert.deepEqual(decodeResponse(fixture.message), fixture.message, fixture.name);
            }
            else
            {
                assert.throws(() => decodeResponse(fixture.message), ProtocolError, fixture.name);
            }
        }
    });

    it("decodes valid events unchanged and rejects malformed ones", () =>
    {
        for (const fixture of fixtures.events)
        {
            if (fixture.valid)
            {
                assert.deepEqual(decodeEvent(fixture.message), fixture.message, fixture.name);
            }
            else
            {
                assert.throws(() => decodeEvent(fixture.message), ProtocolError, fixture.name);
            }
        }
    });

    it("rejects responses from another protocol version or with extra fields", () =>
    {
        const valid = fixtures.responses.find((entry: Fixture) => entry.valid)?.message ?? {};
        assert.throws(() => decodeResponse({ ...valid,
            protocol: 2 }), ProtocolError);
        assert.throws(() => decodeResponse({ ...valid,
            unexpected: true }), ProtocolError);
        assert.throws(() => decodeResponse([]), ProtocolError);
    });
});
