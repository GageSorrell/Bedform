"""
The kit's worked example: the subjects of Trails & Tales trailer still 02. Alex waves
from a camel, with a baby camel, an adult sniffer and a snifflet, under a late-morning
sun.

The camera and ground positions were fitted to the still; the look was calibrated
against it. Floor and sky are left out of the picture: the ground lives in the Stage
collection, unseen by the camera but lit and bouncing light, so the render is
transparent apart from the subjects, their shadows and the light they throw. A torch
in the hidden "Glow check" collection shows practical lights' halos, light pools and
bounce; Dusk(scene) switches to it.

Build() replaces everything in the current file.
"""

import math

import bpy
from mathutils import Euler, Vector

from . import bedrock_entity as entity
from . import gear
from . import paths
from . import practical_light
from . import players
from . import scene_setup
from . import trailer_look as look
from . import transparent_output

AlexSkin = "AlexTrailsAndTales.png"
# Alex's head relative to looking straight at the camera, as Bedrock [x, y, z] degrees in
# the head's own frame: negative x lifts the chin, negative y turns it to her left.
HeadTilt = (-15.0, -4.0, -3.5)
# How far, in pixels, the bottom of Alex's torso sits above the camel's hump.
PelvisClearance = 1.0

# The poses, also stored as pose assets in the kit's library (see Script/build_library.py).
CamelStride = {
    "left_front_leg": {"rotation": (10.0, 0.0, 0.0)},
    "left_hind_leg": {"rotation": (8.0, 0.0, 0.0)},
    # The planted feet rise a little as their legs tilt: the body sinks to keep them down.
    "root": {"position": (0.0, -23.0 * (1.0 - math.cos(math.radians(10.0))), 0.0)},
    "right_front_leg": {"position": (0.0, 3.5, 0.0), "rotation": (24.0, 0.0, 0.0)},
    "right_hind_leg": {"position": (0.0, 3.5, 0.0), "rotation": (20.0, 0.0, 0.0)}
}
CamelEarsUp = {
    "left_ear": {"rotation": (0.0, 0.0, -45.0)},
    "right_ear": {"rotation": (0.0, 0.0, 45.0)}
}
# Head lowered and turned most of the way to the camera, still glancing a little to
# camera left. The head bone carries the whole neck, so the pitch leans the neck
# forward: the offset draws it back and up, its root still inside the body.
CamelHeadLow = {
    "head": {"position": (-1.0, 2.0, 3.0), "rotation": (18.0, -16.0, 0.0)}
}
# Each entry is applied in order: ("rotate", bone, Bedrock [x, y, z] in the character's
# frame) or ("bend", bone, degrees).
RiderLegs = [
    ("rotate", "Top Leg.L", (-66.0, -40.0, -14.0)),
    ("rotate", "Top Leg.R", (-62.0, 72.0, 22.0))
]
ReinsArm = [
    ("rotate", "Top Arm.R", (0.0, 0.0, 85.0)),
    ("rotate", "Top Arm.R", (90.0, 0.0, 0.0)),
    ("rotate", "Top Arm.R", (0.0, 25.0, 0.0)),
    ("bend", "Bottom Arm.R", -80.0)
]
WaveArm = [
    ("rotate", "Top Arm.L", (0.0, 0.0, -150.0)),
    ("rotate", "Top Arm.L", (-15.0, 0.0, 0.0))
]


def PoseEntity(armature, pose):
    """Poses an entity rig with {bone: {"rotation": ..., "position": ..., "scale": ...}}."""
    for bone, channels in pose.items():
        if bone in armature.pose.bones:
            entity.PoseBedrock(armature, bone, rotation=channels.get("rotation"), position=channels.get("position"),
                               scale=channels.get("scale"))


def PosePlayer(armature, steps):
    for kind, bone, value in steps:
        if kind == "rotate":
            players.Rotate(armature, bone, value)
        elif kind == "bend":
            players.Bend(armature, bone, value)


