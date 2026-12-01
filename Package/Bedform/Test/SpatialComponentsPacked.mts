/**
 * Qualifies installed spatial JSX child contracts and committed layout in both JSX modes.
 *
 * @module bedform/Test/SpatialComponentsPacked
 *
 * @file      SpatialComponentsPacked.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* Consumer configuration and fixtures retain behavioral order. */

/* eslint-disable sort-keys, @typescript-eslint/typedef */

import { Realm, Scene } from "./SpatialRuntimeHarness.mjs";
import { cp, writeFile } from "node:fs/promises";
import type { ComponentType } from "../Source/Spatial/React/index.js";
import { Kind } from "../Source/Spatial/Internal/ComponentKind.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * Compiles positive and negative consumers using only the independently installed archive.
 *
 * @category Testing
 * @since 1.0.0
 */
export async function VerifyPackedComponents(directory: string): Promise<void>
{
    await cp(
        new URL("./SpatialComponents.tsx", import.meta.url),
        path.join(directory, "SpatialComponents.tsx")
    );
    await writeFile(
        path.join(directory, "SpatialComponents.tsconfig.json"),
        JSON.stringify({
            compilerOptions: {
                target: "ES2022",
                lib: [ "ES2022" ],
                types: [],
                strict: true,
                module: "NodeNext",
                moduleResolution: "NodeNext",
                jsxImportSource: "bedform/Spatial/React"
            },
            files: [ "SpatialComponents.tsx" ]
        })
    );
    for (const mode of [ "react-jsx", "react-jsxdev" ])
    {
        execFileSync(
            process.execPath,
            [
                fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url)),
                "-p",
                "SpatialComponents.tsconfig.json",
                "--jsx",
                mode,
                "--outDir",
                `components-${mode}`
            ],
            { cwd: directory,
                encoding: "utf8" }
        );
        const api = await Realm(
            "export * as Frames from \"bedform/Canvas/Frame\";\n" +
                "export * as Renderer from \"bedform/Spatial/Renderer\";\n" +
                "export * as NativeText from \"bedform/Spatial/Text\";\n" +
                "export * as React from \"bedform/Spatial/React\";\n" +
                "export * as Spatial from \"bedform/Spatial\";\n" +
                `export { InvalidFrame, Sample } from "./components-${mode}/SpatialComponents.js";`,
            directory
        );
        const scene = new Scene();
        const viewer = { id: "packed-layout",
            isValid: true };
        scene.Players = [ viewer ];
        const runtime = scene.Start(api.Renderer, { Surface: { ...scene.Factory,
            CustomHost: false } });
        const root = api.Renderer.CreateRoot(runtime, { Player: viewer });
        try
        {
            const { Frames, InvalidFrame, Sample } = api as typeof api & {
                Frames: typeof import("../Source/Canvas/Frame.js");
                InvalidFrame: ComponentType;
                Sample: ComponentType;
            };
            root.Render(api.React.createElement(Sample));
            await scene.System.Until(() => root.Layout !== undefined);
            assert.equal(root.Layout!.Views.length, 2);
            assert.ok(root.Layout!.Items.some((item) => item.Text?.Value === "Action now"));
            assert.ok(root.Layout!.Items.some((item) => item.RequiredItems.includes("minecraft:stick")));
            const initial = root.Layout!;
            const button = initial.Items.find((item) => item.Type === Kind.Button)!;
            assert.equal(button.Props.appearance, "raised");
            assert.equal(button.Bounds.Width, 128);
            assert.equal(button.Bounds.Height, 26);
            const panel = initial.Items.find((item) => item.Type === Kind.TitledPanel)!;
            assert.equal(Frames.FrameSprites("furnace", panel.Bounds).length, 9);
            const title = initial.Items.find((item) => item.Text?.Value === "Inventory")!;
            const content = initial.Items.find((item) => item.Type === Kind.Content)!;
            assert.equal(title.Bounds.X + title.Bounds.Width / 2, panel.Bounds.X + panel.Bounds.Width / 2);
            assert.equal(content.Props.BackgroundColor, "#00000080");
            const tabs = initial.Items.filter((item) => item.Type === Kind.TabButton);
            assert.deepEqual(
                Array.from(tabs, (tab) => tab.Props.appearance),
                [ "recipe", "subtle", "subtle" ]
            );
            assert.ok(root.Layout!.Views.every((view) => view.LayerDepth === 0.03));
            assert.ok(root.Layout!.Items.some((item) => item.Depth > 0));
            await scene.System.Until(() => scene.Sessions[0]?.Frames.at(-1)?.Layout === root.Layout);
            const frame = scene.Sessions[0]!.Frames.at(-1)!;
            assert.equal(frame.Layout, root.Layout);
            assert.equal(api.Spatial.Components.Text.name, "Text");
            assert.equal(typeof api.Spatial.Form.useField, "function");
            assert.equal(typeof (api as unknown as {
                NativeText: typeof import("../Source/Spatial/Text.js");
            }).NativeText.CreateSurface, "function");
            assert.ok(
                api.Spatial.Layout.HitTest(root.Layout!, root.Layout!.Views[0]!.Id, { X: 1,
                    Y: 1 })
                    .length
            );
            assert.deepEqual(scene.Errors, []);
            const field = initial.Items.find((item) => item.Text?.Value === "Player name")!;
            const formInput = initial.Items.find((item) => item.Type === Kind.Input)!;
            assert.equal(formInput.ParentId, field.ParentId);
            const submit = initial.Items.find((item) => item.Type === Kind.Button && item.Id !== button.Id)!;
            const onSubmit = submit.Props.OnActivate;
            assert.ok(typeof onSubmit === "function");
            onSubmit({ Kind: "activate",
                TargetId: submit.Id,
                ViewerId: viewer.id });
            await scene.System.Until(() =>
                root.Layout?.Items.some((item) => item.Text?.Value === "Error — Enter a name") === true
            );
            for (const [ tab, selected ] of [ [ tabs[0]!, true ], [ tabs[2]!, false ] ] as const)
            {
                const activate = tab.Props.OnActivate;
                assert.ok(typeof activate === "function");
                activate({ Kind: "activate",
                    TargetId: tab.Id,
                    ViewerId: viewer.id });
                await scene.System.Until(() =>
                    root.Layout?.Items.find((item) => item.Id === tabs[0]!.Id)?.Props.Selected === selected
                );
            }

            root.Render(api.React.createElement(InvalidFrame));
            await scene.System.Until(() =>
                scene.Errors.some((error) => String(error.Cause).includes("top-level"))
            );
            assert.ok(!root.Layout?.Items.some((item) => item.Type === Kind.FramedPanel));
        }
        finally
        {
            await runtime.Dispose();
        }

        assert.equal(scene.System.Timers.size, 0);
        api.CheckGlobals();
    }
}
