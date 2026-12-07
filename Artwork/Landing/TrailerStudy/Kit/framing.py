"""Projects subjects into the camera frame to compare framing against a reference still."""

import bpy
from bpy_extras.object_utils import world_to_camera_view


def Bounds(objects, scene=None, camera=None):
    """Normalised image bounds (x0, y0, x1, y1), y measured from the top, of evaluated meshes."""
    scene = scene or bpy.context.scene
    camera = camera or scene.camera
    depsgraph = bpy.context.evaluated_depsgraph_get()
    xs = []
    ys = []
    for obj in objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        matrix = evaluated.matrix_world
        for vertex in mesh.vertices:
            point = world_to_camera_view(scene, camera, matrix @ vertex.co)
            if point.z > 0:
                xs.append(point.x)
                ys.append(1.0 - point.y)
        evaluated.to_mesh_clear()
    if not xs:
        return None
    return tuple(round(value, 3) for value in (min(xs), min(ys), max(xs), max(ys)))


def Subject(root):
    """All mesh objects under a rig or collection."""
    if isinstance(root, bpy.types.Collection):
        return [obj for obj in root.all_objects if obj.type == "MESH"]
    return [obj for obj in root.children_recursive if obj.type == "MESH"]
