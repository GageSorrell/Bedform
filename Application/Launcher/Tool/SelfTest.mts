/**
 * End-to-end launcher self-test: builds the frontend and a debug Tauri binary with embedded assets,
 * starts it with an isolated state directory and the self-test enabled, and checks the report that the
 * webview sends back through Tauri after driving the CXX bridge and C++ core.
 *
 * @module @bedform/application/Tool/SelfTest
 *
 * @file      SelfTest.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { join, resolve } from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const Root = fileURLToPath(new URL("../", import.meta.url));
const TimeoutMilliseconds = 120_000;
const TauriCli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
/* Keep the self-test binary separate from the one a running `app:dev` locks on Windows. */
const CargoTarget = process.env["CARGO_TARGET_DIR"] ?? "";
const TargetDirectory = CargoTarget === ""
    ? join(Root, "Intermediate", "Test")
    : resolve(Root, "Host", CargoTarget);
const Executable = join(
    TargetDirectory,
    "debug",
    process.platform === "win32" ? "bedform-launcher.exe" : "bedform-launcher"
);

namespace Report
{
    /**
     * One check reported by the webview.
     *
     * @category Types
     * @since 1.0.0
     */
    export interface Check
    {
        detail: string;
        name: string;
        passed: boolean;
    }
}

interface Report
{
    checks: Array<Report.Check>;
    passed: boolean;
}

/**
 * Runs a build step in the workspace root and exits on failure.
 *
 * @category Tools
 * @since 1.0.0
 */
function step(command: string, args: ReadonlyArray<string>): void
{
    console.log(`> ${ command } ${ args.join(" ") }`);
    const result = spawnSync(command, args, {
        cwd: Root,
        env: {
            ...process.env,
            CARGO_TARGET_DIR: TargetDirectory
        },
        stdio: "inherit"
    });
    if (result.status !== 0)
    {
        process.exit(result.status ?? 1);
    }
}

/**
 * Starts the launcher in self-test mode and resolves with its exit code, killing it after the timeout.
 *
 * @category Tools
 * @since 1.0.0
 */
async function launch(reportPath: string, stateDirectory: string): Promise<number | null>
{
    return await new Promise((resolve: (code: number | null) => void, reject: (reason: unknown) => void) =>
    {
        const child = spawn(Executable, [], {
            cwd: Root,
            env: {
                ...process.env,
                BEDFORM_LAUNCHER_SELF_TEST: reportPath,
                BEDFORM_LAUNCHER_STATE_DIR: stateDirectory
            },
            stdio: "inherit"
        });
        const timer = setTimeout(() =>
        {
            console.error(`The launcher did not report within ${ String(TimeoutMilliseconds / 1_000) } s.`);
            child.kill();
        }, TimeoutMilliseconds);
        child.on("error", reject);
        child.on("exit", (code: number | null) =>
        {
            clearTimeout(timer);
            resolve(code);
        });
    });
}

step(process.execPath, [ TauriCli, "build", "--debug", "--no-bundle" ]);

const scratch = await mkdtemp(join(tmpdir(), "bedform-launcher-self-test-"));
try
{
    const reportPath = join(scratch, "report.json");
    const exitCode = await launch(reportPath, join(scratch, "state"));
    const report = JSON.parse(await readFile(reportPath, "utf8")) as Report;
    for (const check of report.checks)
    {
        console.log(`${ check.passed ? "PASS" : "FAIL" } ${ check.name }: ${ check.detail }`);
    }

    if (!report.passed || exitCode !== 0)
    {
        console.error(`Self-test failed (exit code ${ String(exitCode) }).`);
        process.exitCode = 1;
    }
    else
    {
        console.log("Self-test passed: frontend → Tauri → CXX → C++ request and event path verified.");
    }
}
finally
{
    await rm(scratch, {
        force: true,
        recursive: true
    });
}
