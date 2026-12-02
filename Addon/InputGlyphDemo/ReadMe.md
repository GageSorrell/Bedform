# Input Glyph Demo

Join this flat creative world with a keyboard and mouse. The HUD action bar above the hotbar shows regular labels alongside Bedrock's `:_input_key.*:` tokens for movement, jump, sneak, use, and attack. The text appears on spawn and refreshes once a second, so you can inspect it or switch input devices.

From the repository root, prepare and start the demo:

```powershell
$env:BDS_PATH = 'C:/path/to/extracted/bedrock-server'
npm run demo:prepare --workspace @sorrell/input-glyph-demo
npm run demo:input-glyph --workspace @sorrell/input-glyph-demo
```

`BDS_PATH` defaults to `C:/MineCraft/Server`. Use a Bedrock Dedicated Server version compatible with your client. Preparation copies the runtime and creates an isolated world in `Demonstration/input-glyph/server`. You can also start the prepared server by running `bedrock_server.exe` from that directory.

In Minecraft Bedrock, use the address printed by the launcher and port **19133** for IPv4 or **19134** for IPv6. Stop any other Bedform demonstration server first, since the demos share these ports.
