/**
 * Builds the phone input demonstration behavior pack for one mode and stages BedformCanvas's packs
 * beside it.
 *
 * @module @sorrell/phone-input-demo/Tool/Build
 *
 * @file      Build.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { Build as BuildCanvas } from "../../BedformCanvas/Tool/Build.mts";
import type { DemoMode } from "../Script/Mode.ts";
import { build } from "esbuild";
import path from "node:path";
import { unzipSync } from "fflate";

/**
 * Root of this demonstration add-on.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Root = fileURLToPath(new URL("../", import.meta.url));

/**
 * The repository's Package directory, whose sources are bundled directly.
 *
 * @category Constant
 * @since 1.0.0
 */
const Packages = path.join(Root, "../../Package");

/**
 * Fixed identities of the demonstration behavior pack. Both modes share them, so one world can load
 * whichever mode was built last.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Identity = Object.freeze({ Behavior: "0e7c4f2a-6b1d-4d8e-9a35-c2f81b6d4e07",
    BehaviorData: "7a1d93e5-4c2b-48f6-b0e7-5d9c3a2f1b84",
    BehaviorScript: "c4e82b16-9f3a-4d57-a6c1-8b0e2d7f5a39" } as const);

/**
 * Directories of the three packs the demonstration server loads.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Packs
{
    readonly CanvasBehavior: string;
    readonly CanvasResource: string;
    readonly Behavior: string;
}

/**
 * Reads a mode argument.
 *
 * @throws { Error } If the value is neither "text" nor "image".
 *
 * @category Parsing
 * @since 1.0.0
 */
export function ParseMode(value: string | undefined): DemoMode
{
    if (value !== "text" && value !== "image")
    {
        throw new Error("Pass --mode text or --mode image.");
    }

    return value;
}

/**
 * Writes formatted JSON, creating its directory.
 *
 * @category Serialization
 * @since 1.0.0
 */
async function Json(file: string, value: unknown): Promise<void>
{
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Builds fresh pack directories under dist for the mode and returns their paths. A nonempty
 * PHONE_INPUT_RELAY_URL environment variable replaces the hosted relay. Phone input needs the beta
 * `@minecraft/server-net` module, so the world must enable the Beta APIs experiment.
 *
 * @category Serialization
 * @since 1.0.0
 */
export async function Build(mode: DemoMode): Promise<Packs>
{
    const dist = path.join(Root, "dist");
    const packs: Packs = { Behavior: path.join(dist, "behavior"),
        CanvasBehavior: path.join(dist, "canvas-behavior"),
        CanvasResource: path.join(dist, "canvas-resource") };
    for (const directory of Object.values(packs))
    {
        await rm(directory, { force: true,
            recursive: true });
    }

    const canvas = unzipSync(await readFile(await BuildCanvas(path.join(dist, "canvas"))));
    const references: Record<string, { uuid: string;
        version: Array<number>; }> = {};
    for (const [ archive, target ] of [ [ "bedform-canvas-bp.mcpack", packs.CanvasBehavior ],
        [ "bedform-canvas-rp.mcpack", packs.CanvasResource ] ])
    {
        const files = unzipSync(canvas[archive]);
        for (const [ name, bytes ] of Object.entries(files))
        {
            await mkdir(path.dirname(path.join(target, name)), { recursive: true });
            await writeFile(path.join(target, name), bytes);
        }

        const manifest = JSON.parse(Buffer.from(files["manifest.json"]).toString());
        references[archive] = { uuid: manifest.header.uuid,
            version: manifest.header.version };
    }

    const version = JSON.parse(await readFile(path.join(Root, "package.json"), "utf8")).version
        .split(".").map(Number);
    await Json(path.join(packs.Behavior, "manifest.json"), {
        dependencies: [ references["bedform-canvas-bp.mcpack"],
            { module_name: "@minecraft/server",
                version: "2.10.0" },
            { module_name: "@minecraft/server-net",
                version: "1.0.0-beta" } ],
        format_version: 2,
        header: { description: "Bedform phone input: live phone typing or a phone photo on spatial widgets",
            min_engine_version: [ 1, 26, 60 ],
            name: "Phone Input Demo",
            uuid: Identity.Behavior,
            version },
        modules: [ { type: "data",
            uuid: Identity.BehaviorData,
            version },
        { entry: "scripts/main.js",
            language: "javascript",
            type: "script",
            uuid: Identity.BehaviorScript,
            version } ]
    });
    await build({ absWorkingDir: Root,
        alias: { "@bedform/server-net": path.join(Packages, "ServerNet/Source/index.ts"),
            "bedform/Canvas/Surface": path.join(Packages, "Bedform/Source/Canvas/Surface.ts") },
        bundle: true,
        define: { PhoneInputDemoMode: JSON.stringify(mode),
            PhoneInputDemoRelayUrl: JSON.stringify(process.env.PHONE_INPUT_RELAY_URL ?? "") },
        entryPoints: [ "Script/Main.ts" ],
        external: [ "@minecraft/server", "@minecraft/server-net" ],
        format: "esm",
        legalComments: "none",
        logLevel: "warning",
        outfile: path.join(packs.Behavior, "scripts/main.js"),
        platform: "neutral",
        target: "es2022" });
    return packs;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
{
    const index = process.argv.indexOf("--mode");
    console.log(await Build(ParseMode(index < 0 ? "text" : process.argv[index + 1])));
}
