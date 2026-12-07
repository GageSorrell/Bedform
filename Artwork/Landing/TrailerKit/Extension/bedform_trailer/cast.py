"""
Ready-made subjects from the kit's asset library (Library/TrailerKit.blend), and the
upkeep that keeps trailer scenes right as they are dressed.

Blender drops a collection asset as an instance, which cannot be posed. Collections
the kit marks as cast ("bedform_cast") are made real instead: the collection joins the
scene where the instance was and the instance goes. The library is registered to
append, not reuse, so every drop is its own copy to pose.
"""

import os

import bpy
from bpy.app.handlers import persistent

from . import paths
from . import transparent_output

Marker = "bedform_cast"


Names = {}


def CastNames():
    """Names of the cast collections in the kit's library file, read once per change."""
    path = paths.LibraryFile()
    if not path:
        return []
    key = (path, os.path.getmtime(path))
    if key not in Names:
        with bpy.data.libraries.load(path, assets_only=True) as (source, _):
            Names[key] = sorted(source.collections)
    return Names[key]


def Append(name, parent, location):
    """Appends a cast collection under `parent`, its roots moved to `location`."""
    path = paths.LibraryFile()
    if not path:
        raise FileNotFoundError("The Bedform Trailer Kit library (Library/TrailerKit.blend) was not found.")
    with bpy.data.libraries.load(path, link=False, assets_only=True) as (_, target):
        target.collections = [name]
    collection = target.collections[0]
    if collection is None:
        raise KeyError("No cast named " + name + " in the kit's library.")
    # A local copy, not an asset of this file.
    collection.asset_clear()
    parent.children.link(collection)
    for obj in collection.all_objects:
        if obj.parent is None:
            obj.location = obj.location + location
    return collection


def Realise(scene, empty):
    """Turns a dropped instance of a cast collection into the collection itself."""
    collection = empty.instance_collection
    if any(collection == child for child in scene.collection.children_recursive):
        return False
    parent = empty.users_collection[0] if empty.users_collection else scene.collection
    if collection.asset_data:
        collection.asset_clear()
    parent.children.link(collection)
    matrix = empty.matrix_world.copy()
    for obj in collection.all_objects:
        if obj.parent is None:
            obj.matrix_world = matrix @ obj.matrix_world
    selected = empty.select_get()
    bpy.data.objects.remove(empty)
    roots = [obj for obj in collection.all_objects if obj.parent is None]
    rig = next((obj for obj in roots if obj.type == "ARMATURE"), roots[0] if roots else None)
    if rig and selected:
        rig.select_set(True)
        bpy.context.view_layer.objects.active = rig
    return True


def Dropped(scene):
    return [obj for obj in scene.objects
            if obj.type == "EMPTY" and obj.instance_type == "COLLECTION" and obj.instance_collection
            and obj.instance_collection.get(Marker)]


def LayersNeedWork(scene):
    if not scene.get("bedform_trailer"):
        return False
    bare = scene.view_layers.get(transparent_output.BareLayer)
    if bare and any(not child.exclude and child.collection.name != transparent_output.StageCopyName
                    for child in bare.layer_collection.children):
        return True
    return any(obj.type in ("MESH", "ARMATURE", "EMPTY") or (obj.type == "LIGHT" and obj.data.type != "SUN")
               for obj in scene.collection.objects)


Scheduled = False


def Upkeep():
    global Scheduled
    Scheduled = False
    prefs = paths.Preferences()
    realise = prefs.realise_drops if prefs else True
    for scene in bpy.data.scenes:
        if realise:
            for empty in Dropped(scene):
                Realise(scene, empty)
        transparent_output.RepairLayers(scene)
    return None


@persistent
def OnUpdate(scene, depsgraph):
    global Scheduled
    if Scheduled:
        return
    if LayersNeedWork(scene) or Dropped(scene):
        Scheduled = True
        # Change the scene after this update, not inside it.
        bpy.app.timers.register(Upkeep, first_interval=0.0)


@persistent
def OnLoad(_):
    for scene in bpy.data.scenes:
        transparent_output.RepairLayers(scene)


def Register():
    if OnUpdate not in bpy.app.handlers.depsgraph_update_post:
        bpy.app.handlers.depsgraph_update_post.append(OnUpdate)
    if OnLoad not in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.append(OnLoad)


def Unregister():
    if OnUpdate in bpy.app.handlers.depsgraph_update_post:
        bpy.app.handlers.depsgraph_update_post.remove(OnUpdate)
    if OnLoad in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.remove(OnLoad)
