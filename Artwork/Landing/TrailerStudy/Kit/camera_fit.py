"""
Fits a camera (height, pitch, yaw, focal length) and subject ground positions so that
subjects' projected bounds match target bounds measured on a reference still.
"""

import math
import random

import bpy
from mathutils import Euler, Matrix, Vector


def Points(root):
    """World-space vertices of a subject relative to its root's location."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    origin = root.matrix_world.translation.copy()
    points = []
    for obj in root.children_recursive:
        if obj.type != "MESH" or obj.hide_render:
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        matrix = evaluated.matrix_world
        for vertex in mesh.vertices:
            points.append(matrix @ vertex.co - origin)
        evaluated.to_mesh_clear()
    # Thin the cloud: extremes are what matter.
    return points[::2] if len(points) > 1200 else points


def Project(points, offset, camera, sensor, aspect):
    height, pitch, yaw, focal, cx, cy = camera
    rotation = (Euler((math.radians(pitch), 0.0, math.radians(yaw)), "XYZ").to_matrix()).transposed()
    eye = Vector((cx, cy, height))
    xs = []
    ys = []
    for point in points:
        local = rotation @ (point + offset - eye)
        if local.z >= -0.05:
            continue
        x = focal * local.x / -local.z / sensor + 0.5
        y = 0.5 - focal * local.y / -local.z / (sensor / aspect)
        xs.append(x)
        ys.append(y)
    if not xs:
        return None
    return (min(xs), min(ys), max(xs), max(ys))


def Fit(subjects, camera, sensor=36.0, aspect=16.0 / 9.0, iterations=4000, seed=7):
    """
    subjects: {name: (root object, target (x0, y0, x1, y1) with None for unknown edges)}.
    camera: initial (height, pitch, yaw, focal, cx, cy); cx and cy stay fixed.
    Returns the fitted camera and subject locations.
    """
    clouds = {name: Points(root) for name, (root, _) in subjects.items()}
    names = list(subjects)
    state = [camera[0], camera[1], camera[2], camera[3]]
    for name in names:
        root = subjects[name][0]
        state += [root.location.x, root.location.y]
    scales = [0.05, 0.3, 0.3, 1.0] + [0.15, 0.3] * len(names)

    def Error(values):
        cam = (values[0], values[1], values[2], values[3], camera[4], camera[5])
        total = 0.0
        for index, name in enumerate(names):
            offset = Vector((values[4 + 2 * index], values[5 + 2 * index], 0.0))
            bounds = Project(clouds[name], offset, cam, sensor, aspect)
            target = subjects[name][1]
            if bounds is None:
                total += 10.0
                continue
            for got, want in zip(bounds, target):
                if want is not None:
                    total += (got - want) ** 2
        return total

    rng = random.Random(seed)
    best = list(state)
    best_error = Error(best)
    step = 1.0
    for iteration in range(iterations):
        candidate = [value + rng.gauss(0.0, scale * step) for value, scale in zip(best, scales)]
        candidate[3] = max(14.0, min(120.0, candidate[3]))
        candidate[0] = max(0.3, candidate[0])
        error = Error(candidate)
        if error < best_error:
            best, best_error = candidate, error
        if iteration % 400 == 399:
            step *= 0.6
    result = {
        "camera": [round(value, 3) for value in best[:4]],
        "error": best_error,
        "subjects": {}
    }
    for index, name in enumerate(names):
        x, y = best[4 + 2 * index], best[5 + 2 * index]
        result["subjects"][name] = (round(x, 3), round(y, 3))
        offset = Vector((x, y, 0.0))
        cam = (best[0], best[1], best[2], best[3], camera[4], camera[5])
        result.setdefault("bounds", {})[name] = [round(v, 3) for v in Project(clouds[name], offset, cam, sensor, aspect)]
    return result
