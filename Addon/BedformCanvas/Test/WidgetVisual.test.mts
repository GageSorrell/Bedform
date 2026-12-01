/**
 * Evaluates generated Canvas widget motion and skin selection at client frame intervals.
 *
 * @module bedform-canvas/Test/WidgetVisual.test
 *
 * @file      WidgetVisual.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Layout from "../../../Package/Bedform/Source/Spatial/Layout.js";
import * as Pointer from "../../../Package/Bedform/Source/Spatial/Pointer.js";
import { EntityProperty, FocusProperty } from "../Public/WidgetVisual.ts";
import { GenerateWidgets } from "../Tool/WidgetArt.mts";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";
import assert from "node:assert/strict";
import test from "node:test";

const Molang = (await import(import.meta.resolve("molangjs/dist/molang.esm.js")))
    .default as typeof import("molangjs").default;
const Assets = GenerateWidgets(true);
const Resource = "resource_packs/bedform_canvas/";

/**
 * Parses the exact resource document shipped in the archive.
 *
 * @category Testing
 * @since 1.0.3
 */
function Asset(name: string): ReturnType<typeof JSON.parse>
{
    return JSON.parse(Buffer.from(Assets.get(Resource + name)!).toString("utf8"));
}

/**
 * Executes the shipped expressions against mocked synchronized query values.
 *
 * @category Testing
 * @since 1.0.3
 */
function FrameDriver()
{
    const parser = new Molang();
    const properties = new Map<string, number>();
    let delta = 0;
    parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>) =>
    {
        if (key === "query.property")
        {
            return properties.get(String(args?.[0])) ?? 0;
        }

        assert.equal(key, "query.delta_time");
        return delta;
    };

    const scripts = Asset("entity/widget_visual_toggle.entity.json")["minecraft:client_entity"]
        .description.scripts;
    for (const expression of scripts.initialize)
    {
        parser.parse(expression);
    }

    return { Parser: parser,
        Properties: properties,
        Step: (seconds: number): number =>
        {
            delta = seconds;
            for (const expression of scripts.pre_animation)
            {
                parser.parse(expression);
            }

            return parser.parse("v.thumb");
        } };
}

