/**
 * Builds the phone input demonstration for one mode, creates its BDS server on first use or refreshes
 * the server's packs afterwards, and launches it on port 19133 (IPv6 19134).
 *
 * @module @sorrell/phone-input-demo/Tool/Start
 *
 * @file      Start.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { Build, ParseMode, Root } from "./Build.mts";
import { DemoFiles, assertStopped, createDemonstration, exists }
    from "../../../Script/Deprecated/Demonstration/Source/create.mts";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import type { DemoMode } from "../Script/Mode.ts";
import { Marker } from "../Script/Keys.ts";
import { WorldFixture } from "../../../Script/WorldFixture.mts";
import path from "node:path";
import { startDemonstration } from "../../../Script/Deprecated/Demonstration/Source/start.mts";

/**
 * The world and server directory names.
 *
 * @category Constant
 * @since 1.0.0
 */
const Descriptor = "phone-input";

/**
 * The server directory, shared by both modes.
 *
 * @category Constant
 * @since 1.0.0
 */
const Server = path.join(Root, "Demonstration", Descriptor, "server");

/**
 * How to pair a phone, which both modes print first.
 *
 * @category Constant
 * @since 1.0.0
 */
const Pairing = "Accept the resource packs. You spawn facing the phone input prompt. Scan its QR code " +
    "with your phone, or open bedform.dev and enter the code. Walk within three blocks of the prompt " +
    "and press Approve (Use with an empty hand) once your phone shows the same four digits. ";

/**
 * What the launcher prints for each mode once the server is ready.
 *
 * @category Constant
 * @since 1.0.0
 */
const Text: Readonly<Record<DemoMode, { readonly Description: string;
    readonly Instructions: string; }>> = Object.freeze({
    image: {
        Description: "Bedform phone input: a photo from your phone drawn by the spatial Image widget",
        Instructions: Pairing + "Choose or take a photo on your phone and send it. It appears on the " +
            "right at 128 samples across (64 by 32 octant cells for a square photo). Request another " +
            "with the button below the prompt or /scriptevent phone_input_demo:restart."
    },
    text: {
        Description: "Bedform phone input: live typing from your phone shown on a spatial widget",
        Instructions: Pairing + "A panel appears on the right and shows what you type on your phone as " +
            "you type it. Get a new code with the button below the prompt or " +
            "/scriptevent phone_input_demo:restart."
    }
});

/**
 * A pack's UUID and version from its manifest.
 *
 * @category Model
 * @since 1.0.0
 */
interface Reference
{
    readonly Uuid: string;
    readonly Version: ReadonlyArray<number>;
    readonly ScriptModule: string | undefined;
    readonly Modules: ReadonlyArray<string>;
}

/**
 * Reads the identity, script module and native module dependencies of a built pack.
 *
 * @category Parsing
 * @since 1.0.0
 */
async function ReferenceOf(pack: string): Promise<Reference>
{
    const manifest = JSON.parse(await readFile(path.join(pack, "manifest.json"), "utf8"));
    return { Modules: (manifest.dependencies ?? [])
        .filter((dependency: { module_name?: string }) => dependency.module_name !== undefined)
        .map((dependency: { module_name: string }) => dependency.module_name),
    ScriptModule: (manifest.modules ?? []).find((module: { type: string }) => module.type === "script")?.uuid,
    Uuid: manifest.header.uuid,
    Version: manifest.header.version };
}

/**
 * Replaces an existing, stopped server's packs with fresh builds and points its world at them.
 *
 * @category Running
 * @since 1.0.0
 */
async function Refresh(behavior: ReadonlyArray<string>, resource: ReadonlyArray<string>, mode: DemoMode):
Promise<void>
{
    await assertStopped(Server);
    const world = path.join(Server, "worlds", Descriptor);
    for (const [ kind, packs ] of [ [ "behavior_packs", behavior ], [ "resource_packs", resource ] ] as const)
    {
        const references: Array<Reference> = [];
        for (const pack of packs)
        {
            const reference = await ReferenceOf(pack);
            const target = path.join(Server, kind, reference.Uuid);
            await rm(target, { force: true,
                recursive: true });
            await cp(pack, target, { recursive: true });
            if (reference.ScriptModule !== undefined)
            {
                const configuration = path.join(Server, "config", reference.ScriptModule);
                await mkdir(configuration, { recursive: true });
                await writeFile(path.join(configuration, "permissions.json"),
                    JSON.stringify({ allowed_modules: reference.Modules }));
            }

            references.push(reference);
        }

        await writeFile(path.join(world, `world_${kind}.json`), JSON.stringify(references.map(
            (reference: Reference) => ({ pack_id: reference.Uuid,
                version: reference.Version })
        ), null, 2) + "\n");
    }

    const file = path.join(Server, DemoFiles.Metadata);
    const metadata = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...metadata,
        description: Text[mode].Description,
        instructions: Text[mode].Instructions }, null, 2) + "\n");
}

const flag = process.argv.indexOf("--mode");
const mode = ParseMode(flag < 0 ? undefined : process.argv[flag + 1]);
const packs = await Build(mode);
const behavior = [ packs.CanvasBehavior, packs.Behavior ];
const resource = [ packs.CanvasResource ];
if (await exists(path.join(Server, DemoFiles.Metadata)))
{
    await Refresh(behavior, resource, mode);
}
else
{
    const template = path.join(Root, "dist/template");
    await rm(template, { force: true,
        recursive: true });
    await mkdir(template, { recursive: true });
    await writeFile(path.join(template, "level.dat"), WorldFixture(true));
    await createDemonstration({
        addon: Root,
        bds: process.env.BDS_PATH ?? "C:/MineCraft/Server",
        behaviorPacks: behavior,
        config: { "content-log-console-output-enabled": true,
            "content-log-file-enabled": true,
            "default-player-permission-level": "operator",
            "tick-distance": 4,
            transport: "nethernet",
            "view-distance": 8 },
        description: Text[mode].Description,
        descriptor: Descriptor,
        instructions: Text[mode].Instructions,
        name: "Phone Input Demo",
        port: 19133,
        portV6: 19134,
        readyMarker: Marker.Ready,
        resourcePacks: resource,
        world: template
    });
}

console.log(`Phone input demonstration mode: ${mode}`);
await startDemonstration({ server: Server,
    stopAfterReady: process.argv.includes("--stop-after-ready") });
