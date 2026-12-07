"""
Recreates the subjects of Trails & Tales trailer still 02: Alex waving from a saddled
camel, a baby camel, an adult sniffer and a snifflet, under a late-morning sun.

The camera and ground positions were fitted to the still; the look was calibrated
against it. Floor and sky are left out of the picture: the ground lives in the Stage
collection, unseen by the camera but lit and bouncing light, so the render is
transparent apart from the subjects, their shadows and the light they throw. A torch
in the hidden "Glow check" collection shows practical lights' halos, light pools and
bounce; enable it for render to try them (see Dusk).
"""

import math

import bpy
from mathutils import Euler, Vector

import bedrock_entity as entity
import gear
import practical_light
import players
import trailer_look as look
import transparent_output

PackRoot = r"E:\MineCraft\ResourcePack\TrailersVisionRewired"
AlexSkin = r"E:\Bedform\Artwork\Landing\TrailerStudy\Texture\AlexTrailsAndTales.png"
AlexGear = r"E:\Bedform\Artwork\Landing\TrailerStudy\Texture\AlexTrailsAndTalesGear.png"

# Late-morning sun from camera-left and a little behind: it grazes the camel's chest and
# neck and lights the tops of heads, as in the still. The sun is strong and a little
# golden next to a softer sky, so lit faces glow against cooler shade; with no extra
# saturation in the grade, the textures keep the still's yellow and teal rather than
# turning orange and emerald. Calibrated on the camel's neck, the sniffer's beak, the
# snifflet and Alex's face.
SunElevation = 35.0
SunRotation = 65.0
SunStrength = 8.5
SunColour = (1.0, 0.84, 0.64)
Ambient = 1.55
Horizon = "#f6dccb"
Zenith = "#97aed0"
# Distance haze from the camera on, faint enough that only far subjects lose contrast;
# it lifts dark colours a little, as the still's air does.
Haze = 0.25
HazeStart = 0.0
HazeDepth = 50.0
# Alex's head relative to looking straight at the camera, as Bedrock [x, y, z] degrees in
# the head's own frame: negative x lifts the chin, negative y turns it to her left.
HeadTilt = (-15.0, -4.0, -3.5)
# How far, in pixels, the bottom of Alex's torso sits above the camel's hump.
PelvisClearance = 1.0


def Clear():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras,
                  bpy.data.lights, bpy.data.node_groups, bpy.data.actions, bpy.data.worlds):
        for item in list(block):
            if item.users == 0:
                block.remove(item)
    for image in list(bpy.data.images):
        if image.users == 0:
            bpy.data.images.remove(image)
    scene = bpy.context.scene
    while len(scene.view_layers) > 1:
        scene.view_layers.remove(scene.view_layers[-1])


def Place(obj, location, yaw):
    obj.location = (location[0], location[1], 0.0)
    obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw)), "XYZ")