def Build(samples=256):
    scene = bpy.context.scene
    scene_setup.ClearFile()
    scene.name = "Sniffer meadow"
    scene_setup.SetupTrailerScene(scene, preset="LATE_MORNING", samples=samples, camera=False)

    library = entity.Cached(paths.Client())
    packs = entity.TexturePacks(paths.PackRoots(), library.Client, paths.Cache())
    root = scene.collection
    cast = bpy.data.collections[scene_setup.CastName]
    saddle = {"saddle": ["saddle", "bridle", "reins"]}

    # As of 1.20, the trailer's version: no baby geometry yet, so the baby camel and the
    # snifflet are the adults scaled down.
    camel_collection = scene_setup.Collection("Camel", cast)
    # The still shows the saddle's girth and bridle but no seat: drop the seat and the
    # hump's cover, so Alex sits on the hump itself.
    camel, _ = entity.BuildEntity(library, packs, "geometry.camel", "textures/entity/camel/camel", "Camel",
                                  camel_collection, look.EntityMaterial, parts=saddle, hidden_cubes={"saddle": (0, 1)})
    baby_camel, baby_parts = entity.BuildEntity(library, packs, "geometry.camel", "textures/entity/camel/camel",
                                                "Baby camel", scene_setup.Collection("Baby camel", cast),
                                                look.EntityMaterial, parts=saddle, scale=0.45)
    for part in baby_parts.values():
        if part.name.endswith("saddle"):
            part.hide_render = True
            part.hide_viewport = True
    sniffer, _ = entity.BuildEntity(library, packs, "geometry.sniffer", "textures/entity/sniffer/sniffer", "Sniffer",
                                    scene_setup.Collection("Sniffer", cast), look.EntityMaterial)
    snifflet, _ = entity.BuildEntity(library, packs, "geometry.sniffer", "textures/entity/sniffer/sniffer",
                                     "Snifflet", scene_setup.Collection("Snifflet", cast), look.EntityMaterial,
                                     scale=0.43)
    for armature, identifier in ((camel, "minecraft:camel"), (baby_camel, "minecraft:camel"),
                                 (sniffer, "minecraft:sniffer"), (snifflet, "minecraft:sniffer")):
        armature["bedrock_entity"] = identifier
    # 1.20's animation.sniffer.baby_transform.
    entity.PoseBedrock(snifflet, "head", position=(0.0, 1.0, 1.0), scale=1.2)

    # Camera fitted to the still.
    camera = scene_setup.AddCamera(scene)
    camera.data.lens = 36.205
    camera.location = (0.0, -1.0, 2.447)
    camera.rotation_euler = Euler((math.radians(86.614), 0.0, math.radians(0.158)), "XYZ")

    scene_setup.PlaceOnGround(camel, (2.778, 13.565), -40.0)
    scene_setup.PlaceOnGround(baby_camel, (-1.758, 13.663), -12.0)
    scene_setup.PlaceOnGround(sniffer, (-3.698, 5.919), 130.0)
    scene_setup.PlaceOnGround(snifflet, (1.049, 8.846), 140.0)
    PoseEntity(camel, CamelHeadLow)
    PoseEntity(camel, CamelEarsUp)
    PoseEntity(camel, CamelStride)
    entity.PoseBedrock(baby_camel, "head", rotation=(-6.0, -10.0, 0.0))
    entity.PoseBedrock(sniffer, "head", rotation=(-10.0, -6.0, 0.0))

    # Alex sits on the camel's hump, waving, her trunk and gaze turned to the camera.
    characters = scene_setup.Collection("Players", cast)
    alex, _ = players.AddPlayer("Alex", paths.DataFile(AlexSkin), characters, slim=True, eyes="#fbfbfb",
                                pupils="#236224")
    # Pauldrons and a chestplate over the skin, bigger than its outer layer.
    # The raised left arm's pad sits further to camera right than the arm's centre: along
    # the arm's own lateral axis, which the raise turns to face camera right. At -1.5 the
    # pad's side would meet the arm's outer face, so it stops just short.
    gear.TrailsAndTalesGear(alex, alex.users_collection[0], look.EntityMaterial,
                            pauldron_offsets={"Top Arm.L": (-1.4, 0.0, 0.0)})
    bpy.context.view_layer.update()
    # She sits astride the hump: the bottom of her torso (12 px up the rig) rests just
    # above its top and her thighs straddle it, as high as the still has her.
    # Through the posed root, which carries the stride's sink.
    camel_root = camel.pose.bones["root"]
    hump_top = (camel.matrix_world @ camel_root.matrix @ camel_root.bone.matrix_local.inverted()
                @ entity.PointBedrock((0.0, 37.0, -2.0)))
    alex.location = hump_top + Vector((-0.15, 0.0, (PelvisClearance - 12.0) / 16.0))
    alex.rotation_euler = Euler((0.0, 0.0, camel.rotation_euler.z + math.radians(18.0)), "XYZ")
    bpy.context.view_layer.update()
    PosePlayer(alex, RiderLegs + ReinsArm + WaveArm)
    players.Aim(alex, "Torso", camera.matrix_world.translation, yaw_only=True)
    players.Aim(alex, "Head", camera.matrix_world.translation)
    # From facing the camera, as in the still: chin up, turned a little to her left and
    # rolled so the top leans to camera left.
    players.Turn(alex, "Head", HeadTilt)

    glow = scene_setup.Collection("Glow check", root)
    practical_light.AddTorch("Torch", (0.25, 7.3, 0.0), glow, packs)
    glow.hide_render = True
    bpy.data.collections[practical_light.HalosName].hide_render = True
    practical_light.EnsureGroups(scene)
    transparent_output.RepairLayers(scene)
    return scene


def Dusk(scene, on=True):
    """Dims the daylight to show practical lights: the glow check's lighting."""
    look.ApplyLighting(scene, "DUSK" if on else "LATE_MORNING")
    bpy.data.collections["Glow check"].hide_render = not on
    bpy.data.collections[practical_light.HalosName].hide_render = not on
