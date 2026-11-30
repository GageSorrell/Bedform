/**
 * Configures, builds and tests the C++23 native core with CMake in the fixed build directory
 * `Intermediate/Native`, treating warnings in Bedform sources as errors.
 *
 * @module @bedform/application/Tool/Native
 *
 * @file      Native.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const Root = fileURLToPath(new URL("../", import.meta.url));
const BuildDirectory = "Intermediate/Native";
const Configuration = "Release";

/**
 * Runs a command in the workspace root, inheriting output, and exits on failure.
 *
 * @category Tools
 * @since 1.0.0
 */
function run(command: string, args: ReadonlyArray<string>): void
{
    console.log(`> ${ command } ${ args.join(" ") }`);
    const result = spawnSync(command, args, {
        cwd: Root,
        stdio: "inherit"
    });
    if (result.status !== 0)
    {
        process.exit(result.status ?? 1);
    }
}

/**
 * Configures the CMake build.
 *
 * @category Tools
 * @since 1.0.0
 */
function configure(): void
{
    run("cmake", [
        "-S",
        "Native",
        "-B",
        BuildDirectory,
        `-DCMAKE_BUILD_TYPE=${ Configuration }`,
        "-DBEDFORM_NATIVE_WERROR=ON"
    ]);
}

/**
 * Builds the core, the agent and the native tests.
 *
 * @category Tools
 * @since 1.0.0
 */
function build(): void
{
    configure();
    run("cmake", [ "--build", BuildDirectory, "--config", Configuration, "--parallel" ]);
}

/**
 * Builds, then runs the native tests through CTest.
 *
 * @category Tools
 * @since 1.0.0
 */
function test(): void
{
    build();
    run("ctest", [ "--test-dir", BuildDirectory, "--build-config", Configuration, "--output-on-failure" ]);
}

const Actions: Readonly<Record<string, () => void>> = {
    build,
    configure,
    test
};

const action = Actions[process.argv[2] ?? ""];
if (action === undefined)
{
    console.error("usage: Native.mts configure | build | test");
    process.exit(2);
}

action();
