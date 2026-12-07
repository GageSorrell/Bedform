"""
The kit's operators: setting up a trailer scene, dressing it with Bedrock mobs,
players, gear and torches, and posing rigs in Bedrock's terms.
"""

import os

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, FloatVectorProperty, IntProperty, StringProperty

from . import animation
from . import bedrock_entity as entity
from . import cast
from . import example_meadow
from . import gear
from . import paths
from . import players
from . import practical_light
from . import scene_setup
from . import trailer_look as look
from . import transparent_output


def Library():
    return entity.Cached(paths.Client())


def Packs(library):
    return entity.TexturePacks(paths.PackRoots(), library.Client, paths.Cache())


def ObjectMode(context):
    if context.mode != "OBJECT" and context.view_layer.objects.active:
        bpy.ops.object.mode_set(mode="OBJECT")


def TargetCollection(context):
    """The active collection, unless it is the scene's own or the hidden stage: then Cast."""
    collection = context.collection
    stage_names = (transparent_output.StageName, transparent_output.StageCopyName, practical_light.HalosName)
    if collection is None or collection == context.scene.collection or collection.name in stage_names:
        collection = scene_setup.Collection(scene_setup.CastName, context.scene.collection)
    return collection


def Select(context, obj):
    for selected in list(context.selected_objects):
        selected.select_set(False)
    obj.select_set(True)
    context.view_layer.objects.active = obj


def IsPlayer(obj):
    return obj is not None and obj.type == "ARMATURE" and "Top Arm.L" in obj.pose.bones


def IsEntity(obj):
    return obj is not None and obj.type == "ARMATURE" and "bedrock_geometry" in obj


def ActiveRig(context):
    obj = context.active_object
    if obj and obj.type != "ARMATURE" and obj.parent and obj.parent.type == "ARMATURE":
        obj = obj.parent
    return obj if obj and obj.type == "ARMATURE" else None


class BEDFORM_OT_setup_scene(bpy.types.Operator):
    """Set up this scene for trailer renders: lighting, hidden ground, camera and transparent output"""

    bl_idname = "bedform.setup_scene"
    bl_label = "Set Up Trailer Scene"
    bl_options = {"REGISTER", "UNDO"}

    preset: EnumProperty(name="Lighting", items=look.PresetItems())
    ground: FloatVectorProperty(name="Ground", subtype="COLOR", size=3, min=0.0, max=1.0,
                                default=look.Linear(scene_setup.DefaultGround)[:3])
    samples: IntProperty(name="Samples", min=1, default=256)

    def execute(self, context):
        scene = context.scene
        owners = [other for other in bpy.data.scenes if other != scene and other.get("bedform_trailer")]
        if owners:
            self.report({"WARNING"}, "Scene \"" + owners[0].name + "\" already uses the trailer stage; "
                        "one trailer scene per file")
        ObjectMode(context)
        scene_setup.SetupTrailerScene(scene, preset=self.preset, samples=self.samples)
        material = bpy.data.materials.get(scene_setup.GroundMaterial)
        if material:
            material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*self.ground, 1.0)
        return {"FINISHED"}


class BEDFORM_OT_lighting(bpy.types.Operator):
    """Set the sun, sky, haze and grade to a lighting preset"""

    bl_idname = "bedform.lighting"
    bl_label = "Apply Lighting Preset"
    bl_options = {"REGISTER", "UNDO"}

    preset: EnumProperty(name="Lighting", items=look.PresetItems())

    def execute(self, context):
        look.ApplyLighting(context.scene, self.preset)
        practical_light.EnsureGroups(context.scene)
        return {"FINISHED"}


EntityItems = []


def EntityEnum(self, context):
    if not EntityItems:
        try:
            library = Library()
        except FileNotFoundError:
            return [("", "No Bedrock client found", "")]
        for identifier in library.Buildable():
            short = identifier.split(":")[-1]
            EntityItems.append((identifier, short.replace("_", " ").capitalize(), identifier))
    return EntityItems


# Blender keeps pointers into the strings dynamic enums return: every list is kept for
# the session, one per mob or rig.
VariantItems = {}
TextureItems = {}