def Build(samples=256):
    scene = bpy.context.scene
    Clear()
    scene.name = "Sniffer meadow"
    look.ConfigureRender(scene, samples=samples, transparent=True)
    look.Daylight(scene, elevation=SunElevation, rotation=SunRotation, sun_strength=SunStrength,
                  sun_colour=SunColour, ambient=Ambient, horizon=Horizon, zenith=Zenith)

    library = entity.Library()
    packs = entity.TexturePacks([PackRoot])
    root = scene.collection
    saddle = {"saddle": ["saddle", "bridle", "reins"]}

    mobs = entity.EnsureCollection("Mobs", root)
    # The still shows the saddle's girth and bridle but no seat: drop the seat and the
    # hump's cover, so Alex sits on the hump itself.
    camel, _ = entity.BuildEntity(library, packs, "geometry.camel", "textures/entity/camel/camel", "Camel",
                                  entity.EnsureCollection("Camel", mobs), look.EntityMaterial, parts=saddle,
                                  hidden_cubes={"saddle": (0, 1)})
    baby_camel, baby_parts = entity.BuildEntity(library, packs, "geometry.camel", "textures/entity/camel/camel",
                                                "Baby camel", entity.EnsureCollection("Baby camel", mobs),
                                                look.EntityMaterial, parts=saddle, scale=0.45)
    for part in baby_parts.values():
        if part.name.endswith("saddle"):
            part.hide_render = True
            part.hide_viewport = True
    sniffer, _ = entity.BuildEntity(library, packs, "geometry.sniffer", "textures/entity/sniffer/sniffer", "Sniffer",
                                    entity.EnsureCollection("Sniffer", mobs), look.EntityMaterial)
    snifflet, _ = entity.BuildEntity(library, packs, "geometry.sniffer", "textures/entity/sniffer/sniffer",
                                     "Snifflet", entity.EnsureCollection("Snifflet", mobs), look.EntityMaterial,
                                     scale=0.43)
    # 1.20's animation.sniffer.baby_transform.
    entity.PoseBedrock(snifflet, "head", position=(0.0, 1.0, 1.0), scale=1.2)

    # Camera fitted to the still.
    camera_data = bpy.data.cameras.new("Trailer camera")
    camera_data.lens = 36.205
    camera_data.sensor_width = 36.0
    camera = bpy.data.objects.new("Trailer camera", camera_data)
    root.objects.link(camera)
    scene.camera = camera
    camera.location = (0.0, -1.0, 2.447)
    camera.rotation_euler = Euler((math.radians(86.614), 0.0, math.radians(0.158)), "XYZ")

    Place(camel, (2.778, 13.565), -40.0)
    Place(baby_camel, (-1.758, 13.663), -12.0)
    Place(sniffer, (-3.698, 5.919), 130.0)
    Place(snifflet, (1.049, 8.846), 140.0)
    # Head lowered and turned most of the way to the camera (negative y turns it to camera
    # right), still looking a little to camera left; ears up at 45 degrees. The head bone
    # carries the whole neck, so the pitch leans the neck forward:
    # the offset draws it back and up to keep the face where the still has it, with the
    # neck's root still inside the body.
    entity.PoseBedrock(camel, "head", rotation=(18.0, -16.0, 0.0), position=(-1.0, 2.0, 3.0))
    entity.PoseBedrock(camel, "left_ear", rotation=(0.0, 0.0, -45.0))
    entity.PoseBedrock(camel, "right_ear", rotation=(0.0, 0.0, 45.0))
    # Mid-stride, after animation.camel.walk: the right legs swing, lifted; every foot
    # trails its hip (positive x), so the camel leans into its step. The planted feet
    # rise a little as their legs tilt, so the camel sinks to keep them on the ground.
    entity.PoseBedrock(camel, "right_front_leg", rotation=(24.0, 0.0, 0.0), position=(0.0, 3.5, 0.0))
    entity.PoseBedrock(camel, "right_hind_leg", rotation=(20.0, 0.0, 0.0), position=(0.0, 3.5, 0.0))
    entity.PoseBedrock(camel, "left_front_leg", rotation=(10.0, 0.0, 0.0))
    entity.PoseBedrock(camel, "left_hind_leg", rotation=(8.0, 0.0, 0.0))
    camel.location.z = -23.0 * (1.0 - math.cos(math.radians(10.0))) / 16.0
    entity.PoseBedrock(baby_camel, "head", rotation=(-6.0, -10.0, 0.0))
    entity.PoseBedrock(sniffer, "head", rotation=(-10.0, -6.0, 0.0))

    # Alex sits on the camel's hump, waving, her trunk and gaze turned to the camera.
    characters = entity.EnsureCollection("Players", root)
    alex, _ = players.AddPlayer("Alex", AlexSkin, characters, slim=True, eyes="#fbfbfb", pupils="#236224")
    # Pauldrons and a chestplate over the skin, bigger than its outer layer.
    # The raised left arm's pad sits further to camera right than the arm's centre: along
    # the arm's own lateral axis, which the raise turns to face camera right. At -1.5 the
    # pad's side would meet the arm's outer face, so it stops just short.
    gear.TrailsAndTalesGear(alex, alex.users_collection[0], look.EntityMaterial, AlexGear,
                            pauldron_offsets={"Top Arm.L": (-1.4, 0.0, 0.0)})
    bpy.context.view_layer.update()
    # She sits astride the hump: the bottom of her torso (12 px up the rig) rests just
    # above its top and her thighs straddle it, as high as the still has her.
    hump_top = camel.matrix_world @ entity.PointBedrock((0.0, 37.0, -2.0))
    alex.location = hump_top + Vector((-0.15, 0.0, (PelvisClearance - 12.0) / 16.0))
    alex.rotation_euler = Euler((0.0, 0.0, camel.rotation_euler.z + math.radians(18.0)), "XYZ")
    bpy.context.view_layer.update()
    players.Rotate(alex, "Top Leg.L", (-66.0, -40.0, -14.0))
    players.Rotate(alex, "Top Leg.R", (-62.0, 72.0, 22.0))
    players.Rotate(alex, "Top Arm.R", (0.0, 0.0, 85.0))
    players.Rotate(alex, "Top Arm.R", (90.0, 0.0, 0.0))
    players.Rotate(alex, "Top Arm.R", (0.0, 25.0, 0.0))
    players.Bend(alex, "Bottom Arm.R", -80.0)
    players.Rotate(alex, "Top Arm.L", (0.0, 0.0, -150.0))
    players.Rotate(alex, "Top Arm.L", (-15.0, 0.0, 0.0))
    players.Aim(alex, "Torso", camera.matrix_world.translation, yaw_only=True)
    players.Aim(alex, "Head", camera.matrix_world.translation)
    # From facing the camera, as in the still: chin up, turned a little to her left and
    # rolled so the top leans to camera left.
    players.Turn(alex, "Head", HeadTilt)

    # The omitted ground: unseen, it takes shadows and bounces a meadow's light.
    stage = entity.EnsureCollection(transparent_output.StageName, root)
    size = 60.0
    ground_mesh = bpy.data.meshes.new("Ground")
    ground_mesh.from_pydata([(-size, -size, 0), (size, -size, 0), (size, size, 0), (-size, size, 0)], [],
                            [(0, 1, 2, 3)])
    ground = bpy.data.objects.new("Ground", ground_mesh)
    stage.objects.link(ground)
    grass = bpy.data.materials.new("Ground · grass bounce")
    grass.use_nodes = True
    grass.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = look.Linear("#8fae55")
    grass.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    ground_mesh.materials.append(grass)

    glow = entity.EnsureCollection("Glow check", root)
    practical_light.AddTorch("Torch", (0.25, 7.3, 0.0), glow, PackRoot)
    glow.hide_render = True
    bpy.data.collections[practical_light.HalosName].hide_render = True

    # After every collection exists, so the bare stage layer sees the stage alone.
    transparent_output.SetupStage(scene)
    practical_light.EnsureGroups(scene)

    transparent_output.TransparentCompositor(scene, haze=Haze, haze_start=HazeStart, haze_depth=HazeDepth,
                                             saturation=1.0)
    return scene


def Dusk(scene, on=True):
    """Dims the daylight to show practical lights: the glow check's lighting."""
    sun = bpy.data.objects["Trailer sun"].data
    ambient = scene.world.node_tree.nodes["Ambient"].inputs["Strength"]
    sun.energy, ambient.default_value = (0.25, 0.14) if on else (SunStrength, Ambient)
    bpy.data.collections["Glow check"].hide_render = not on
    bpy.data.collections[practical_light.HalosName].hide_render = not on
