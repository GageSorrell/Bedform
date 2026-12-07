"""
Worn pieces bigger than a skin's outer layer, such as pauldrons and chestplates, for
characters on the BPS rig.

Each piece is a box in Bedrock player coordinates (pixels, origin at the feet, +x the
character's left, -z its front), painted on its own small texture in Bedrock's box UV
layout, and parented to a rig bone so that it follows the pose.
"""

import os

import bpy
import numpy as np
from mathutils import Matrix

from . import bedrock_entity as entity

# The BPS rig is modelled at 0.1 units per game pixel; PointBedrock gives 1/16 m.
RigPixel = 1.6


def Colour(hex_colour):
    value = hex_colour.lstrip("#")
    return [int(value[index:index + 2], 16) / 255.0 for index in range(0, 6, 2)] + [1.0]


class Canvas:
    """An RGBA texture painted face by face in box UV layout, top row first."""

    def __init__(self, width, height):
        self.Pixels = np.zeros((height, width, 4), dtype=np.float32)

    def Box(self, uv, size, paint):
        """
        Paints every face of a box-UV cube. `paint(face, x, y, width, height)` returns a
        hex colour; y counts down from the face's top edge (its "up" side for the four
        sides), x runs left to right as the face is seen from outside.
        """
        u, v = uv
        w, h, d = size
        regions = {
            "up": (u + d, v, w, d),
            "down": (u + d + w, v, w, d),
            "east": (u, v + d, d, h),
            "north": (u + d, v + d, w, h),
            "west": (u + d + w, v + d, d, h),
            "south": (u + 2 * d + w, v + d, w, h)
        }
        for face, (x0, y0, width, height) in regions.items():
            for y in range(height):
                for x in range(width):
                    self.Pixels[y0 + y, x0 + x] = Colour(paint(face, x, y, width, height))

    def Image(self, name, path=None):
        height, width = self.Pixels.shape[:2]
        image = bpy.data.images.get(name)
        if image is None or tuple(image.size) != (width, height):
            if image:
                bpy.data.images.remove(image)
            image = bpy.data.images.new(name, width, height, alpha=True)
        image.pixels.foreach_set(np.ascontiguousarray(self.Pixels[::-1]).ravel())
        if path:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            image.filepath_raw = path
            image.file_format = "PNG"
            image.save()
        else:
            image.pack()
        return image


def AddGear(armature, name, pieces, image, material_factory, collection):
    """
    Builds `pieces`, [(bone name, Bedrock cube)], as one object per bone, parented to
    that bone as it lies in the rig's rest pose. Returns the objects.
    """
    scale = Matrix.Scale(RigPixel, 4)
    material = material_factory(image)
    by_bone = {}
    for bone_name, cube in pieces:
        by_bone.setdefault(bone_name, []).append(cube)
    objects = []
    for bone_name, cubes in by_bone.items():
        mesh, _, _ = entity.BuildMesh(name + " · " + bone_name, [(cube, bone_name, scale, False) for cube in cubes],
                                      tuple(image.size), None)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(mesh.name, mesh)
        collection.objects.link(obj)
        bone = armature.data.bones[bone_name]
        obj.parent = armature
        obj.parent_type = "BONE"
        obj.parent_bone = bone_name
        obj.matrix_parent_inverse = (bone.matrix_local @ Matrix.Translation((0.0, bone.length, 0.0))).inverted()
        obj.matrix_basis = Matrix.Identity(4)
        objects.append(obj)
    return objects


# Trails & Tales Alex: plum pauldrons with a red check band and a plum chestplate with a
# red sash, after the trailer.
TrailsPalette = {
    "Cream": "#e3c69e",
    "Dark": "#2a1a26",
    "Mauve": "#8c5c6c",
    "Plum": "#4c3446",
    "PlumLight": "#664656",
    "Red": "#c42a31",
    "RedDark": "#8e1f27"
}

PauldronSize = (6, 6, 6)
# The chestplate stands 1.5 px clear of the 8 x 12 x 4 torso at the sides (wider would
# swallow the arms, which start 0.5 px out), 2 px at the front and back, and a quarter
# pixel above the shoulders, below the pauldrons' tops.
ChestSize = (11, 9, 8)
ChestTop = 24.25


def PaintPauldron(face, x, y, width, height):
    colours = TrailsPalette
    if face == "up":
        return colours["PlumLight"] if (x * 3 + y * 5) % 7 == 0 else colours["Mauve"]
    if face == "down":
        return colours["Dark"]
    if y == 0:
        return colours["Mauve"]
    if y in (1, 2):
        return colours["PlumLight"] if (x + y) % 3 else colours["Plum"]
    if y in (3, 4):
        return colours["Red"] if (x + y) % 2 == 0 else colours["Dark"]
    return colours["Dark"]


def PaintChest(face, x, y, width, height):
    """
    A dark collar round a cream patch under the chin, a red sash across the chest and a
    red strip down the left side (camera right on the front face, which runs from the
    character's right to its left).
    """
    colours = TrailsPalette
    centre = width // 2
    if face == "up":
        edge = x in (0, width - 1) or y in (0, height - 1)
        return colours["Mauve"] if edge else colours["Dark"]
    if face == "down":
        return colours["Dark"]
    if y == 4:
        if face == "north":
            return colours["Red"] if 0 < x < width - 1 else colours["Plum"]
        return colours["RedDark"]
    if face == "north":
        if y < 2 and centre - 2 <= x <= centre + 1:
            return colours["Cream"]
        if y < 3 and x in (centre - 4, centre - 3, centre + 2, centre + 3):
            return colours["Dark"]
        if y > 4 and x in (width - 3, width - 2):
            return colours["Red"]
        if y == height - 1:
            return colours["Dark"]
    return colours["PlumLight"] if (x + 2 * y) % 5 == 0 else colours["Plum"]


def TrailsAndTalesGear(armature, collection, material_factory, texture_path=None, pauldron_offsets=None):
    """
    Pauldrons on both upper arms and a chestplate, sized after the trailer's Alex.

    Each pauldron is centred on its upper arm, half a pixel proud of the shoulder.
    `pauldron_offsets` maps "Top Arm.L" or "Top Arm.R" to an (x, y, z) shift in pixels
    along that arm's own axes as it hangs at rest: x out from the body (the arm's left
    for .L, its right for .R), y up the arm, z to its back.
    """
    canvas = Canvas(64, 32)
    canvas.Box((0, 0), PauldronSize, PaintPauldron)
    canvas.Box((0, 12), ChestSize, PaintChest)
    image = canvas.Image(armature.name + " · gear", texture_path)
    image.colorspace_settings.name = "sRGB"
    w, h, d = PauldronSize
    pieces = []
    # Slim arms are 3 x 12 x 4 and centred 6 px either side of the body.
    for bone_name, side in (("Top Arm.R", -1.0), ("Top Arm.L", 1.0)):
        dx, dy, dz = (pauldron_offsets or {}).get(bone_name, (0.0, 0.0, 0.0))
        pieces.append((bone_name, {
            "origin": (side * (6.0 + dx) - w / 2.0, 24.5 + dy - h, dz - d / 2.0),
            "size": PauldronSize,
            "uv": (0, 0),
            "mirror": side > 0
        }))
    w, h, d = ChestSize
    pieces.append(("Torso", {
        "origin": (-w / 2.0, ChestTop - h, -d / 2.0),
        "size": ChestSize,
        "uv": (0, 12)
    }))
    return AddGear(armature, armature.name + " · gear", pieces, image, material_factory, collection)