test("the generated Toggle advances per frame and reverses from the current pose", () =>
{
    const driver = FrameDriver();
    const { Properties, Step } = driver;
    const mark = (checked: number): void =>
    {
        Properties.set(EntityProperty.Checked, checked);
    };

    const near = (actual: number, expected: number): void =>
    {
        assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} differs from ${expected}`);
    };

    mark(1);
    near(Step(1 / 60), 1);
    Properties.set(EntityProperty.Ready, 1);
    near(Step(1 / 60), 1);
    mark(0);
    near(Step(1 / 60), 1);
    const first = Step(1 / 60);
    const second = Step(1 / 60);
    assert.ok(second < first && first < 1);
    mark(1);
    near(Step(1 / 60), second);
    assert.ok(Step(1 / 144) > second);

    for (const fps of [ 60, 144 ])
    {
        const fresh = FrameDriver();
        fresh.Properties.set(EntityProperty.Ready, 1);
        near(fresh.Step(0), 0);
        fresh.Properties.set(EntityProperty.Checked, 1);
        near(fresh.Step(0), 0);
        for (let i = 0; i < Math.floor(0.15 * fps); i++)
        {
            fresh.Step(1 / fps);
        }

        near(fresh.Step(0.15 - Math.floor(0.15 * fps) / fps), 1);
        for (const expected of [ 0.88, 1, 0.96, 1 ])
        {
            near(fresh.Step(0.05), expected);
        }
    }
});

test("the Toggle thumb render pass selects distinct normal, hovered, pressed and disabled skins", () =>
{
    const { Parser, Properties } = FrameDriver();
    const controller = Asset("render_controllers/widget_visual_toggle.json").render_controllers[
        "controller.render.bedform_canvas.widget_visual_toggle_thumb"];
    const expression = controller.textures[0].match(/\[(.*)\]/u)[1];
    for (const [ index, field ] of [ undefined, EntityProperty.Hovered, EntityProperty.Pressed,
        EntityProperty.Disabled ].entries())
    {
        if (field)
        {
            Properties.set(field, 1);
        }

        assert.equal(Parser.parse(expression), index);
    }

    const names = controller.arrays.textures["Array.skins"] as Array<string>;
    const entity = Asset("entity/widget_visual_toggle.entity.json")["minecraft:client_entity"];
    const textures = entity.description.textures;
    const skins = names.map((name: string) =>
        Buffer.from(Assets.get(Resource + textures[name.split(".")[1]] + ".tga")!).toString("hex"));
    assert.equal(new Set(skins).size, 4);
});

const ButtonStyles = [ "normal", "hover", "pressed", "disabled" ] as const;
const ButtonEntity = Asset("entity/widget_visual_button.entity.json")["minecraft:client_entity"].description;
const ButtonBones = Asset("animations/widget_visual_button.animation.json").animations[
    "animation.bedform_canvas.widget_visual_button"].bones;

test("one Button bone shows at a time with fixed atlas UVs and authoritative style precedence", () =>
{
    const { Parser, Properties } = FrameDriver();
    const controller = Asset("render_controllers/widget_visual_button.json").render_controllers[
        "controller.render.bedform_canvas.widget_visual_button"];
    assert.deepEqual(controller.textures, [ "Texture.default" ]);
    assert.deepEqual(Object.keys(ButtonEntity.textures), [ "default" ]);
    const model = Asset("models/entity/widget_visual_button.geo.json")["minecraft:geometry"][0];
    assert.equal(model.description.texture_width, 64);
    assert.equal(model.description.texture_height, 16);
    const atlas = Buffer.from(Assets.get(`${Resource}${ButtonEntity.textures.default}.tga`)!);
    assert.equal(atlas.readUInt16LE(12), 64);
    assert.equal(atlas.readUInt16LE(14), 16);
    const atlasSkins = new Set<string>();
    for (const [ index, field ] of [ undefined, EntityProperty.Hovered, EntityProperty.Pressed,
        EntityProperty.Disabled ].entries())
    {
        if (field)
        {
            Properties.set(field, 1);
        }

        for (const expression of ButtonEntity.scripts.pre_animation)
        {
            Parser.parse(expression);
        }

        for (const [ bone, style ] of ButtonStyles.entries())
        {
            assert.equal(Parser.parse(ButtonBones[style].scale), Number(bone === index));
        }

        const face = model.bones[index + 1];
        assert.equal(face.name, ButtonStyles[index]);
        assert.equal(face.parent, "size");
        assert.deepEqual(face.cubes[0].uv.north, { uv: [ index * 16, 0 ],
            uv_size: [ 16, 16 ] });
        const rows = Array.from({ length: 16 }, (_: unknown, row: number) =>
        {
            const offset = 18 + (row * 64 + index * 16) * 4;
            return atlas.subarray(offset, offset + 16 * 4);
        });
        atlasSkins.add(Buffer.concat(rows).toString("hex"));
    }

    assert.equal(atlasSkins.size, ButtonStyles.length);
});

test("idle Toggle textures retain a one-pixel inset edge on the face and track", () =>
{
    const prefix = `${Resource}textures/bedform_canvas/widget/widget_visual_toggle_`;
    const pixel = (skin: string, x: number, y: number): string =>
    {
        const texture = Assets.get(prefix + skin + ".tga")!;
        const offset = 18 + (y * 32 + x) * 4;
        return Buffer.from([ texture[offset + 2], texture[offset + 1], texture[offset] ]).toString("hex");
    };

    for (const [ x, y ] of [ [ 7, 17 ], [ 7, 28 ], [ 1, 22 ], [ 13, 22 ] ])
    {
        assert.equal(pixel("normal", x, y), "f0f1f2");
    }

    assert.equal(pixel("normal", 7, 18), "c6c8ca");
    assert.equal(pixel("normal", 7, 27), "c6c8ca");
    assert.equal(pixel("normal", 2, 22), "c6c8ca");
    assert.equal(pixel("normal", 12, 22), "c6c8ca");
    assert.equal(pixel("normal", 7, 29), "696d71");
    for (const [ skin, rim, face ] of [ [ "track0", "a0a1a4", "808184" ],
        [ "track6", "65964e", "39732d" ] ])
    {
        for (const [ x, y ] of [ [ 14, 1 ], [ 14, 12 ], [ 1, 7 ], [ 28, 7 ] ])
        {
            assert.equal(pixel(skin, x, y), rim);
        }

        for (const [ x, y ] of [ [ 14, 2 ], [ 14, 11 ], [ 2, 7 ], [ 27, 7 ] ])
        {
            assert.equal(pixel(skin, x, y), face);
        }
    }
});

test("the Toggle thumb uses the foreground plane and its animation only translates X", () =>
{
    const model = Asset("models/entity/widget_visual_toggle.geo.json")["minecraft:geometry"][0];
    const depth = (name: string): number =>
    {
        const bone = model.bones.find((entry: { readonly name: string }) => entry.name === name);
        return bone.cubes[0].origin[2];
    };

    assert.ok(depth("thumb") > depth("track"));
    const animation = Asset("animations/widget_visual_toggle.animation.json").animations[
        "animation.bedform_canvas.widget_visual_toggle"];
    assert.deepEqual(animation.bones.thumb.position.slice(1), [ 0, 0 ]);
});

/**
 * Converts a reference world vector to Bedrock pitch and yaw for mocked camera queries.
 *
 * @category Testing
 * @since 1.0.4
 */
function Angles({ x, y, z }: Vector): readonly [ number, number ]
{
    return [ -Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI, -Math.atan2(x, z) * 180 / Math.PI ];
}

/**
 * Runs one viewer's generated Button render logic for a committed actor and ray.
 *
 * @category Testing
 * @since 1.0.4
 */
function CameraStyle(): (view: Layout.View, item: Layout.Item, ray: Pointer.Ray, local?: boolean) => number
{
    const parser = new Molang();
    return (view: Layout.View, item: Layout.Item, ray: Pointer.Ray, local: boolean = true): number =>
    {
        const depth = item.Depth + 0.002;
        const actor = Layout.Project(view, { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 }, depth);
        const relative = { x: ray.Origin.x - actor.x,
            y: ray.Origin.y - actor.y,
            z: ray.Origin.z - actor.z };
        const eye = Angles(relative);
        const aim = Angles(ray.Direction);
        const properties: Record<string, number> = {
            [EntityProperty.Width]: item.Bounds.Width / view.PixelsPerBlock,
            [EntityProperty.Height]: item.Bounds.Height / view.PixelsPerBlock,
            [EntityProperty.Hovered]: 1,
            [FocusProperty.Depth]: depth,
            [FocusProperty.Local]: Number(local),
            [FocusProperty.Reach]: 3 };
        parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>): number =>
        {
            switch (key)
            {
                case "query.property":
                    return properties[String(args?.[0])] ?? 0;
                case "query.distance_from_camera":
                    return Math.hypot(relative.x, relative.y, relative.z);
                case "query.rotation_to_camera":
                    return eye[Number(args?.[0])];
                case "query.camera_rotation":
                    return aim[Number(args?.[0])];
                default:
                    throw new Error(`Unexpected query ${key}`);
            }
        };

        for (const expression of ButtonEntity.scripts.pre_animation)
        {
            parser.parse(expression);
        }

        const scales = ButtonStyles.map((style: typeof ButtonStyles[number]) =>
            parser.parse(ButtonBones[style].scale));
        assert.equal(scales.filter((scale: number) => scale === 1).length, 1);
        return scales.indexOf(1);
    };
}

test("client-local focus follows independent rays and agrees with Pointer for the unobstructed pair", () =>
{
    const layout = Layout.Compute([ { Children: [ { Children: [
        { Children: [],
            Hidden: false,
            Id: 3,
            Props: { Height: 12,
                Width: 20 },
            Type: Kind.Button },
        { Children: [],
            Hidden: false,
            Id: 4,
            Props: { Height: 12,
                Width: 20 },
            Type: Kind.Button }
    ],
    Hidden: false,
    Id: 2,
    Props: { Gap: 2 },
    Type: Kind.Row } ],
    Hidden: false,
    Id: 1,
    Props: { Dimension: "test:world",
        PixelsPerBlock: 20,
        Transform: { position: { x: 1.25,
            y: 2,
            z: 2.5 },
        rotation: { w: 0,
            x: 0,
            y: 1,
            z: 0 } },
        Width: 42 },
    Type: Kind.View } ]);
    const source = { Audience: [],
        Layout: layout };
    const view = layout.Views[0];
    const buttons = layout.Items.filter((item: Layout.Item) => item.Type === Kind.Button);
    const viewerA = CameraStyle();
    const viewerB = CameraStyle();
    const ray = (x: number, origin: Vector): Pointer.Ray =>
    {
        const hit = Layout.Project(view, { X: x,
            Y: 5 });
        return { Direction: { x: hit.x - origin.x,
            y: hit.y - origin.y,
            z: hit.z - origin.z },
        Origin: origin };
    };

    const front = { x: 0.6,
        y: 1.4,
        z: 0.4 };
    const compare = (style: ReturnType<typeof CameraStyle>, aim: Pointer.Ray): Array<number> =>
    {
        const expected = Pointer.Cast([ source ], aim, { Dimension: view.Dimension,
            Range: 3 })?.Control?.Id;
        const focused = buttons.filter((button: Layout.Item) => style(view, button, aim) === 1)
            .map((button: Layout.Item) => button.Id);
        assert.deepEqual(focused, expected === undefined ? [] : [ expected ]);
        return focused;
    };

    assert.deepEqual(compare(viewerA, ray(10, front)), [ 3 ]);
    assert.deepEqual(compare(viewerB, ray(30, { ...front,
        x: 0.1 })), [ 4 ]);
    assert.deepEqual(compare(viewerA, ray(21, front)), []);
    assert.deepEqual(compare(viewerA, ray(30, front)), [ 4 ]);
    assert.deepEqual(compare(viewerB, ray(10, { ...front,
        x: 0.1 })), [ 3 ]);
    compare(viewerA, ray(19.99, front));
    compare(viewerA, ray(20.01, front));
    compare(viewerA, ray(21.99, front));
    compare(viewerA, ray(22.01, front));
    compare(viewerA, ray(10, { ...front,
        z: 4 }));
    compare(viewerA, ray(10, { ...front,
        z: -2 }));
    assert.equal(viewerA(view, buttons[0], ray(21, front), false), 1);
});
