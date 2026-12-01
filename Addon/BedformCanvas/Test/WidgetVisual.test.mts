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
import { EntityProperty, FocusProperty, HiddenSkin, SkinProperty, SliderMode, SliderProperty, WidgetSkin }
    from "../Public/WidgetVisual.ts";
import { GenerateWidgets, Sources } from "../Tool/WidgetArt.mts";
import { Sample as SampleSlider, Motion as SliderTiming } from "../Public/SliderMotion.ts";
import { Kind } from "../../../Package/Bedform/Source/Spatial/Internal/ComponentKind.js";
import { PNG } from "pngjs";
import type { Vector } from "../../../Package/Bedform/Source/Spatial/ComponentTypes.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    const { Parser, Properties, Step } = FrameDriver();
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

        Step(1 / 60);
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

test("every float actor property declares a non-integral default and range that BDS accepts", () =>
{
    for (const slug of [ "widget_visual_button", "widget_visual_skin", "widget_visual_toggle" ])
    {
        const file = Assets.get(`behavior_packs/bedform_canvas/entities/${slug}.json`)!;
        const properties = JSON.parse(Buffer.from(file).toString("utf8"))["minecraft:entity"]
            .description.properties;
        let floats = 0;
        for (const key of Object.keys(properties))
        {
            if (properties[key].type === "float")
            {
                floats++;
                for (const value of [ properties[key].default, ...properties[key].range ])
                {
                    assert.ok(typeof value === "number" && !Number.isInteger(value),
                        `${slug} ${key} ${value}`);
                }
            }
        }

        assert.ok(floats >= 8);
    }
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

test("the generated Toggle leaves the current digit uncovered at both settled endpoints", () =>
{
    const slug = "widget_visual_toggle";
    const animation = Asset(`animations/${slug}.animation.json`).animations[
        `animation.bedform_canvas.${slug}`];
    const model = Asset(`models/entity/${slug}.geo.json`)["minecraft:geometry"][0];
    const [ , trackBone, thumbBone ] = model.bones;
    const track = trackBone.cubes[0];
    const thumb = thumbBone.cubes[0];
    const driver = FrameDriver();
    driver.Properties.set(EntityProperty.Ready, 1);

    for (const [ checked, skin, color, markWidth ] of [
        [ 0, "track0", "393a3c", 5 ],
        [ 1, "track6", "e6f2de", 1 ]
    ] as const)
    {
        driver.Properties.set(EntityProperty.Checked, checked);
        driver.Step(0);
        driver.Step(0.35);
        // Bone animation X is opposite geometry X. The north face maps U from +X to -X.
        const thumbLeft = thumb.origin[0] - driver.Parser.parse(animation.bones.thumb.position[0]);
        const thumbRight = thumbLeft + thumb.size[0];
        const { uv, uv_size: uvSize } = track.uv.north;
        const texturePath = `${Resource}textures/bedform_canvas/widget/${slug}_${skin}.tga`;
        const texture = Buffer.from(Assets.get(texturePath)!);
        const textureWidth = texture.readUInt16LE(12);
        const inkColumns = new Set<number>();
        for (let y = uv[1]; y < uv[1] + uvSize[1]; y++)
        {
            for (let x = uv[0]; x < uv[0] + uvSize[0]; x++)
            {
                const pixel = 18 + (y * textureWidth + x) * 4;
                const rgb = Buffer.from([ texture[pixel + 2], texture[pixel + 1], texture[pixel] ]);
                if (texture[pixel + 3] > 0 && rgb.toString("hex") === color)
                {
                    inkColumns.add(x);
                }
            }
        }

        assert.equal(inkColumns.size, markWidth);
        for (const column of inkColumns)
        {
            const markRight = track.origin[0] + track.size[0] -
                (column - uv[0]) * track.size[0] / uvSize[0];
            const markLeft = markRight - track.size[0] / uvSize[0];
            assert.ok(markRight <= thumbLeft || markLeft >= thumbRight,
                `thumb covers digit ${checked} at texture column ${column}`);
        }
    }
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
 * Runs one viewer's generated Button render logic for a committed actor and ray. An optional
 * layout-pixel anchor places the actor away from the hit rectangle's center, as a Toggle's is.
 *
 * @category Testing
 * @since 1.0.4
 */
function CameraStyle(): (view: Layout.View, item: Layout.Item, ray: Pointer.Ray, local?: boolean,
    anchor?: Layout.Point) => number
{
    const parser = new Molang();
    return (view: Layout.View, item: Layout.Item, ray: Pointer.Ray, local: boolean = true,
        anchor?: Layout.Point): number =>
    {
        const depth = item.Depth + 0.002;
        const middle = { X: item.Bounds.X + item.Bounds.Width / 2,
            Y: item.Bounds.Y + item.Bounds.Height / 2 };
        const actor = Layout.Project(view, anchor ?? middle, depth);
        const center = Layout.Project(view, middle, depth);
        const relative = { x: ray.Origin.x - actor.x,
            y: ray.Origin.y - actor.y,
            z: ray.Origin.z - actor.z };
        const eye = Angles(relative);
        const aim = Angles(ray.Direction);
        const properties: Record<string, number> = {
            [EntityProperty.Width]: 0.5,
            [EntityProperty.Height]: 0.5,
            [EntityProperty.Hovered]: 1,
            [FocusProperty.Depth]: depth,
            [FocusProperty.Height]: item.Bounds.Height / view.PixelsPerBlock,
            [FocusProperty.Local]: Number(local),
            [FocusProperty.OffsetX]: center.x - actor.x,
            [FocusProperty.OffsetY]: center.y - actor.y,
            [FocusProperty.Reach]: 3,
            [FocusProperty.Width]: item.Bounds.Width / view.PixelsPerBlock };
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

    // A Toggle's actor sits on its switch, so the hit rectangle is offset from the actor.
    const offset = CameraStyle();
    const anchor = { X: buttons[0].Bounds.X + 4,
        Y: buttons[0].Bounds.Y + 3 };
    for (const x of [ 0.5, 10, 19.5, 21, 30 ])
    {
        const aim = ray(x, front);
        const expected = Pointer.Cast([ source ], aim, { Dimension: view.Dimension,
            Range: 3 })?.Control?.Id === buttons[0].Id;
        assert.equal(offset(view, buttons[0], aim, true, anchor) === 1, expected, `x=${x}`);
    }
});

test("the Toggle derives its thumb hover from the client camera while local focus is armed", () =>
{
    const { Parser, Properties, Step } = FrameDriver();
    const controller = Asset("render_controllers/widget_visual_toggle.json").render_controllers[
        "controller.render.bedform_canvas.widget_visual_toggle_thumb"];
    const expression = controller.textures[0].match(/\[(.*)\]/u)[1];
    const queries = { aim: [ 0, 0 ],
        distance: 2,
        eye: [ 0, 180 ] };
    Parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>): number =>
    {
        switch (key)
        {
            case "query.property":
                return Properties.get(String(args?.[0])) ?? 0;
            case "query.delta_time":
                return 1 / 60;
            case "query.distance_from_camera":
                return queries.distance;
            case "query.rotation_to_camera":
                return queries.eye[Number(args?.[0])];
            case "query.camera_rotation":
                return queries.aim[Number(args?.[0])];
            default:
                throw new Error(`Unexpected query ${key}`);
        }
    };

    for (const [ key, value ] of [ [ EntityProperty.Ready, 1 ], [ EntityProperty.Hovered, 1 ],
        [ FocusProperty.Local, 1 ], [ FocusProperty.Reach, 3 ], [ FocusProperty.Width, 1 ],
        [ FocusProperty.Height, 0.5 ], [ FocusProperty.OffsetX, -0.25 ] ] as const)
    {
        Properties.set(key, value);
    }

    // The eye is two blocks north of the actor, looking south; the rectangle spans x -0.75..0.25.
    Step(1 / 60);
    assert.equal(Parser.parse(expression), 1);
    queries.aim = [ 0, 30 ];
    Step(1 / 60);
    assert.equal(Parser.parse(expression), 0, "aiming west of the rectangle clears hover");
    queries.aim = [ 0, -5 ];
    Step(1 / 60);
    assert.equal(Parser.parse(expression), 1);
    Properties.set(FocusProperty.Local, 0);
    Properties.set(EntityProperty.Hovered, 0);
    Step(1 / 60);
    assert.equal(Parser.parse(expression), 0, "without local focus the synced Hovered property rules");
});

const SkinSlug = "widget_visual_skin";
const SkinEntity = Asset(`entity/${SkinSlug}.entity.json`)["minecraft:client_entity"].description;
const SkinModel = Asset(`models/entity/${SkinSlug}.geo.json`)["minecraft:geometry"][0];
const SkinBones = Asset(`animations/${SkinSlug}.animation.json`).animations[
    `animation.bedform_canvas.${SkinSlug}`].bones;

test("slider skin motion matches the particle curve and moves the fill with the thumb", () =>
{
    const driver = (mode: number, width: number) =>
    {
        const parser = new Molang();
        const properties = { [EntityProperty.Ready]: 1,
            [EntityProperty.Width]: width,
            [SkinProperty.Normal]: WidgetSkin.SliderHandle.Index,
            [SliderProperty.Mode]: mode,
            [SliderProperty.Travel]: 1.5,
            [SliderProperty.Target]: 0.2 };
        let delta = 0;
        parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>): number =>
        {
            if (key === "query.property")
            {
                return properties[String(args?.[0]) as keyof typeof properties] ?? 0;
            }

            assert.equal(key, "query.delta_time");
            return delta;
        };

        for (const expression of SkinEntity.scripts.initialize)
        {
            parser.parse(expression);
        }

        return (target: number, seconds: number) =>
        {
            delta = seconds;
            properties[SliderProperty.Target] = target;
            for (const expression of SkinEntity.scripts.pre_animation)
            {
                parser.parse(expression);
            }

            return { Fraction: Number(parser.parse("v.slider_fraction")),
                Skin: Number(parser.parse("v.skin")),
                Width: Number(parser.parse(String(SkinBones.size.scale[0]))) / 16,
                X: Number(parser.parse(String(SkinBones.size.position[0]))) / 16 };
        };
    };

    const thumb = driver(SliderMode.Thumb, 0.5);
    const fill = driver(SliderMode.Fill, 2);
    const near = (left: number, right: number) =>
        assert.ok(Math.abs(left - right) < 1e-7, `${left} != ${right}`);
    const pose = (target: number, delta: number, expected: number) =>
    {
        const handle = thumb(target, delta);
        const progress = fill(target, delta);
        near(handle.Fraction, expected);
        near(progress.Fraction, expected);
        near(handle.Width, 0.5);
        near(handle.X, 1.5 * (expected - 1));
        near(progress.Width, expected <= 0 ? 0 : expected >= 1 ? 2 : 0.25 + 1.5 * expected);
        if (expected <= 0)
        {
            assert.equal(progress.Skin, HiddenSkin);
        }
        else
        {
            near(progress.X + progress.Width / 2, expected >= 1 ? 1 : 0.75 + handle.X);
        }
    };

    pose(0.2, 0.016, 0.2);
    pose(0.8, 0.016, 0.2);

    const overrun = SliderTiming.Overhang * 0.5 / 1.5;
    let elapsed = 0;
    for (const age of [ 0.0375, 0.075, 0.15, 0.195, 0.25, 0.313, 0.35, 0.5 ])
    {
        pose(0.8, age - elapsed, SampleSlider(0.2, 0.8, age, overrun));
        elapsed = age;
    }

    pose(0.4, 0.016, 0.8);

    const turning = SampleSlider(0.8, 0.4, 0.15, overrun);
    pose(0.4, 0.15, turning);
    pose(1, 0.016, turning);
    pose(1, 0.15, 1 + (1 - turning) * SliderTiming.Forward);
    pose(1, 0.2, 1);
    pose(0, 0.016, 1);
    pose(0, 0.15, -overrun);
    pose(0, 0.2, 0);
    near(SampleSlider(0.2, 0.8, 0.15, overrun), 0.872);
    near(SampleSlider(0.2, 0.8, 0.25, overrun), 0.776);
    near(SampleSlider(0.4, 0.8, 0.15, overrun), 0.848);
});

/**
 * Evaluates the skin actor's frame scripts and bone scales for synced properties.
 *
 * @category Testing
 * @since 1.0.10
 */
function SkinFrame(properties: Readonly<Record<string, number>>): { readonly Skin: number;
    readonly Scale: (bone: string) => readonly [ number, number ]; }
{
    const parser = new Molang();
    parser.variableHandler = (key: string, _variables: object, args?: ReadonlyArray<unknown>): number =>
    {
        assert.equal(key, "query.property");
        return properties[String(args?.[0])] ?? 0;
    };

    for (const expression of SkinEntity.scripts.pre_animation)
    {
        parser.parse(expression);
    }

    return { Scale: (bone: string): readonly [ number, number ] =>
        [ Number(parser.parse(String(SkinBones[bone].scale[0]))),
            Number(parser.parse(String(SkinBones[bone].scale[1]))) ],
    Skin: Number(parser.parse("v.skin")) };
}

test("skin slices tile the committed rectangle and keep the border thickness at any size", () =>
{
    for (const [ width, height, borderX, borderY ] of [ [ 2.2, 0.6, 0.02, 0.02 ], [ 0.4, 0.4, 0.07, 0.14 ],
        [ 0.3, 0.2, 0, 0 ] ])
    {
        const frame = SkinFrame({ [EntityProperty.Width]: width,
            [EntityProperty.Height]: height,
            [SkinProperty.BorderX]: borderX,
            [SkinProperty.BorderY]: borderY });
        const [ rootX, rootY ] = frame.Scale("size");
        assert.deepEqual([ rootX, rootY ], [ 16 * width, 16 * height ]);
        let area = 0;
        const columns = new Map<number, number>();
        for (const bone of SkinModel.bones.slice(1))
        {
            const [ scaleX, scaleY ] = frame.Scale(bone.name);
            const [ pivotX, pivotY ] = bone.pivot;
            const { origin, size } = bone.cubes[0];
            // Child scale about its pivot, then the root's scale about the origin, in model pixels.
            const map = (point: number, pivot: number, scale: number, root: number): number =>
                root * (pivot + scale * (point - pivot)) / 16;
            const left = map(origin[0], pivotX, scaleX, rootX);
            const right = map(origin[0] + size[0], pivotX, scaleX, rootX);
            const bottom = map(origin[1], pivotY, scaleY, rootY);
            const top = map(origin[1] + size[1], pivotY, scaleY, rootY);
            area += (right - left) * (top - bottom);
            assert.ok(left >= -width / 2 - 1e-9 && right <= width / 2 + 1e-9, bone.name);
            assert.ok(bottom >= -height / 2 - 1e-9 && top <= height / 2 + 1e-9, bone.name);
            if (pivotX !== 0)
            {
                assert.ok(Math.abs(right - left - borderX) < 1e-9, bone.name);
                assert.ok(Math.abs(Math.abs(pivotX > 0 ? right : left) - width / 2) < 1e-9, bone.name);
            }

            if (pivotY !== 0)
            {
                assert.ok(Math.abs(top - bottom - borderY) < 1e-9, bone.name);
            }

            columns.set(pivotX, right - left);
        }

        assert.ok(Math.abs(area - width * height) < 1e-9);
        assert.ok(Math.abs(columns.get(0)! - (width - 2 * borderX)) < 1e-9);
    }
});

test("each skin slice reads its own band with U reversed, so 2-texel arrow corners are not mirrored", () =>
{
    for (const bone of SkinModel.bones.slice(1))
    {
        const [ x, y ] = bone.pivot.map((value: number) => value * 2);
        // A texture-left slice (positive pivot X) reads band 0 from U 4 back to U 0.
        assert.deepEqual(bone.cubes[0].uv.north, { uv: [ (2 - x) * 4, (1 - y) * 4 ],
            uv_size: [ -4, 4 ] }, bone.name);
    }
});

test("skin cells keep each art's corners, edges and stretched middle texels", () =>
{
    const input = JSON.parse(readFileSync(new URL("../Assets/Widget/Input.json", import.meta.url), "utf8"));
    const textures = SkinEntity.textures as Record<string, string>;
    for (const [ name, entry ] of Object.entries(WidgetSkin))
    {
        // Captured skins compare against the client capture; derived skins (scroll arrows and the
        // hover and horizontal thumbs) compare against the art the generator derives from it.
        const captured = input.Images[Sources[name as keyof typeof Sources]];
        const slug = name.replace(/[A-Z]/gu, (letter: string) => "_" + letter.toLowerCase()).slice(1);
        const generated = Assets.get(`${Resource}textures/bedform_canvas/widget/${slug}.png`);
        const derived = captured ? undefined : PNG.sync.read(Buffer.from(generated!));
        const source = captured ?? { Height: derived!.height,
            Width: derived!.width };
        const rgba = captured ? Buffer.from(captured.Rgba, "hex") : derived!.data;
        const cell = Buffer.from(Assets.get(`${Resource}${textures[name]}.tga`)!);
        assert.equal(cell.readUInt16LE(12), 12);
        const texel = (x: number, y: number): string =>
        {
            const offset = 18 + (y * 12 + x) * 4;
            return Buffer.from([ cell[offset + 2], cell[offset + 1], cell[offset] ]).toString("hex");
        };

        const original = (x: number, y: number): string =>
            rgba.subarray((y * source.Width + x) * 4, (y * source.Width + x) * 4 + 3).toString("hex");
        const [ borderX, borderY ] = entry.Border;
        if (borderX === 0)
        {
            assert.equal(texel(4, 4), original(0, 0), name);
            assert.equal(texel(7, 7), original(source.Width - 1, source.Height - 1), name);
            continue;
        }

        assert.equal(texel(0, 0), original(0, 0), name);
        assert.equal(texel(11, 11), original(source.Width - 1, source.Height - 1), name);
        assert.equal(texel(11, 0), original(source.Width - 1, 0), name);
        assert.equal(texel(4, 4), original(borderX, borderY), name);
        assert.equal(texel(3, 3), original(borderX - 1, borderY - 1), name);
        if (name === "FrameOpaque")
        {
            for (let y = 0; y < 4; y++)
            {
                for (let x = 0; x < 4; x++)
                {
                    assert.equal(texel(x, y), original(x, y), name);
                }
            }
        }
    }
});

test("each client picks the skin for its own hover, behind accepted press and disabled", () =>
{
    const base = { [EntityProperty.Width]: 1,
        [EntityProperty.Height]: 0.5,
        [SkinProperty.Normal]: HiddenSkin,
        [SkinProperty.Hover]: WidgetSkin.ScrollGutter.Index,
        [SkinProperty.Pressed]: WidgetSkin.ScrollThumb.Index,
        [SkinProperty.Disabled]: WidgetSkin.ButtonDisabled.Index };
    const idle = SkinFrame(base);
    assert.equal(idle.Skin, HiddenSkin);
    assert.deepEqual(idle.Scale("size"), [ 0, 0 ]);
    assert.equal(SkinFrame({ ...base,
        [EntityProperty.Hovered]: 1 }).Skin, WidgetSkin.ScrollGutter.Index);
    assert.equal(SkinFrame({ ...base,
        [EntityProperty.Hovered]: 1,
        [EntityProperty.Pressed]: 1 }).Skin, WidgetSkin.ScrollThumb.Index);
    assert.equal(SkinFrame({ ...base,
        [EntityProperty.Disabled]: 1,
        [EntityProperty.Pressed]: 1 }).Skin, WidgetSkin.ButtonDisabled.Index);
    const controller = Asset(`render_controllers/${SkinSlug}.json`).render_controllers[
        `controller.render.bedform_canvas.${SkinSlug}`];
    const names = controller.arrays.textures["Array.skins"].map((texture: string) => texture.split(".")[1]);
    const order = (Object.keys(WidgetSkin) as Array<keyof typeof WidgetSkin>)
        .sort((a: keyof typeof WidgetSkin, b: keyof typeof WidgetSkin) =>
            WidgetSkin[a].Index - WidgetSkin[b].Index);
    assert.deepEqual(names, order);
    assert.ok(SkinEntity.scripts.pre_animation.some((line: string) =>
        line.includes("query.camera_rotation")));
});
