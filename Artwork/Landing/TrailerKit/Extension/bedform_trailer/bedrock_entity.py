"""
Builds rigged Blender models of Bedrock entities from the vanilla client's geometry.

Geometry, client entity, animation and render controller definitions are read
straight from the installed client's .brarchive files, layered in base-game-version
order so that a definition can be taken as of any version. Textures come from
resource packs on disk (Trailers Vision: Rewired by default), falling back to the
client's own, which are extracted from its archives into a cache folder.

Coordinates: one Bedrock unit is one sixteenth of a metre. A Bedrock point
(x, y, z) becomes Blender (x, z, y), so entities face -Y and their left side is +X.
"""

import fnmatch
import json
import math
import os
import re
import struct
import tempfile

import bpy
from mathutils import Matrix, Vector

from . import molang

Pixel = 1.0 / 16.0

# Blockbench space (x negated from Bedrock) to Blender, a proper rotation.
BlockbenchToBlender = Matrix(((-1.0, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 1.0, 0.0)))


def ReadArchive(path):
    """Returns {name: bytes} for every file in a Bedrock .brarchive."""
    data = open(path, "rb").read()
    count = struct.unpack_from("<I", data, 8)[0]
    start = 16 + count * 256
    files = {}
    for index in range(count):
        entry = 16 + index * 256
        length = data[entry]
        name = data[entry + 1:entry + 1 + length].decode("utf8")
        offset, size = struct.unpack_from("<II", data, entry + 248)
        files[name] = data[start + offset:start + offset + size]
    return files


def ParseJson(raw):
    """Parses Bedrock JSON, which may carry // comments."""
    text = raw.decode("utf8") if isinstance(raw, bytes) else raw
    text = text.lstrip("\ufeff")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return json.loads(re.sub(r"(?m)^\s*//.*$|(?<=[,{\[\s])//[^\n\"]*$", "", text))


def VersionKey(name):
    if name == "vanilla":
        return (0,)
    match = re.match(r"vanilla_(\d+(?:\.\d+)*)$", name)
    if not match:
        return None
    return (1,) + tuple(int(part) for part in match.group(1).split("."))


def ParseVersion(text):
    return (1,) + tuple(int(part) for part in text.split("."))


def DefaultClient():
    for root in (r"C:\XboxGames\Minecraft for Windows\Content",
                 r"C:\XboxGames\Minecraft Preview for Windows\Content"):
        if os.path.isdir(os.path.join(root, "data", "resource_packs", "vanilla")):
            return root
    raise FileNotFoundError("No Minecraft Bedrock client found under C:\\XboxGames.")


def SafeJson(raw):
    try:
        return ParseJson(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}