def VariantEnum(self, context):
    if self.identifier not in VariantItems:
        entity_data = Library().Entities.get(self.identifier, {}) if EntityItems else {}
        VariantItems[self.identifier] = [(key, key.replace("_", " ").capitalize(), value)
                                         for key, value in (entity_data.get("geometry") or {"default": ""}).items()]
    return VariantItems[self.identifier]


def TextureEnum(self, context):
    if self.identifier not in TextureItems:
        entity_data = Library().Entities.get(self.identifier, {}) if EntityItems else {}
        TextureItems[self.identifier] = [("AUTO", "Match variant", "The variant's own texture, else the default")] + [
            (key, key.replace("_", " ").capitalize(), value)
            for key, value in (entity_data.get("textures") or {}).items()]
    return TextureItems[self.identifier]


class BEDFORM_OT_add_mob(bpy.types.Operator):
    """Add a rigged Bedrock mob from the installed game, textured from the resource packs"""

    bl_idname = "bedform.add_mob"
    bl_label = "Add Bedrock Mob"
    bl_options = {"REGISTER", "UNDO"}
    bl_property = "identifier"

    identifier: EnumProperty(name="Mob", items=EntityEnum)
    variant: EnumProperty(name="Geometry", items=VariantEnum)
    texture: EnumProperty(name="Texture", items=TextureEnum)
    scale: FloatProperty(name="Scale", min=0.01, default=1.0)
    saddled: BoolProperty(name="Saddled", description="Show saddle-like parts (query.is_saddled)")
    ridden: BoolProperty(name="Has rider", description="Show parts shown while ridden (query.has_rider)")
    chested: BoolProperty(name="Chested", description="Show chests (query.is_chested)")
    tamed: BoolProperty(name="Tamed", description="Show tamed parts, such as collars (query.is_tamed)")
    sheared: BoolProperty(name="Sheared", description="Show the sheared look (query.is_sheared)")

    def invoke(self, context, event):
        context.window_manager.invoke_search_popup(self)
        return {"RUNNING_MODAL"}

    def execute(self, context):
        if not self.identifier:
            return {"CANCELLED"}
        ObjectMode(context)
        library = Library()
        packs = Packs(library)
        name = self.identifier.split(":")[-1].replace("_", " ").capitalize()
        if self.variant and self.variant != "default":
            name += " · " + self.variant.replace("_", " ")
        collection = bpy.data.collections.new(name)
        TargetCollection(context).children.link(collection)
        query = {
            "has_rider": self.ridden,
            "is_chested": self.chested,
            "is_saddled": self.saddled,
            "is_sheared": self.sheared,
            "is_tamed": self.tamed
        }
        try:
            armature, _ = entity.AddMob(library, packs, self.identifier, collection, look.EntityMaterial,
                                        variant=self.variant or "default",
                                        texture=None if self.texture in ("", "AUTO") else self.texture,
                                        name=name, scale=self.scale, query=query)
        except (FileNotFoundError, KeyError) as error:
            bpy.data.collections.remove(collection)
            self.report({"ERROR"}, "Could not build " + self.identifier + ": " + str(error))
            return {"CANCELLED"}
        armature.location = context.scene.cursor.location
        Select(context, armature)
        transparent_output.RepairLayers(context.scene)
        return {"FINISHED"}


