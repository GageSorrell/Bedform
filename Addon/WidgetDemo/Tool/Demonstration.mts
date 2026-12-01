/**
 * Prepares an isolated, persistent BDS world for trying the spatial widgets built so far.
 *
 * @module @sorrell/widget-demo/Tool/Demonstration
 *
 * @file      Demonstration.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { Build, Root } from "./Build.mts";
import { readFile, writeFile } from "node:fs/promises";
import { Marker } from "../Script/Keys.ts";
import { createDemonstration } from "../../../Script/Deprecated/Demonstration/Source/create.mts";
import path from "node:path";
import { prepareWorld } from "../../../Script/Deprecated/Demonstration/Source/world.mts";

const packs = await Build();
const result = await createDemonstration({
    addon: Root,
    bds: process.env.BDS_PATH ?? "C:/MineCraft/Server",
    behaviorPacks: [ packs.CanvasBehavior, packs.Behavior ],
    config: { "content-log-console-output-enabled": true,
        "content-log-file-enabled": true,
        "default-player-permission-level": "operator",
        "tick-distance": 4,
        transport: "nethernet",
        "view-distance": 8 },
    description: "Bedform spatial widget and text client acceptance world",
    descriptor: "widgets",
    instructions: "Accept the resource packs and browse the framed showcases on the stone strip " +
        "south of spawn. At Path and Edge, use the arrowhead to move the end of the curve. " +
        "At Modal, use Reset... to open the counter reset dialog. " +
        "The original demo is north of spawn, with Use test at Z -102.5. Within three blocks, " +
        "aim at either button and press Use with an empty hand. Then equip the supplied bow, hold Use " +
        "on a button, and release while still looking at it. Both routes increment the shared counter " +
        "when delivered. In the back row, drag the slider or the scroll track with your bow. The " +
        "status panel is private to you. Between Access and Controls, cycle the last Inventory slot. " +
        "Beyond Frame layout, use HUD bars to compare six meters " +
        "with adjustable values and maximums.",
    name: "Spatial Widgets Demo",
    port: 19133,
    portV6: 19134,
    readyMarker: Marker.Ready,
    resourcePacks: [ packs.CanvasResource, packs.Resource ],
    world: path.join(Root, "TestWorld")
});
const level = path.join(result.server, "worlds/widgets/level.dat");
await writeFile(level, prepareWorld(await readFile(level)));
await writeFile(path.join(result.server, "Start Demonstration.cmd"),
    "@echo off\r\ncd /d \"%~dp0\"\r\n" +
    "echo Join Minecraft Bedrock on port 19133. Type stop to save and shut down.\r\n" +
    "bedrock_server.exe\r\npause\r\n");
await writeFile(path.join(Root, "dist/demonstration-build.json"), JSON.stringify(result, null, 2) + "\n");
console.log(result);
