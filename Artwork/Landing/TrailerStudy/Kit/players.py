"""
Player characters on the BPS Character Rig v4 (Squared Media), from the Artwork library.

Each call appends a fresh copy of the rig, so every character owns its skin, face
colours and pose. The rig faces -Y like the Bedrock entities.
"""

import math
import os

import bpy
from mathutils import Matrix, Quaternion, Vector

import bedrock_entity

RigFile = r"E:\Bedform\Artwork\Animation\BPS_Rig_v4\BPS Character Rig V4.0.9.blend"


def Linear(hex_colour):
    value = hex_colour.lstrip("#")
    result = []
    for index in range(0, 6, 2):
        channel = int(value[index:index + 2], 16) / 255.0
        result.append(channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4)
    return (result[0], result[1], result[2], 1.0)


def AddPlayer(name, skin_path, collection, slim=False, eyes=None, pupils=None, eyebrows=False,
              mouth=False, bevel=0.0045, rig_file=RigFile):
    """
    Appends a BPS rig as a character. `pupils` is a hex colour or a (right, left) pair;
    `eyes` the eye-white colour. With `mouth` off, the skin's own mouth shows.
    """
    before = set(bpy.data.objects)
    with bpy.data.libraries.load(rig_file, link=False) as (source, target):
        target.collections = ["BPS Character Rig"]
    rig_collection = target.collections[0]
    rig_collection.name = name
    collection.children.link(rig_collection)
    new = [obj for obj in bpy.data.objects if obj not in before]
    armature = [obj for obj in new if obj.type == "ARMATURE"][0]
    armature.name = name
    armature.data.name = name + " · rig"
    controls = [obj for obj in new if obj.name.startswith("BPS v4 - Materials")][0]
    controls.name = name + " · controls"
    for obj in new:
        if obj.name.startswith("BPS v4 - "):
            obj.name = name + " · " + obj.name[len("BPS v4 - "):]

    bpy.context.view_layer.update()
    GameShells(new)

    materials = {}
    for obj in new:
        for slot in obj.material_slots:
            if slot.material and slot.material.name.split(".")[0] in ("Skin", "Eyebrows", "Eyes", "Pupils", "Teeth", "Mouth"):
                materials[slot.material.name.split(".")[0]] = slot.material
    for key, material in materials.items():
        material.name = name + " · " + key

    skin = bpy.data.images.load(skin_path, check_existing=True)
    skin_material = materials["Skin"]
    skin_material.node_tree.nodes["Image Texture"].image = skin
    group_node = [node for node in skin_material.node_tree.nodes if node.bl_idname == "ShaderNodeGroup"][0]
    group = group_node.node_tree.copy()
    group.name = name + " · skin shader"
    group_node.node_tree = group
    TrailerSkinShader(group, bevel)

    controls["Slim Arms"] = 1 if slim else 0
    controls[" Eyebrows"] = 1 if eyebrows else 0
    controls[" Mouth"] = 1 if mouth else 0
    if eyes:
        node = materials["Eyes"].node_tree.nodes["Group"]
        for socket in ("Right 1", "Right 2", "Left 1", "Left 2"):
            node.inputs[socket].default_value = Linear(eyes)
    if pupils:
        right, left = (pupils, pupils) if isinstance(pupils, str) else pupils
        node = materials["Pupils"].node_tree.nodes["Group"]
        node.inputs["2 Pupils"].default_value = 0 if right == left else 1
        node.inputs["Right 1"].default_value = Linear(right)
        node.inputs["Right 2"].default_value = Linear(right)
        node.inputs["Left 1"].default_value = Linear(left)
        node.inputs["Left 2"].default_value = Linear(left)
    # Pose with forward kinematics by default; Bedrock animation values are FK rotations.
    for limb in ("Top Leg.L", "Top Leg.R", "Top Arm.L", "Top Arm.R"):
        armature.pose.bones[limb]["FK <-> IK"] = 0
    controls.update_tag()
    armature.update_tag()
    armature["bedform_player_skin"] = skin_path
    return armature, controls


