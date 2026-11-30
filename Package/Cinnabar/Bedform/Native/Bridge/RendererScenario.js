// Records native outcomes for the live host/renderer fixture.
import { GameMode, ItemStack, system, world } from "@minecraft/server";
import { register, spawnSimulatedPlayer } from "@minecraft/server-gametest";
import { CustomForm, ObservableString } from "@minecraft/server-ui";
import { ScriptEvent } from "./FixtureKeys.js";

let standalone;
let gameTest;
let testContext;
let target;
let hits = 0;

function report(stage, details = {}) {
    const players = world.getAllPlayers().map(player => ({ id: player.id, name: player.name }));
    console.warn(`BEDFORM_BRIDGE_FIXTURE ${JSON.stringify({ stage, players, tick: system.currentTick, ...details })}`);
}

function snapshot() {
    const inventory = standalone.getComponent("minecraft:inventory").container;
    return {
        position: standalone.location, rotation: standalone.getRotation(), slot: standalone.selectedSlotIndex,
        sneaking: standalone.isSneaking, sprinting: standalone.isSprinting, onGround: standalone.isOnGround,
        first: inventory.getItem(0)?.amount ?? 0, second: inventory.getItem(1)?.amount ?? 0,
        transferred: inventory.getItem(9)?.amount ?? 0, hits
    };
}

system.runTimeout(() => {
    standalone = spawnSimulatedPlayer({ dimension: world.getDimension("overworld"), x: 2.5, y: -59, z: 2.5 },
        "BridgeStandalone", GameMode.survival);
    const inventory = standalone.getComponent("minecraft:inventory").container;
    inventory.setItem(0, new ItemStack("minecraft:snowball", 4));
    inventory.setItem(1, new ItemStack("minecraft:stick", 3));
    report("standalone");
}, 30);

register("BedformBridge", "Native", test => {
    testContext = test;
    gameTest = test.spawnSimulatedPlayer({ x: 0, y: 1, z: 0 }, "BridgeGameTest", GameMode.creative);
    report("gameTest");
}).structureName("proof:bridge").maxTicks(12_000);

world.afterEvents.entityHitEntity.subscribe(({ damagingEntity, hitEntity }) => {
    if (damagingEntity.id === standalone?.id && hitEntity.id === target?.id) hits++;
});

async function showForm() {
    const text = new ObservableString("", { clientWritable: true });
    const form = new CustomForm(standalone, "Native renderer fixture");
    let submitted = false;
    form.textField("Message", text);
    for (let index = 0; index < 30; index++) form.label(`Scroll row ${index + 1}`);
    form.button("Submit", () => {
        submitted = true;
        form.close();
    });
    report("formOpening");
    await form.show();
    report("formClosed", { submitted, text: text.getData() });
}

system.afterEvents.scriptEventReceive.subscribe(event => {
    if (event.id !== ScriptEvent.Test) return;
    const { message } = event;
    if (message.startsWith("sample ")) {
        report(message, snapshot());
        return;
    }
    switch (message) {
        case "title": {
            const timing = { fadeInDuration: 0, stayDuration: 200, fadeOutDuration: 0 };
            standalone.onScreenDisplay.setTitle("Hidden standalone", timing);
            gameTest.onScreenDisplay.setTitle("Visible GameTest", timing);
            break;
        }
        case "attackTarget": {
            const { x, y, z } = standalone.location;
            const view = standalone.getViewDirection();
            target = standalone.dimension.spawnEntity("minecraft:armor_stand",
                { x: x + view.x * 1.5, y, z: z + view.z * 1.5 });
            report(message);
            break;
        }
        case "nativeMove": standalone.move(0, 1, 1); report(message); break;
        case "form": void showForm().catch(error => report("formError", { message: String(error) })); break;
        case "death": standalone.kill(); break;
        case "respawn": standalone.respawn(); break;
        case "nether": standalone.teleport({ x: 0.5, y: 64, z: 0.5 }, { dimension: world.getDimension("nether") }); break;
        case "endTest": testContext.succeed(); break;
    }
});