class BEDFORM_OT_add_player(bpy.types.Operator):
    """Add a player on the BPS Character Rig v4, with a skin and trailer-sized clothes"""

    bl_idname = "bedform.add_player"
    bl_label = "Add Player"
    bl_options = {"REGISTER", "UNDO"}

    name: StringProperty(name="Name", default="Player")
    skin: StringProperty(name="Skin", description="A 64 x 64 skin; empty uses the resource pack's Alex or "
                         "Steve", subtype="FILE_PATH")
    slim: BoolProperty(name="Slim arms", default=True)
    eyes: FloatVectorProperty(name="Eye whites", subtype="COLOR", size=3, min=0.0, max=1.0,
                              default=(0.96, 0.96, 0.96))
    pupils: FloatVectorProperty(name="Pupils", subtype="COLOR", size=3, min=0.0, max=1.0,
                                default=(0.017, 0.122, 0.018))
    outer_layer: EnumProperty(name="Clothes", items=[
        ("TRAILER", "Trailer", "Bulkier outer layer, as the trailers dress players (trousers 1.5 px proud)"),
        ("GAME", "Game", "The game's outer layer, 0.25 px proud (0.5 px for the hat)")
    ])
    trails_gear: BoolProperty(name="Trails & Tales gear", description="Pauldrons and a chestplate, as Alex wears "
                              "in the Trails & Tales trailer")

    def execute(self, context):
        ObjectMode(context)
        skin = bpy.path.abspath(self.skin) if self.skin else None
        if not skin:
            library = Library()
            try:
                skin = Packs(library).Find("textures/entity/alex" if self.slim else "textures/entity/steve")
            except FileNotFoundError:
                self.report({"ERROR"}, "No skin given and none found in the resource packs")
                return {"CANCELLED"}
        if not os.path.isfile(skin):
            self.report({"ERROR"}, "Skin not found: " + skin)
            return {"CANCELLED"}
        inflation = None if self.outer_layer == "TRAILER" else {"head": (0.5, 0.5), "leg": (0.25, 0.25)}
        hex_colour = "#%02x%02x%02x"

        def Hex(colour):
            # The rig's colour inputs take sRGB hex, as players.AddPlayer does.
            def Encode(value):
                value = max(0.0, min(1.0, value))
                encoded = value * 12.92 if value <= 0.0031308 else 1.055 * value ** (1.0 / 2.4) - 0.055
                return int(round(encoded * 255))
            return hex_colour % tuple(Encode(channel) for channel in colour)

        try:
            armature, _ = players.AddPlayer(self.name, skin, TargetCollection(context), slim=self.slim,
                                            eyes=Hex(self.eyes), pupils=Hex(self.pupils), inflation=inflation)
        except (FileNotFoundError, OSError) as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        if self.trails_gear:
            gear.TrailsAndTalesGear(armature, armature.users_collection[0], look.EntityMaterial)
        armature.location = context.scene.cursor.location
        Select(context, armature)
        transparent_output.RepairLayers(context.scene)
        return {"FINISHED"}


class BEDFORM_OT_add_gear(bpy.types.Operator):
    """Give the active player the Trails & Tales pauldrons and chestplate"""

    bl_idname = "bedform.add_gear"
    bl_label = "Add Trails & Tales Gear"
    bl_options = {"REGISTER", "UNDO"}

    left_pad: FloatVectorProperty(name="Left pad offset", description="Pixels along the left upper arm: out, "
                                  "up, back", size=3)
    right_pad: FloatVectorProperty(name="Right pad offset", description="Pixels along the right upper arm: out, "
                                   "up, back", size=3)

    @classmethod
    def poll(cls, context):
        return IsPlayer(ActiveRig(context))

    def execute(self, context):
        ObjectMode(context)
        armature = ActiveRig(context)
        for obj in list(bpy.data.objects):
            if obj.parent == armature and obj.name.startswith(armature.name + " · gear"):
                bpy.data.objects.remove(obj)
        gear.TrailsAndTalesGear(armature, armature.users_collection[0], look.EntityMaterial,
                                pauldron_offsets={"Top Arm.L": tuple(self.left_pad), "Top Arm.R": tuple(self.right_pad)})
        return {"FINISHED"}


class BEDFORM_OT_add_torch(bpy.types.Operator):
    """Add a standing torch with its light and halo at the 3D cursor"""

    bl_idname = "bedform.add_torch"
    bl_label = "Add Torch"
    bl_options = {"REGISTER", "UNDO"}

    power: FloatProperty(name="Power", min=0.0, default=45.0, subtype="POWER", unit="POWER")

    def execute(self, context):
        ObjectMode(context)
        library = Library()
        try:
            torch, _, _ = practical_light.AddTorch("Torch", tuple(context.scene.cursor.location),
                                                   TargetCollection(context), Packs(library), power=self.power)
        except FileNotFoundError as error:
            self.report({"ERROR"}, "Torch texture not found: " + str(error))
            return {"CANCELLED"}
        Select(context, torch)
        transparent_output.RepairLayers(context.scene)
        return {"FINISHED"}