# Outer-layer shell sizes in game pixels per face, as (across, along the limb). The game
# uses 0.25 (0.5 for the hat); the trailers' clothes are bulkier, notably trousers.
ShellInflation = {
    "head": (0.5, 0.5),
    "leg": (1.5, 0.5)
}
DefaultInflation = (0.25, 0.25)


def GameShells(objects, inflation=None):
    """
    Resizes the rig's outer-layer shells, which BPS scales by 5%, to stand a fixed
    distance proud of each base-layer face: `inflation` maps a part name ("head", "leg",
    "arm", "torso") to (across, along) in game pixels, after ShellInflation.
    """
    sizes = dict(ShellInflation, **(inflation or {}))
    meshes = {obj.name: obj for obj in objects if obj.type == "MESH"}
    for name, layer in meshes.items():
        if " · mesh layer " not in name:
            continue
        base = meshes.get(name.replace(" · mesh layer ", " · mesh "))
        if base is None or not layer.data.vertices or not base.data.vertices:
            continue
        if layer.data.users > 1:
            layer.data = layer.data.copy()
        part = name.split(" · mesh layer ")[1]
        across, along = next((value for key, value in sizes.items() if part.startswith(key)), DefaultInflation)
        to_layer = layer.matrix_world.inverted() @ base.matrix_world
        points = [to_layer @ vertex.co for vertex in base.data.vertices]
        scale = layer.matrix_world.to_scale()
        spans = [(max(point[axis] for point in points) - min(point[axis] for point in points)) * scale[axis]
                 for axis in range(3)]
        length_axis = spans.index(max(spans))
        inflate = [(along if axis == length_axis else across) / 16.0 for axis in range(3)]
        low = [min(point[axis] for point in points) - inflate[axis] / scale[axis] for axis in range(3)]
        high = [max(point[axis] for point in points) + inflate[axis] / scale[axis] for axis in range(3)]
        current_low = [min(vertex.co[axis] for vertex in layer.data.vertices) for axis in range(3)]
        current_high = [max(vertex.co[axis] for vertex in layer.data.vertices) for axis in range(3)]

        def Remap(co):
            for axis in range(3):
                span = current_high[axis] - current_low[axis]
                share = (co[axis] - current_low[axis]) / span if span else 0.5
                co[axis] = low[axis] + share * (high[axis] - low[axis])

        for vertex in layer.data.vertices:
            Remap(vertex.co)
        # A mesh with shape keys is drawn from its keys, not its vertices: the limbs' bend
        # keys must be resized with it, or the render keeps BPS's shell.
        if layer.data.shape_keys:
            for block in layer.data.shape_keys.key_blocks:
                for point in block.data:
                    Remap(point.co)
        layer.data.update()


def ResetPose(armature):
    for pose_bone in armature.pose.bones:
        pose_bone.location = (0.0, 0.0, 0.0)
        pose_bone.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pose_bone.rotation_euler = (0.0, 0.0, 0.0)
        pose_bone.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


def TrailerSkinShader(group, bevel):
    """Gives the rig's skin shader the trailer material response and a hard cutout."""
    shader = group.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.85
    shader.inputs["Specular IOR Level"].default_value = 0.08
    edges = group.nodes.new("ShaderNodeBevel")
    edges.name = "Trailer bevel"
    edges.samples = 8
    edges.inputs["Radius"].default_value = bevel
    edges.location = (shader.location.x - 260, shader.location.y - 320)
    group.links.new(edges.outputs["Normal"], shader.inputs["Normal"])
    cutout = group.nodes.new("ShaderNodeMath")
    cutout.name = "Trailer cutout"
    cutout.operation = "GREATER_THAN"
    cutout.inputs[1].default_value = 0.5
    inputs = group.nodes["Group Input"]
    mix = group.nodes["Mix Shader"]
    for link in list(group.links):
        if link.to_node == mix and link.to_socket.name == "Factor":
            group.links.remove(link)
    group.links.new(inputs.outputs["Alpha"], cutout.inputs[0])
    group.links.new(cutout.outputs[0], mix.inputs["Factor"])