class Library:
    """
    Geometry, client entity, animation and render controller definitions of an
    installed client. Reading them takes a few seconds: use Cached().
    """

    def __init__(self, client=None, as_of=None):
        self.Client = client or DefaultClient()
        packs_root = os.path.join(self.Client, "data", "resource_packs")
        limit = ParseVersion(as_of) if as_of else None
        packs = sorted((name for name in os.listdir(packs_root) if VersionKey(name)), key=VersionKey)
        if limit:
            packs = [name for name in packs if VersionKey(name) <= limit]
        self.Packs = [os.path.join(packs_root, name) for name in packs]
        self.Geometry = {}
        self.Entities = {}
        self.Animations = {}
        self.RenderControllers = {}
        for pack in self.Packs:
            archive = os.path.join(pack, "__brarchive")
            for relative in ("models.brarchive", os.path.join("models", "entity.brarchive")):
                path = os.path.join(archive, relative)
                if os.path.exists(path):
                    for raw in ReadArchive(path).values():
                        self._AddGeometry(SafeJson(raw))
            path = os.path.join(archive, "entity.brarchive")
            if os.path.exists(path):
                for raw in ReadArchive(path).values():
                    entity = SafeJson(raw).get("minecraft:client_entity", {})
                    identifier = entity.get("description", {}).get("identifier")
                    if identifier:
                        self.Entities[identifier] = entity["description"]
            path = os.path.join(archive, "animations.brarchive")
            if os.path.exists(path):
                for raw in ReadArchive(path).values():
                    self.Animations.update(SafeJson(raw).get("animations", {}))
            path = os.path.join(archive, "render_controllers.brarchive")
            if os.path.exists(path):
                for raw in ReadArchive(path).values():
                    self.RenderControllers.update(SafeJson(raw).get("render_controllers", {}))

    def Buildable(self):
        """Client entities with a geometry this library holds, sorted by identifier."""
        found = []
        for identifier, entity in self.Entities.items():
            geometry = entity.get("geometry") or {}
            if any(value in self.Geometry for value in geometry.values()):
                found.append(identifier)
        return sorted(found)

    def OptionalParts(self, identifier):
        """
        [(bone pattern, Molang condition)] from the entity's render controllers'
        part_visibility, for parts such as saddles that show only sometimes.
        """
        parts = []
        for controller in (self.Entities.get(identifier, {}).get("render_controllers") or []):
            name = controller if isinstance(controller, str) else next(iter(controller), None)
            for entry in (self.RenderControllers.get(name, {}).get("part_visibility") or []):
                for pattern, condition in entry.items():
                    if pattern != "*" and not (isinstance(condition, bool) and condition):
                        parts.append((pattern, condition))
        return parts

    def _AddGeometry(self, document):
        for geometry in document.get("minecraft:geometry", []):
            description = geometry.get("description", {})
            self.Geometry[description["identifier"]] = {
                "bones": geometry.get("bones", []),
                "height": description.get("texture_height", 64),
                "width": description.get("texture_width", 64)
            }
        for key, value in document.items():
            if not key.startswith("geometry."):
                continue
            name, _, parent = key.partition(":")
            self.Geometry[name] = {
                "bones": value.get("bones", []),
                "height": value.get("textureheight", value.get("texture_height", 64)),
                "parent": parent or None,
                "width": value.get("texturewidth", value.get("texture_width", 64))
            }

    def ResolveGeometry(self, identifier):
        """Returns a geometry with legacy inheritance applied."""
        geometry = self.Geometry[identifier]
        if not geometry.get("parent"):
            return geometry
        base = self.ResolveGeometry(geometry["parent"])
        bones = {bone["name"]: bone for bone in base["bones"]}
        order = [bone["name"] for bone in base["bones"]]
        for bone in geometry["bones"]:
            if bone["name"] not in bones:
                order.append(bone["name"])
            bones[bone["name"]] = bone
        return {
            "bones": [bones[name] for name in order],
            "height": geometry.get("height") or base["height"],
            "width": geometry.get("width") or base["width"]
        }


Libraries = {}


def Cached(client=None, as_of=None):
    """A Library per client and version, read once per session."""
    key = (client or DefaultClient(), as_of)
    if key not in Libraries:
        Libraries[key] = Library(key[0], as_of)
    return Libraries[key]


class TexturePacks:
    """
    Resolves pack-relative texture paths across resource packs, first match wins, then
    the client's own textures (newest version first), extracted from its archives
    into `cache`.
    """

    def __init__(self, roots, client=None, cache=None):
        self.Roots = [root for root in roots if root and os.path.isdir(root)]
        self.Client = client
        self.Cache = cache or os.path.join(tempfile.gettempdir(), "bedform_trailer_textures")

    def Find(self, relative):
        for root in self.Roots:
            for extension in (".png", ".tga", ""):
                path = os.path.join(root, relative + extension)
                if os.path.isfile(path):
                    return path
        found = self.FromClient(relative)
        if found:
            return found
        raise FileNotFoundError(relative)

    def FromClient(self, relative):
        """Extracts a texture from the client's archives, where `textures/a/b/c` lives in `textures/a/b.brarchive`."""
        if not self.Client:
            try:
                self.Client = DefaultClient()
            except FileNotFoundError:
                return None
        folder, name = os.path.split(relative.replace("\\", "/"))
        packs_root = os.path.join(self.Client, "data", "resource_packs")
        packs = sorted((pack for pack in os.listdir(packs_root) if VersionKey(pack)), key=VersionKey, reverse=True)
        for pack in packs:
            archive = os.path.join(packs_root, pack, "__brarchive", *folder.split("/")) + ".brarchive"
            if not os.path.isfile(archive):
                continue
            files = ReadArchive(archive)
            for extension in (".png", ".tga"):
                if name + extension in files:
                    target = os.path.join(self.Cache, pack, *folder.split("/"), name + extension)
                    if not os.path.isfile(target):
                        os.makedirs(os.path.dirname(target), exist_ok=True)
                        with open(target, "wb") as handle:
                            handle.write(files[name + extension])
                    return target
        return None


