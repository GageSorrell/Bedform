/**
 * Prepares a self-contained flat Bedrock world for inspecting action-bar input glyphs.
 *
 * @module @sorrell/input-glyph-demo/Tool/Demonstration
 *
 * @file      Demonstration.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDemonstration } from "../../../Script/Deprecated/Demonstration/Source/create.mts";
import { WorldFixture } from "../../../Script/WorldFixture.mts";

const Root = fileURLToPath(new URL("../", import.meta.url));
const world = path.join(Root, "dist", "template");
await mkdir(world, { recursive: true });
await writeFile(path.join(world, "level.dat"), WorldFixture());

await createDemonstration({
    addon: Root,
    bds: process.env.BDS_PATH ?? "C:/MineCraft/Server",
    behaviorPacks: [ path.join(Root, "Behavior") ],
    config: {
        "content-log-console-output-enabled": true,
        "tick-distance": 4,
        "max-players": 4,
        transport: "nethernet",
        "view-distance": 6
    },
    description: "Native Bedrock input-key glyphs in the player HUD",
    descriptor: "input-glyph",
    instructions: "Join with keyboard and mouse to inspect the movement, jump, sneak, use, and attack glyphs above the hotbar.",
    name: "Input Glyph Demo",
    port: 19133,
    portV6: 19134,
    readyMarker: "Input Glyph Demo ready",
    world
});