def Rotate(armature, bone_name, rotation, space="character"):
    """
    Rotates a bone about its head, after its current pose.

    `rotation` is a Bedrock-convention [x, y, z] in degrees, read in the character's
    own frame (x pitches, positive y turns towards the character's right, z rolls),
    so that Bedrock animation values carry over.
    """
    pose_bone = armature.pose.bones[bone_name]
    bpy.context.view_layer.update()
    world = bedrock_entity.RotationBedrock(rotation)
    head = pose_bone.head.copy()
    pose_bone.matrix = (Matrix.Translation(head) @ world.to_4x4() @ Matrix.Translation(-head) @ pose_bone.matrix)
    bpy.context.view_layer.update()


def Aim(armature, bone_name, target, yaw_only=False):
    """
    Turns a bone about its head, by the smallest rotation, so that the character's
    forward through it points at a world-space target (a camera, say). Children follow:
    aiming the Torso carries the head and arms with it and leaves the legs. With
    `yaw_only` the turn is about the vertical alone.
    """
    bpy.context.view_layer.update()
    pose_bone = armature.pose.bones[bone_name]
    orientation = armature.matrix_world.to_3x3().normalized()
    posed = pose_bone.matrix.to_3x3() @ pose_bone.bone.matrix_local.to_3x3().inverted()
    forward = orientation @ (posed @ Vector((0.0, -1.0, 0.0)))
    wanted = Vector(target) - armature.matrix_world @ pose_bone.head
    if yaw_only:
        forward.z = 0.0
        wanted.z = 0.0
    turn = forward.normalized().rotation_difference(wanted.normalized()).to_matrix()
    local = orientation.inverted() @ turn @ orientation
    head = pose_bone.head.copy()
    pose_bone.matrix = Matrix.Translation(head) @ local.to_4x4() @ Matrix.Translation(-head) @ pose_bone.matrix
    bpy.context.view_layer.update()


def LowestPoint(armature, inside):
    """
    The lowest world-space height of the character's rendered meshes (skin, gear) among
    the points for which `inside(point)` is true, or None if there are none.
    """
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    lowest = None
    for obj in armature.children_recursive:
        if obj.type != "MESH" or obj.hide_render:
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        for vertex in mesh.vertices:
            point = evaluated.matrix_world @ vertex.co
            if inside(point) and (lowest is None or point.z < lowest):
                lowest = point.z
        evaluated.to_mesh_clear()
    return lowest


def Turn(armature, bone_name, rotation):
    """
    Rotates a bone about its head in its own posed frame, after its current pose.

    `rotation` is a Bedrock-convention [x, y, z] in degrees as the bone itself sees it:
    for a head, x nods it down, positive y turns it to its own right and z rolls it.
    """
    pose_bone = armature.pose.bones[bone_name]
    bpy.context.view_layer.update()
    frame = pose_bone.matrix.to_3x3() @ pose_bone.bone.matrix_local.to_3x3().inverted()
    local = frame @ bedrock_entity.RotationBedrock(rotation) @ frame.inverted()
    head = pose_bone.head.copy()
    pose_bone.matrix = Matrix.Translation(head) @ local.to_4x4() @ Matrix.Translation(-head) @ pose_bone.matrix
    bpy.context.view_layer.update()


def Bend(armature, bone_name, degrees):
    """Bends an elbow or knee about its hinge (the bone's local X); negative bends forward."""
    pose_bone = armature.pose.bones[bone_name]
    pose_bone.rotation_mode = "QUATERNION"
    pose_bone.rotation_quaternion = Quaternion((1.0, 0.0, 0.0), math.radians(degrees))
    bpy.context.view_layer.update()


def SetFace(armature, pupil_offset=(0.0, 0.0)):
    """Moves both pupils together by a pixel offset (x right of the character, y up)."""
    for side in ("Pupil.L", "Pupil.R"):
        pose_bone = armature.pose.bones[side]
        pose_bone.location = (0.0, 0.0, 0.0)
    eyes = armature.pose.bones["Eyes"]
    eyes.location = (pupil_offset[0] / 16.0, 0.0, pupil_offset[1] / 16.0)