def RotationBedrock(rotation):
    """Blender rotation matrix for a Bedrock [x, y, z] rotation in degrees."""
    x, y, z = (math.radians(value) for value in rotation)
    blockbench = (Matrix.Rotation(z, 3, "Z") @ Matrix.Rotation(-y, 3, "Y") @ Matrix.Rotation(-x, 3, "X"))
    return BlockbenchToBlender @ blockbench @ BlockbenchToBlender.transposed()


def PointBedrock(point):
    return Vector((point[0] * Pixel, point[2] * Pixel, point[1] * Pixel))


def AboutPivot(rotation, pivot):
    """4x4 rotation of Blender space about a Bedrock pivot."""
    centre = PointBedrock(pivot)
    return Matrix.Translation(centre) @ rotation.to_4x4() @ Matrix.Translation(-centre)


def LoadImage(path):
    name = os.path.basename(os.path.dirname(path)) + "/" + os.path.basename(path)
    for image in bpy.data.images:
        if image.filepath and os.path.normcase(bpy.path.abspath(image.filepath)) == os.path.normcase(path):
            return image
    image = bpy.data.images.load(path, check_existing=True)
    image.name = name
    return image


class AlphaMask:
    """Answers whether a texture region holds any visible pixel."""

    def __init__(self, image):
        self.Width, self.Height = image.size
        pixels = list(image.pixels)
        self.Alpha = pixels[3::4]

    def Visible(self, u0, v0, u1, v1, scale_u, scale_v):
        if u0 > u1:
            u0, u1 = u1, u0
        if v0 > v1:
            v0, v1 = v1, v0
        x0 = max(0, int(math.floor(u0 * scale_u + 1e-4)))
        x1 = min(self.Width, int(math.ceil(u1 * scale_u - 1e-4)))
        y0 = max(0, int(math.floor(v0 * scale_v + 1e-4)))
        y1 = min(self.Height, int(math.ceil(v1 * scale_v - 1e-4)))
        if x1 <= x0 or y1 <= y0:
            return True
        for y in range(y0, y1):
            row = (self.Height - 1 - y) * self.Width
            for x in range(x0, x1):
                if self.Alpha[row + x] > 0.01:
                    return True
        return False


# For each face: the corner flags (ix, iy, iz) in counter-clockwise order seen from
# outside in Bedrock space (before the mirroring axis swap), and its outward normal.
Faces = {
    "down": ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)),
    "east": ((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)),
    "north": ((0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)),
    "south": ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)),
    "up": ((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)),
    "west": ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1))
}

Normals = {
    "down": (0, -1, 0),
    "east": (-1, 0, 0),
    "north": (0, 0, -1),
    "south": (0, 0, 1),
    "up": (0, 1, 0),
    "west": (1, 0, 0)
}


def BoxUv(face, corner, uv, size):
    """Texture pixel of a box-UV corner. "east" is the -x face (the entity's right)."""
    u, v = uv
    w, h, d = size
    ix, iy, iz = corner
    if face == "up":
        return (u + d + w * ix, v + d * (1 - iz))
    if face == "down":
        return (u + d + w + w * ix, v + d * iz)
    if face == "north":
        return (u + d + w * ix, v + d + h * (1 - iy))
    if face == "south":
        return (u + 2 * d + w + w * (1 - ix), v + d + h * (1 - iy))
    if face == "east":
        return (u + d * (1 - iz), v + d + h * (1 - iy))
    return (u + d + w + d * iz, v + d + h * (1 - iy))


