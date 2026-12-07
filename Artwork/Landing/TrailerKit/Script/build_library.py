"""
Builds the kit's asset library, Library/TrailerKit.blend, with its catalogs.

- Cast: collection assets, ready to drag into a trailer scene: players on the BPS rig,
  the Sniffer meadow's mobs, and a torch.
- Poses: pose assets for the BPS player rig, the camel and the sniffer, from the
  Sniffer meadow and from the game's own animations.
- Looks: the trailer daylight worlds.

Every asset gets a thumbnail rendered in the trailer look. Run it in a background
Blender from the repository root:

    blender --background --factory-startup --python Artwork/Landing/TrailerKit/Script/build_library.py
"""

import math
import os
import sys
import uuid

import bpy
from mathutils import Euler, Vector

Kit = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(Kit, "Extension"))

from bedform_trailer import animation  # noqa: E402
from bedform_trailer import bedrock_entity as entity  # noqa: E402
from bedform_trailer import example_meadow as meadow  # noqa: E402
from bedform_trailer import gear  # noqa: E402
from bedform_trailer import paths  # noqa: E402
from bedform_trailer import players  # noqa: E402
from bedform_trailer import practical_light  # noqa: E402
from bedform_trailer import trailer_look as look  # noqa: E402

Output = os.path.join(Kit, "Library")
PreviewSize = 256
# Catalog UUIDs are fixed so that assets keep their catalogs across rebuilds.
Catalogs = {
    "Cast": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0001",
    "Cast/Players": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0002",
    "Cast/Mobs": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0003",
    "Cast/Props": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0004",
    "Poses": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0010",
    "Poses/Player": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0011",
    "Poses/Camel": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0012",
    "Poses/Sniffer": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0013",
    "Looks": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0020",
    "Looks/Worlds": "2f0c2d1e-5b8a-4a43-9a3e-1c7f6d1a0021"
}
Author = "Bedform Trailer Kit"


