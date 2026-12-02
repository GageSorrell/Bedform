import { system, world } from "@minecraft/server";

const ActionBarText =
    "Move :_input_key.forward: :_input_key.left: :_input_key.back: :_input_key.right:" +
    "  |  Jump :_input_key.jump:  |  Sneak :_input_key.sneak:" +
    "  |  Use :_input_key.use:  |  Attack :_input_key.attack:";

world.afterEvents.playerSpawn.subscribe(({ player }) =>
{
    player.onScreenDisplay.setActionBar(ActionBarText);
});

// Keep the sample visible while players inspect it or switch input devices.
system.runInterval(() =>
{
    for (const player of world.getAllPlayers())
    {
        player.onScreenDisplay.setActionBar(ActionBarText);
    }
}, 20);

world.afterEvents.worldLoad.subscribe(() =>
{
    console.info("Input Glyph Demo ready");
});