def BoxRegion(face, uv, size):
    u, v = uv
    w, h, d = size
    return {
        "down": (u + d + w, v, u + d + 2 * w, v + d),
        "east": (u, v + d, u + d, v + d + h),
        "north": (u + d, v + d, u + d + w, v + d + h),
        "south": (u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h),
        "up": (u + d, v, u + d + w, v + d),
        "west": (u + d + w, v + d, u + 2 * d + w, v + d + h)
    }[face]


# Bedrock's per-face keys use the same names as the box layout: "east" is the -x face.
PerFaceKey = {
    "down": "down",
    "east": "east",
    "north": "north",
    "south": "south",
    "up": "up",
    "west": "west"
}


def PerFaceUv(face, corner, entry):
    u, v = entry["uv"]
    uw, uh = entry.get("uv_size", (0, 0))
    ix, iy, iz = corner
    if face == "up":
        return (u + uw * ix, v + uh * (1 - iz))
    if face == "down":
        return (u + uw * (1 - ix), v + uh * iz)
    if face == "north":
        return (u + uw * ix, v + uh * (1 - iy))
    if face == "south":
        return (u + uw * (1 - ix), v + uh * (1 - iy))
    if face == "east":
        return (u + uw * (1 - iz), v + uh * (1 - iy))
    return (u + uw * iz, v + uh * (1 - iy))


def ResolveBones(geometry):
    """Bone world bind matrices (Blender space), keyed by name, parents first."""
    bones = {bone["name"]: bone for bone in geometry["bones"]}
    world = {}

    def Visit(name):
        if name in world:
            return world[name]
        bone = bones[name]
        parent = bone.get("parent")
        base = Visit(parent) if parent in bones else Matrix.Identity(4)
        rotation = bone.get("rotation") or bone.get("bind_pose_rotation")
        local = AboutPivot(RotationBedrock(rotation), bone.get("pivot", (0, 0, 0))) if rotation else Matrix.Identity(4)
        world[name] = base @ local
        return world[name]

    for name in bones:
        Visit(name)
    return bones, world


def BuildMesh(name, cubes, texture_size, mask, epsilon=0.0004):
    """Builds a mesh from [(cube, bone name, world matrix, mirror)]. Returns (mesh, groups)."""
    verts = []
    faces = []
    uvs = []
    face_bones = []
    tw, th = texture_size
    for cube, bone_name, matrix, mirror in cubes:
        origin = cube.get("origin", (0, 0, 0))
        size = cube.get("size", (0, 0, 0))
        inflate = cube.get("inflate", 0.0)
        cube_mirror = cube.get("mirror", mirror)
        rotation = cube.get("rotation")
        cube_matrix = matrix
        if rotation:
            cube_matrix = matrix @ AboutPivot(RotationBedrock(rotation), cube.get("pivot", (0, 0, 0)))
        per_face = isinstance(cube.get("uv"), dict)
        for face, corners in Faces.items():
            normal = Normals[face]
            axis = [index for index in range(3) if normal[index] != 0][0]
            spans = [size[index] for index in range(3) if index != axis]
            if min(abs(span) for span in spans) < 1e-6:
                continue
            if per_face:
                entry = cube["uv"].get(PerFaceKey[face])
                if not entry:
                    continue
                region = (entry["uv"][0], entry["uv"][1],
                          entry["uv"][0] + entry.get("uv_size", (0, 0))[0],
                          entry["uv"][1] + entry.get("uv_size", (0, 0))[1])
            else:
                uv_face = face
                if cube_mirror and face in ("east", "west"):
                    uv_face = "west" if face == "east" else "east"
                region = BoxRegion(uv_face, cube.get("uv", (0, 0)), size)
            if mask and not mask.Visible(region[0], region[1], region[2], region[3], mask.Width / tw, mask.Height / th):
                continue
            flat = abs(size[axis]) < 1e-6
            base = len(verts)
            loop_uvs = []
            for corner in corners:
                position = []
                for index in range(3):
                    low = origin[index] - inflate
                    high = origin[index] + size[index] + inflate
                    position.append(high if corner[index] else low)
                if flat:
                    position[axis] += epsilon * 16.0 * normal[axis]
                verts.append(cube_matrix @ PointBedrock(position))
                if per_face:
                    pixel = PerFaceUv(face, corner, entry)
                else:
                    uv_corner = corner
                    uv_face = face
                    if cube_mirror:
                        uv_corner = (1 - corner[0], corner[1], corner[2])
                        if face in ("east", "west"):
                            uv_face = "west" if face == "east" else "east"
                    pixel = BoxUv(uv_face, uv_corner, cube.get("uv", (0, 0)), size)
                loop_uvs.append((pixel[0] / tw, 1.0 - pixel[1] / th))
            # The Bedrock-to-Blender mapping is a reflection, so reverse the winding.
            faces.append((base + 3, base + 2, base + 1, base))
            uvs.extend(reversed(loop_uvs))
            face_bones.append(bone_name)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(vert) for vert in verts], [], faces)
    layer = mesh.uv_layers.new(name="UVMap")
    for index, value in enumerate(uvs):
        layer.data[index].uv = value
    mesh.validate(clean_customdata=False)
    return mesh, face_bones, faces


