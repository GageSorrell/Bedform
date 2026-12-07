"""
The Trailer tab in the 3D viewport's sidebar, and a Bedrock menu in Add (Shift A).
"""

import bpy

from . import cast
from . import operators


class Panel:
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Trailer"


class VIEW3D_PT_bedform_trailer(Panel, bpy.types.Panel):
    bl_label = "Trailer Scene"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        if not scene.get("bedform_trailer"):
            layout.label(text="This scene is not set up for trailer renders.", icon="INFO")
            layout.operator("bedform.setup_scene", icon="SCENE_DATA")
            layout.separator()
            layout.operator("bedform.build_example", icon="FILE_BLEND")
            return
        settings = scene.bedform_trailer
        layout.operator_menu_enum("bedform.lighting", "preset", text="Lighting Preset", icon="LIGHT_SUN")
        column = layout.column(align=True)
        column.prop(settings, "sun_strength")
        column.prop(settings, "sun_elevation")
        column.prop(settings, "sun_rotation")
        layout.prop(settings, "sun_colour")
        column = layout.column(align=True)
        column.prop(settings, "sky_strength")
        row = column.row(align=True)
        row.prop(settings, "horizon", text="")
        row.prop(settings, "zenith", text="")
        layout.prop(settings, "ground")


class VIEW3D_PT_bedform_trailer_output(Panel, bpy.types.Panel):
    bl_label = "Look & Output"
    bl_parent_id = "VIEW3D_PT_bedform_trailer"
    bl_options = {"DEFAULT_CLOSED"}

    @classmethod
    def poll(cls, context):
        return bool(context.scene.get("bedform_trailer"))

    def draw(self, context):
        layout = self.layout
        settings = context.scene.bedform_trailer
        column = layout.column(align=True)
        column.prop(settings, "haze")
        column.prop(settings, "haze_depth")
        column = layout.column(align=True)
        column.prop(settings, "saturation")
        column.prop(settings, "bloom")
        column.prop(settings, "bloom_threshold")
        layout.prop(settings, "shadow")
        layout.operator("bedform.repair_layers", icon="RENDERLAYERS")
        layout.label(text="Renders are transparent PNGs for web pages.", icon="IMAGE_RGB_ALPHA")


class VIEW3D_PT_bedform_trailer_dress(Panel, bpy.types.Panel):
    bl_label = "Dress"
    bl_parent_id = "VIEW3D_PT_bedform_trailer"

    def draw(self, context):
        layout = self.layout
        column = layout.column(align=True)
        column.operator("bedform.add_mob", icon="MONKEY")
        column.operator("bedform.add_player", icon="ARMATURE_DATA")
        column.operator("bedform.add_torch", icon="LIGHT_POINT")
        column.operator("bedform.add_gear", icon="MOD_CLOTH")
        layout.menu("VIEW3D_MT_bedform_kit_cast", icon="ASSET_MANAGER")
        layout.label(text="Or drag subjects from the Asset Browser.", icon="INFO")


class VIEW3D_PT_bedform_trailer_pose(Panel, bpy.types.Panel):
    bl_label = "Pose"
    bl_parent_id = "VIEW3D_PT_bedform_trailer"

    def draw(self, context):
        layout = self.layout
        rig = operators.ActiveRig(context)
        if rig is None:
            layout.label(text="Select a rig to pose it.", icon="INFO")
            return
        layout.label(text=rig.name, icon="ARMATURE_DATA")
        column = layout.column(align=True)
        column.operator("bedform.face_camera", icon="CAMERA_DATA")
        column.operator("bedform.reset_pose", icon="LOOP_BACK")
        if context.mode == "POSE":
            column.operator("bedform.bedrock_rotate", icon="ORIENTATION_GIMBAL")
        if operators.IsEntity(rig):
            column.operator("bedform.bedrock_animation", icon="ACTION")
        if context.mode != "POSE":
            layout.label(text="Pose Mode shows pose assets below the view.", icon="ASSET_MANAGER")


class VIEW3D_MT_bedform_kit_cast(bpy.types.Menu):
    bl_label = "Trailer Kit Subjects"

    def draw(self, context):
        layout = self.layout
        names = cast.CastNames()
        if not names:
            layout.label(text="Kit library not found: set it in the add-on's preferences")
            return
        for name in names:
            layout.operator("bedform.add_kit_cast", text=name).collection = name


class VIEW3D_MT_bedform_add(bpy.types.Menu):
    bl_label = "Bedrock"

    def draw(self, context):
        layout = self.layout
        layout.operator_context = "INVOKE_DEFAULT"
        layout.operator("bedform.add_mob", text="Mob…", icon="MONKEY")
        layout.operator("bedform.add_player", text="Player", icon="ARMATURE_DATA")
        layout.operator("bedform.add_torch", text="Torch", icon="LIGHT_POINT")
        layout.separator()
        layout.menu("VIEW3D_MT_bedform_kit_cast", icon="ASSET_MANAGER")


def AddMenu(self, context):
    self.layout.menu("VIEW3D_MT_bedform_add", icon="MONKEY")


Classes = (
    VIEW3D_PT_bedform_trailer,
    VIEW3D_PT_bedform_trailer_output,
    VIEW3D_PT_bedform_trailer_dress,
    VIEW3D_PT_bedform_trailer_pose,
    VIEW3D_MT_bedform_kit_cast,
    VIEW3D_MT_bedform_add
)


def Register():
    for cls in Classes:
        bpy.utils.register_class(cls)
    bpy.types.VIEW3D_MT_add.append(AddMenu)


def Unregister():
    bpy.types.VIEW3D_MT_add.remove(AddMenu)
    for cls in reversed(Classes):
        bpy.utils.unregister_class(cls)