class BEDFORM_OT_bedrock_rotate(bpy.types.Operator):
    """Pose the active bone with Bedrock animation values (degrees and pixels)"""

    bl_idname = "bedform.bedrock_rotate"
    bl_label = "Bedrock Pose Bone"
    bl_options = {"REGISTER", "UNDO"}

    rotation: FloatVectorProperty(name="Rotation", description="Bedrock [x, y, z] in degrees", size=3)
    position: FloatVectorProperty(name="Position", description="Bedrock [x, y, z] in pixels (entity rigs)",
                                  size=3)
    space: EnumProperty(name="Space", items=[
        ("ENTITY", "Animation value", "Set the bone as a Bedrock animation would (entity rigs): replaces its pose"),
        ("CHARACTER", "Character", "Turn the bone further, about axes of the whole character: x pitches, y "
         "turns to its right, z rolls"),
        ("BONE", "Bone", "Turn the bone further, about its own posed axes")
    ])

    @classmethod
    def poll(cls, context):
        return context.active_pose_bone is not None

    def invoke(self, context, event):
        self.space = "ENTITY" if IsEntity(context.active_object) else "CHARACTER"
        return self.execute(context)

    def execute(self, context):
        armature = context.active_object
        bone = context.active_pose_bone.name
        if self.space == "ENTITY":
            entity.PoseBedrock(armature, bone, rotation=tuple(self.rotation), position=tuple(self.position))
        elif self.space == "CHARACTER":
            players.Rotate(armature, bone, tuple(self.rotation))
        else:
            players.Turn(armature, bone, tuple(self.rotation))
        return {"FINISHED"}


class BEDFORM_OT_face_camera(bpy.types.Operator):
    """Turn the active rig's trunk and head to face the scene camera, keeping the arms with the trunk"""

    bl_idname = "bedform.face_camera"
    bl_label = "Face Camera"
    bl_options = {"REGISTER", "UNDO"}

    trunk: BoolProperty(name="Trunk", description="Turn the trunk about the vertical (players)", default=True)
    head: BoolProperty(name="Head", description="Aim the head at the camera", default=True)
    tilt: FloatVectorProperty(name="Then turn head", description="Bedrock [x, y, z] degrees in the head's own "
                              "frame after aiming: negative x lifts the chin", size=3)

    @classmethod
    def poll(cls, context):
        return ActiveRig(context) is not None and context.scene.camera is not None

    def execute(self, context):
        armature = ActiveRig(context)
        target = context.scene.camera.matrix_world.translation
        bones = armature.pose.bones
        trunk = "Torso" if "Torso" in bones else None
        head = "Head" if "Head" in bones else ("head" if "head" in bones else None)
        if self.trunk and trunk:
            players.Aim(armature, trunk, target, yaw_only=True)
        if self.head and head:
            players.Aim(armature, head, target)
            if any(self.tilt):
                players.Turn(armature, head, tuple(self.tilt))
        return {"FINISHED"}


class BEDFORM_OT_reset_pose(bpy.types.Operator):
    """Return every bone of the active rig to its rest pose"""

    bl_idname = "bedform.reset_pose"
    bl_label = "Reset Pose"
    bl_options = {"REGISTER", "UNDO"}

    @classmethod
    def poll(cls, context):
        return ActiveRig(context) is not None

    def execute(self, context):
        players.ResetPose(ActiveRig(context))
        return {"FINISHED"}


AnimationItems = {}
NoAnimation = [("", "Select a Bedrock mob rig", "")]


def AnimationEnum(self, context):
    armature = ActiveRig(context)
    if armature is None or not IsEntity(armature):
        return NoAnimation
    key = (armature.get("bedrock_entity"), armature.get("bedrock_geometry"))
    if key not in AnimationItems:
        items = [(identifier, short.replace("_", " ").capitalize(), identifier)
                 for short, identifier in animation.EntityAnimations(Library(), armature)]
        AnimationItems[key] = items or [("", "No animations for this mob", "")]
    return AnimationItems[key]