def EnsureCollection(name, parent=None):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(collection)
    return collection


def BuildEntity(library, packs, geometry_id, texture, name, collection, material_factory,
                parts=None, hidden_bones=(), hidden_cubes=None, scale=1.0, bone_display=0.06):
    """
    Builds an armature named `name` with one skinned mesh per part.

    `parts` maps a part name to the bones (and their descendants) whose cubes it
    holds; bones not claimed by a part go to the "body" part. `texture` is a
    pack-relative path such as "textures/entity/camel/camel". `hidden_cubes` maps a
    bone to the indices of its cubes to leave out, such as a saddle's seat.
    """
    geometry = library.ResolveGeometry(geometry_id)
    bones, world = ResolveBones(geometry)
    image = LoadImage(packs.Find(texture))
    mask = AlphaMask(image)
    material = material_factory(image)

    armature_data = bpy.data.armatures.new(name + " · rig")
    armature_data.display_type = "OCTAHEDRAL"
    armature = bpy.data.objects.new(name, armature_data)
    collection.objects.link(armature)
    armature.show_in_front = True

    view_layer = bpy.context.view_layer
    for selected in list(bpy.context.selected_objects):
        selected.select_set(False)
    view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit_bones = {}
    for bone_name, bone in bones.items():
        edit = armature_data.edit_bones.new(bone_name)
        parent = bone.get("parent")
        base = world[parent] if parent in bones else Matrix.Identity(4)
        head = base @ PointBedrock(bone.get("pivot", (0, 0, 0)))
        rotation = world[bone_name].to_3x3()
        edit.matrix = Matrix.Translation(head) @ rotation.to_4x4()
        edit.length = bone_display
        edit_bones[bone_name] = edit
    for bone_name, bone in bones.items():
        parent = bone.get("parent")
        if parent in edit_bones:
            edit_bones[bone_name].parent = edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for pose_bone in armature.pose.bones:
        pose_bone.rotation_mode = "XYZ"

    owner = {}
    parts = parts or {}

    def Claim(bone_name, part):
        owner[bone_name] = part
        for child_name, child in bones.items():
            if child.get("parent") == bone_name:
                Claim(child_name, part)

    for part, roots in parts.items():
        for root in roots:
            if root in bones:
                Claim(root, part)

    grouped = {}
    for bone_name, bone in bones.items():
        if bone.get("neverRender") or bone_name in hidden_bones:
            continue
        part = owner.get(bone_name, "body")
        skipped = (hidden_cubes or {}).get(bone_name, ())
        for index, cube in enumerate(bone.get("cubes", [])):
            if index in skipped:
                continue
            grouped.setdefault(part, []).append((cube, bone_name, world[bone_name], bone.get("mirror", False)))

    objects = {}
    for part, cubes in grouped.items():
        label = name if part == "body" else name + " · " + part
        mesh, face_bones, faces = BuildMesh(label, cubes, (geometry["width"], geometry["height"]), mask)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(label, mesh)
        collection.objects.link(obj)
        obj.parent = armature
        for bone_name in set(face_bones):
            obj.vertex_groups.new(name=bone_name)
        for face_index, bone_name in enumerate(face_bones):
            obj.vertex_groups[bone_name].add(list(faces[face_index]), 1.0, "REPLACE")
        modifier = obj.modifiers.new("Rig", "ARMATURE")
        modifier.object = armature
        for polygon in mesh.polygons:
            polygon.use_smooth = False
        objects[part] = obj

    armature.scale = (scale, scale, scale)
    armature["bedrock_geometry"] = geometry_id
    armature["bedrock_texture"] = texture
    return armature, objects