def WriteCatalogs():
    lines = [
        "# This is an Asset Catalog Definition file for Blender.",
        "#",
        "# Empty lines and lines starting with `#` will be ignored.",
        "# The first non-ignored line should be the version indicator.",
        "# Other lines are of the format \"UUID:catalog/path/for/assets:simple catalog name\"",
        "",
        "VERSION 1",
        ""
    ]
    for path, identifier in Catalogs.items():
        lines.append(identifier + ":" + path + ":" + path.replace("/", "-"))
    with open(os.path.join(Output, "blender_assets.cats.txt"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(lines) + "\n")


def UseGpu():
    try:
        cycles = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                cycles.compute_device_type = kind
            except TypeError:
                continue
            cycles.get_devices()
            devices = [device for device in cycles.devices if device.type == kind]
            if devices:
                for device in devices:
                    device.use = True
                return kind
    except (KeyError, AttributeError):
        pass
    return "CPU"


def Mark(block, catalog, description, tags=()):
    block.asset_mark()
    block.asset_data.catalog_id = Catalogs[catalog]
    block.asset_data.description = description
    block.asset_data.author = Author
    for tag in tags:
        block.asset_data.tags.new(tag, skip_if_exists=True)


class Studio:
    """
    Thumbnails in the kit scene: the trailer daylight from the front left and a camera
    that frames one subject while every other subject is left out of the view layer.
    """

    def __init__(self, scene):
        self.Scene = scene
        look.ConfigureRender(scene, width=PreviewSize, height=PreviewSize, samples=48, transparent=True)
        if UseGpu() == "CPU":
            scene.cycles.device = "CPU"
        values = look.LightingPresets["LATE_MORNING"]
        _, self.Sun = look.Daylight(scene, elevation=values["elevation"], rotation=135.0,
                                    sun_strength=values["sun"], sun_colour=values["sun_colour"],
                                    ambient=values["ambient"], horizon=values["horizon"], zenith=values["zenith"])
        data = bpy.data.cameras.new("Thumbnail camera")
        data.lens = 50.0
        self.Camera = bpy.data.objects.new("Thumbnail camera", data)
        scene.collection.objects.link(self.Camera)
        scene.camera = self.Camera
        self.Path = os.path.join(bpy.app.tempdir, "thumbnail.png")

    def Show(self, collection):
        """Leaves every top-level collection but `collection` out of the view layer."""
        for child in bpy.context.view_layer.layer_collection.children:
            child.exclude = child.collection != collection
        bpy.context.view_layer.update()

    def Frame(self, collection, azimuth=-32.0, elevation=12.0):
        """Aims the camera, from the front left, so the collection's rendered bounds fill the frame."""
        depsgraph = bpy.context.evaluated_depsgraph_get()
        points = []
        for obj in collection.all_objects:
            if obj.type != "MESH" or obj.hide_render or obj.get(practical_light.HaloMarker):
                continue
            evaluated = obj.evaluated_get(depsgraph)
            mesh = evaluated.to_mesh()
            points.extend(evaluated.matrix_world @ vertex.co for vertex in mesh.vertices)
            evaluated.to_mesh_clear()
        if not points:
            raise RuntimeError("Nothing renders in " + collection.name)
        low = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
        high = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
        centre = (low + high) / 2.0
        radius = max((point - centre).length for point in points)
        half_angle = math.atan(18.0 / self.Camera.data.lens)
        distance = radius / math.sin(half_angle) * 1.02
        direction = Vector((math.sin(math.radians(azimuth)), -math.cos(math.radians(azimuth)),
                            math.tan(math.radians(elevation)))).normalized()
        self.Camera.location = centre + direction * distance
        self.Camera.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
        self.Camera.data.clip_start = max(0.01, distance - radius * 1.5)
        self.Camera.data.clip_end = distance + radius * 2.0

    def Render(self, block, collection):
        """Renders `collection`, as it is posed now, as `block`'s preview."""
        self.Show(collection)
        self.Frame(collection)
        self.Scene.render.filepath = self.Path
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(self.Path)
        pixels = list(image.pixels)
        bpy.data.images.remove(image)
        preview = block.preview_ensure()
        preview.image_size = (PreviewSize, PreviewSize)
        preview.image_pixels_float.foreach_set(pixels)
        Renders.append(block.name)

    def Remove(self):
        for obj in (self.Camera, self.Sun):
            data = obj.data
            bpy.data.objects.remove(obj)
            if data.users == 0:
                if isinstance(data, bpy.types.Camera):
                    bpy.data.cameras.remove(data)
                else:
                    bpy.data.lights.remove(data)
        for child in bpy.context.view_layer.layer_collection.children:
            child.exclude = False


Renders = []


def KeyPose(armature, bones, name, catalog, description, studio, tags=()):
    """Stores the rig's current pose of `bones` as a pose asset and renders its thumbnail."""
    collection = armature.users_collection[0]
    studio.Show(collection)
    if armature.animation_data and armature.animation_data.action:
        armature.animation_data.action = None
    for bone_name in bones:
        pose_bone = armature.pose.bones[bone_name]
        rotation = "rotation_quaternion" if pose_bone.rotation_mode == "QUATERNION" else (
            "rotation_axis_angle" if pose_bone.rotation_mode == "AXIS_ANGLE" else "rotation_euler")
        for path in ("location", rotation, "scale"):
            pose_bone.keyframe_insert(path, frame=1, group=bone_name)
    action = armature.animation_data.action
    action.name = name
    armature.animation_data.action = None
    Mark(action, catalog, description, tags)
    studio.Render(action, collection)
    return action


def Unpose(armature):
    studio_collection = armature.users_collection[0]
    for child in bpy.context.view_layer.layer_collection.children:
        if child.collection == studio_collection:
            child.exclude = False
    players.ResetPose(armature)
    if armature.animation_data:
        armature.animation_data.action = None


def Main():
    os.makedirs(Output, exist_ok=True)
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    kit = bpy.context.scene
    kit.name = "Trailer Kit"
    studio = Studio(kit)
    library = entity.Cached(paths.Client())
    packs = entity.TexturePacks(paths.PackRoots(), library.Client, paths.Cache())
    cast = []

    def Cast(collection, catalog, description, tags=()):
        collection["bedform_cast"] = True
        Mark(collection, catalog, description, tags)
        cast.append(collection)
        return collection

    def NewCollection(name):
        collection = bpy.data.collections.new(name)
        kit.collection.children.link(collection)
        return collection

    # Players: each is the BPS rig's own collection.
    alex, _ = players.AddPlayer("Alex · Trails & Tales", paths.DataFile(meadow.AlexSkin), kit.collection,
                                slim=True, eyes="#fbfbfb", pupils="#236224")
    gear.TrailsAndTalesGear(alex, alex.users_collection[0], look.EntityMaterial)
    Cast(alex.users_collection[0], "Cast/Players", "Alex as in the Trails & Tales trailer: plum jacket, bare "
         "arms, pauldrons and a chestplate", ("player", "alex"))
    for skin, slim, label, pupils in (("textures/entity/alex", True, "Alex", "#236224"),
                                      ("textures/entity/steve", False, "Steve", "#3c2a6e")):
        try:
            path = packs.Find(skin)
        except FileNotFoundError:
            print("No skin for", label)
            continue
        rig, _ = players.AddPlayer(label, path, kit.collection, slim=slim, eyes="#fbfbfb", pupils=pupils)
        Cast(rig.users_collection[0], "Cast/Players", label + " in the resource pack's skin", ("player",))

    # Mobs, as the trailer era (1.20) built them: babies are the adults scaled down.
    camel, _ = entity.AddMob(library, packs, "minecraft:camel", NewCollection("Camel"), look.EntityMaterial,
                             name="Camel")
    Cast(camel.users_collection[0], "Cast/Mobs", "Camel", ("camel",))
    saddled, _ = entity.AddMob(library, packs, "minecraft:camel", NewCollection("Camel · saddled"),
                               look.EntityMaterial, name="Camel · saddled", query={"is_saddled": 1},
                               hidden_cubes={"saddle": (0, 1)})
    Cast(saddled.users_collection[0], "Cast/Mobs", "Camel with the saddle's girth and bridle but no seat, as "
         "ridden in the Trails & Tales trailer", ("camel",))
    baby, _ = entity.AddMob(library, packs, "minecraft:camel", NewCollection("Camel · baby"), look.EntityMaterial,
                            name="Camel · baby", scale=0.45)
    Cast(baby.users_collection[0], "Cast/Mobs", "Baby camel: the adult at 0.45, as in 1.20 and the Trails & "
         "Tales trailer", ("camel", "baby"))
    sniffer, _ = entity.AddMob(library, packs, "minecraft:sniffer", NewCollection("Sniffer"), look.EntityMaterial,
                               name="Sniffer")
    Cast(sniffer.users_collection[0], "Cast/Mobs", "Sniffer", ("sniffer",))
    snifflet, _ = entity.AddMob(library, packs, "minecraft:sniffer", NewCollection("Snifflet"),
                                look.EntityMaterial, name="Snifflet", scale=0.43)
    # 1.20's animation.sniffer.baby_transform.
    entity.PoseBedrock(snifflet, "head", position=(0.0, 1.0, 1.0), scale=1.2)
    Cast(snifflet.users_collection[0], "Cast/Mobs", "Snifflet: the sniffer at 0.43 with 1.20's bigger baby head, "
         "as in the Trails & Tales trailer", ("sniffer", "baby"))
    torch = NewCollection("Torch")
    practical_light.AddTorch("Torch", (0.0, 0.0, 0.0), torch, packs, halo_collection=torch)
    Cast(torch, "Cast/Props", "Standing torch with its flame light and halo", ("torch", "light"))

    for collection in cast:
        studio.Render(collection, collection)

    # Player poses, on the Trails & Tales Alex.
    Unpose(alex)
    KeyPose(alex, [bone.name for bone in alex.pose.bones], "Player · rest", "Poses/Player", "Every bone at rest",
            studio, ("player",))
    for name, steps, bones, description in (
            ("Player · riding, waving", meadow.RiderLegs + meadow.ReinsArm + meadow.WaveArm,
             ["Top Leg.L", "Top Leg.R", "Top Arm.R", "Bottom Arm.R", "Top Arm.L"],
             "Astride a mount, right hand on the reins, left arm waving: the Sniffer meadow's Alex"),
            ("Player · straddle", meadow.RiderLegs, ["Top Leg.L", "Top Leg.R"], "Legs astride a mount"),
            ("Player · reins", meadow.ReinsArm, ["Top Arm.R", "Bottom Arm.R"], "Right forearm forward, holding reins"),
            ("Player · wave", meadow.WaveArm, ["Top Arm.L"], "Left arm raised to wave")):
        Unpose(alex)
        meadow.PosePlayer(alex, steps)
        KeyPose(alex, bones, name, "Poses/Player", description, studio, ("player",))
    Unpose(alex)
    players.Turn(alex, "Head", (-15.0, 0.0, 0.0))
    KeyPose(alex, ["Head"], "Player · chin up", "Poses/Player", "Head tilted back 15 degrees", studio, ("player",))
    Unpose(alex)

    # Entity poses: the Sniffer meadow's, then stills from the game's own animations.
    def Entity(armature, name, bones, catalog, description, tags):
        KeyPose(armature, bones, name, catalog, description, studio, tags)
        animation.ResetBones(armature)

    camel_bones = [bone.name for bone in camel.pose.bones]
    for name, pose, description in (
            ("Camel · rest", {}, "Every bone at rest"),
            ("Camel · mid-stride", meadow.CamelStride, "Right legs lifted, every leg leaning the camel forward, "
             "as in the Sniffer meadow"),
            ("Camel · ears up", meadow.CamelEarsUp, "Ears raised to 45 degrees"),
            ("Camel · head low, glancing", meadow.CamelHeadLow, "Head lowered and turned to its right, as in the "
             "Sniffer meadow")):
        animation.ResetBones(camel)
        meadow.PoseEntity(camel, pose)
        Entity(camel, name, list(pose) or camel_bones, "Poses/Camel", description, ("camel",))
    sniffer_bones = [bone.name for bone in sniffer.pose.bones]
    animation.ResetBones(sniffer)
    Entity(sniffer, "Sniffer · rest", sniffer_bones, "Poses/Sniffer", "Every bone at rest", ("sniffer",))
    for armature, name, animation_id, time, catalog, description, tags in (
            (camel, "Camel · sitting", "animation.camel.sit", 0.0, "Poses/Camel",
             "Sitting, from the game's animation.camel.sit", ("camel",)),
            (camel, "Camel · walking", "animation.camel.walk", 0.375, "Poses/Camel",
             "A walking stride, from the game's animation.camel.walk", ("camel",)),
            (sniffer, "Sniffer · digging", "animation.sniffer.dig", 4.0, "Poses/Sniffer",
             "Mid-dig, from the game's animation.sniffer.dig", ("sniffer",)),
            (sniffer, "Sniffer · walking", "animation.sniffer.walk", 0.75, "Poses/Sniffer",
             "A walking stride, from the game's animation.sniffer.walk", ("sniffer",)),
            (sniffer, "Sniffer · searching", "animation.sniffer.search", 1.0, "Poses/Sniffer",
             "Nose down, from the game's animation.sniffer.search", ("sniffer",))):
        definition = library.Animations.get(animation_id)
        if not definition:
            print("No animation", animation_id)
            continue
        moved = animation.Apply(armature, animation.Sample(definition, time))
        Entity(armature, name, moved, catalog, description, tags)

    # Worlds: the sky fill of each daylight preset. The sun is the scene's, so the
    # Trailer panel's lighting preset sets both.
    for key in ("LATE_MORNING", "GOLDEN_HOUR"):
        values = look.LightingPresets[key]
        world, _ = look.Daylight(kit, elevation=values["elevation"], rotation=values["rotation"],
                                 sun_strength=values["sun"], sun_colour=values["sun_colour"],
                                 ambient=values["ambient"], horizon=values["horizon"], zenith=values["zenith"])
        copy = world.copy()
        copy.name = "Trailer sky · " + values["label"].lower()
        Mark(copy, "Looks/Worlds", "The trailer sky fill for " + values["label"].lower() + ". Pair it with the "
             "Trailer panel's lighting preset of the same name, which also sets the sun", ("world",))
        size = 64
        top = look.Linear(values["zenith"])
        bottom = look.Linear(values["horizon"])
        pixels = []
        for row in range(size):
            share = row / (size - 1)
            colour = [(b + (t - b) * share) ** (1.0 / 2.2) for b, t in zip(bottom[:3], top[:3])]
            pixels.extend((colour + [1.0]) * size)
        preview = copy.preview_ensure()
        preview.image_size = (size, size)
        preview.image_pixels_float.foreach_set(pixels)
        Renders.append(copy.name)

    # The scene keeps only the cast, each subject at the origin in its own collection.
    studio.Remove()
    kit.world = None
    for image in bpy.data.images:
        if image.type == "IMAGE" and not image.packed_file:
            image.pack()
    WriteCatalogs()
    target = os.path.join(Output, "TrailerKit.blend")
    bpy.ops.wm.save_as_mainfile(filepath=target, compress=True, relative_remap=True)
    print("Previews:", len(Renders))
    for name in Renders:
        print("  ", name)
    print("Saved", target)


Main()
