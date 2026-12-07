"""
Turns a scene into a trailer scene: Cycles and colour settings, the trailer daylight,
the hidden ground that takes shadows and bounces light, a camera, and the
transparent output (view layers, light groups, compositor).

Subjects go in the "Cast" collection (or any collection of your own); the "Stage"
collection holds the omitted floor, walls and ceiling, which the camera never sees.
One trailer scene per file: the stage collections are shared by name.
"""

import math

import bpy
from mathutils import Euler, Vector

from . import practical_light
from . import trailer_look as look
from . import transparent_output

CastName = "Cast"
GroundName = "Ground"
GroundMaterial = "Ground · bounce"
DefaultGround = "#8fae55"


def Collection(name, parent):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
    if collection.name not in parent.children:
        parent.children.link(collection)
    return collection


def SetGround(scene, colour):
    """The omitted ground's colour, which tints the light it bounces (grass by default)."""
    material = bpy.data.materials.get(GroundMaterial)
    if material:
        material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = look.Linear(colour)


def GroundColour():
    material = bpy.data.materials.get(GroundMaterial)
    if not material:
        return look.Linear(DefaultGround)[:3]
    return tuple(material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)[:3]


def AddGround(stage, colour=DefaultGround, size=60.0):
    obj = bpy.data.objects.get(GroundName)
    if obj is None:
        mesh = bpy.data.meshes.new(GroundName)
        mesh.from_pydata([(-size, -size, 0.0), (size, -size, 0.0), (size, size, 0.0), (-size, size, 0.0)], [],
                         [(0, 1, 2, 3)])
        obj = bpy.data.objects.new(GroundName, mesh)
    if obj.name not in stage.objects:
        stage.objects.link(obj)
    material = bpy.data.materials.get(GroundMaterial) or bpy.data.materials.new(GroundMaterial)
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = look.Linear(colour)
    shader.inputs["Roughness"].default_value = 0.9
    if not obj.data.materials:
        obj.data.materials.append(material)
    return obj


def AddCamera(scene, location=(0.0, -9.0, 2.2), target=(0.0, 0.0, 0.9), lens=36.2):
    """A camera like the trailers': a normal lens from about head height."""
    data = bpy.data.cameras.new("Trailer camera")
    data.lens = lens
    data.sensor_width = 36.0
    camera = bpy.data.objects.new("Trailer camera", data)
    scene.collection.objects.link(camera)
    camera.location = location
    direction = Vector(target) - Vector(location)
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    return camera


def SetupTrailerScene(scene, preset="LATE_MORNING", ground=DefaultGround, samples=256, camera=True):
    """
    Configures `scene` as a trailer scene and returns it. Safe to run again: it
    rebuilds the lighting and compositor and keeps what is in the scene.
    """
    values = look.LightingPresets[preset]
    look.ConfigureRender(scene, samples=samples, transparent=True)
    root = scene.collection
    Collection(CastName, root)
    stage = Collection(transparent_output.StageName, root)
    AddGround(stage, ground)
    if camera and scene.camera is None:
        AddCamera(scene)
    look.Daylight(scene, elevation=values["elevation"], rotation=values["rotation"], sun_strength=values["sun"],
                  sun_colour=values["sun_colour"], ambient=values["ambient"], horizon=values["horizon"],
                  zenith=values["zenith"])
    sun = bpy.data.objects.get("Trailer sun")
    if sun and sun.name not in scene.collection.objects:
        for collection in list(sun.users_collection):
            collection.objects.unlink(sun)
        scene.collection.objects.link(sun)
    transparent_output.SetupStage(scene)
    practical_light.EnsureGroups(scene)
    transparent_output.TransparentCompositor(scene, haze=values["haze"], haze_start=values["haze_start"],
                                             haze_depth=values["haze_depth"], saturation=values["saturation"])
    scene["bedform_trailer"] = True
    transparent_output.RepairLayers(scene)
    return scene


def ClearFile():
    """Removes every object, collection and unused data-block from the file."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.lights,
                  bpy.data.node_groups, bpy.data.actions, bpy.data.worlds, bpy.data.images):
        for item in list(block):
            if item.users == 0 and not item.use_fake_user:
                block.remove(item)
    scene = bpy.context.scene
    while len(scene.view_layers) > 1:
        scene.view_layers.remove(scene.view_layers[-1])
    if "bedform_trailer" in scene:
        del scene["bedform_trailer"]


def PlaceOnGround(obj, location, yaw):
    """Stands a rig on the ground at (x, y), facing `yaw` degrees from -Y."""
    obj.location = (location[0], location[1], 0.0)
    obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw)), "XYZ")