class BEDFORM_OT_bedrock_animation(bpy.types.Operator):
    """Pose or animate the active mob rig with one of the game's own animations"""

    bl_idname = "bedform.bedrock_animation"
    bl_label = "Apply Bedrock Animation"
    bl_options = {"REGISTER", "UNDO"}
    bl_property = "animation"

    animation: EnumProperty(name="Animation", items=AnimationEnum)
    mode: EnumProperty(name="Mode", items=[
        ("POSE", "Pose", "Pose the rig as the animation is at one moment"),
        ("BAKE", "Animate", "Key the rig at every frame of a frame range")
    ])
    time: FloatProperty(name="Time", description="Seconds into the animation", min=0.0, default=0.0, unit="TIME")
    frame_start: IntProperty(name="Start", default=1)
    frame_end: IntProperty(name="End", default=48)
    speed: FloatProperty(name="Speed", description="Animation time per second, as a walk's pace", min=0.0,
                         default=1.0)

    @classmethod
    def poll(cls, context):
        return IsEntity(ActiveRig(context))

    def invoke(self, context, event):
        self.frame_start = context.scene.frame_start
        self.frame_end = context.scene.frame_end
        context.window_manager.invoke_search_popup(self)
        return {"RUNNING_MODAL"}

    def execute(self, context):
        if not self.animation:
            return {"CANCELLED"}
        armature = ActiveRig(context)
        library = Library()
        definition = library.Animations.get(self.animation)
        if definition is None:
            return {"CANCELLED"}
        if self.mode == "POSE":
            animation.Apply(armature, animation.Sample(definition, self.time))
        else:
            if armature.animation_data and armature.animation_data.action:
                armature.animation_data.action = None
            animation.Bake(armature, [definition], self.frame_start, self.frame_end, speed=self.speed,
                           offset=self.time)
            context.scene.frame_set(context.scene.frame_current)
        return {"FINISHED"}


class BEDFORM_OT_add_kit_cast(bpy.types.Operator):
    """Add a ready-made subject from the Bedform Trailer Kit library at the 3D cursor"""

    bl_idname = "bedform.add_kit_cast"
    bl_label = "Add From Trailer Kit"
    bl_options = {"REGISTER", "UNDO"}

    collection: StringProperty(name="Collection")

    def execute(self, context):
        ObjectMode(context)
        try:
            added = cast.Append(self.collection, TargetCollection(context), context.scene.cursor.location)
        except (FileNotFoundError, KeyError) as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        roots = [obj for obj in added.all_objects if obj.parent is None]
        if roots:
            Select(context, next((obj for obj in roots if obj.type == "ARMATURE"), roots[0]))
        transparent_output.RepairLayers(context.scene)
        return {"FINISHED"}


class BEDFORM_OT_repair_layers(bpy.types.Operator):
    """Re-check the transparent output's view layers after adding collections or objects"""

    bl_idname = "bedform.repair_layers"
    bl_label = "Check Trailer Layers"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        changed = transparent_output.RepairLayers(context.scene)
        self.report({"INFO"}, "Fixed %d view-layer settings" % changed if changed else "Trailer layers are in order")
        return {"FINISHED"}


class BEDFORM_OT_build_example(bpy.types.Operator):
    """Replace everything in this file with the Sniffer meadow example (Trails & Tales still 02)"""

    bl_idname = "bedform.build_example"
    bl_label = "Build Sniffer Meadow Example"
    bl_options = {"REGISTER", "UNDO"}

    def invoke(self, context, event):
        return context.window_manager.invoke_confirm(self, event, message="This replaces everything in the "
                                                     "current file with the example.", confirm_text="Build")

    def execute(self, context):
        ObjectMode(context)
        try:
            example_meadow.Build()
        except FileNotFoundError as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        return {"FINISHED"}


Classes = (
    BEDFORM_OT_setup_scene,
    BEDFORM_OT_lighting,
    BEDFORM_OT_add_mob,
    BEDFORM_OT_add_player,
    BEDFORM_OT_add_gear,
    BEDFORM_OT_add_torch,
    BEDFORM_OT_bedrock_rotate,
    BEDFORM_OT_face_camera,
    BEDFORM_OT_reset_pose,
    BEDFORM_OT_bedrock_animation,
    BEDFORM_OT_add_kit_cast,
    BEDFORM_OT_repair_layers,
    BEDFORM_OT_build_example
)