def OptionalPartBones(library, identifier, geometry_id):
    """
    {part name: ([bone names], condition)} for the entity's optional parts, matching
    render controller patterns ("reins*") against the geometry's bones, ignoring case.
    """
    names = [bone["name"] for bone in library.ResolveGeometry(geometry_id)["bones"]]
    parts = {}
    for pattern, condition in library.OptionalParts(identifier):
        matched = [name for name in names if fnmatch.fnmatch(name.lower(), pattern.lower())]
        if matched:
            label = pattern.replace("*", "").strip("_") or pattern
            bones, _ = parts.get(label, ([], condition))
            parts[label] = (bones + [name for name in matched if name not in bones], condition)
    return parts


def AddMob(library, packs, identifier, collection, material_factory, variant="default", texture=None,
           name=None, scale=1.0, query=None, hidden_cubes=None):
    """
    Builds a client entity. `variant` picks the geometry key ("default", "baby"...)
    and `texture` the texture key (the variant's, else "default"). Optional parts
    (saddles, chests) become their own objects, shown when their render-controller
    condition holds for `query`, a dict of query values such as {"is_saddled": 1}.
    Returns (armature, {part: object}).
    """
    entity = library.Entities[identifier]
    geometries = entity.get("geometry") or {}
    textures = entity.get("textures") or {}
    geometry_id = geometries.get(variant) or geometries.get("default") or next(iter(geometries.values()))
    texture_key = texture or (variant if variant in textures else "default")
    texture_path = textures.get(texture_key) or next(iter(textures.values()))
    optional = OptionalPartBones(library, identifier, geometry_id)
    label = name or identifier.split(":")[-1].replace("_", " ").capitalize()
    armature, objects = BuildEntity(library, packs, geometry_id, texture_path, label, collection, material_factory,
                                    parts={part: bones for part, (bones, _) in optional.items()},
                                    hidden_cubes=hidden_cubes, scale=scale)
    context = molang.Context(query)
    for part, (_, condition) in optional.items():
        obj = objects.get(part)
        if obj is None:
            continue
        shown = bool(molang.Value(condition, context))
        obj.hide_render = not shown
        obj.hide_viewport = not shown
        obj["bedrock_condition"] = str(condition)
    armature["bedrock_entity"] = identifier
    armature["bedrock_variant"] = variant
    return armature, objects


def PoseBedrock(armature, bone_name, rotation=None, position=None, scale=None):
    """Poses a bone with a Bedrock-convention animation rotation, position and scale."""
    pose_bone = armature.pose.bones[bone_name]
    rest = pose_bone.bone.matrix_local.to_3x3()
    if rotation is not None:
        world = RotationBedrock(rotation)
        local = rest.transposed() @ world @ rest
        pose_bone.rotation_mode = "XYZ"
        pose_bone.rotation_euler = local.to_euler("XYZ")
    if position is not None:
        offset = Vector((-position[0] * Pixel, position[2] * Pixel, position[1] * Pixel))
        pose_bone.location = rest.transposed() @ offset
    if scale is not None:
        values = (scale, scale, scale) if isinstance(scale, (int, float)) else (scale[0], scale[2], scale[1])
        pose_bone.scale = values
