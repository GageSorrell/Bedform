"""
Samples Bedrock animations (vanilla `animation.*` definitions) and poses or keys the
rigs that bedrock_entity builds with them.

A channel is a vector of numbers or Molang strings, one number or string for all three
axes, or keyframes: {"time": vector | {"pre": vector, "post": vector, "lerp_mode":
"linear" | "catmullrom" | "step"}}. Rotations are degrees, positions pixels and scales
factors, as in the game; several animations add their rotations and positions and
multiply their scales, as the game blends them at full weight. Bone names match
without regard to case, as in the game.
"""

import math

import bpy

from . import bedrock_entity
from . import molang

Channels = ("rotation", "position", "scale")


def Time(animation, time):
    """The animation's own time for `time` seconds in, looped or held at its end."""
    length = float(animation.get("animation_length") or Length(animation))
    loop = animation.get("loop", False)
    if length <= 0.0:
        return time
    if loop is True or loop == "true":
        return math.fmod(time, length) if time >= 0.0 else length + math.fmod(time, length)
    return min(max(time, 0.0), length)


def Length(animation):
    """The time of the last keyframe in any channel."""
    last = 0.0
    for bone in (animation.get("bones") or {}).values():
        for channel in Channels:
            value = bone.get(channel)
            if isinstance(value, dict):
                for key in value:
                    try:
                        last = max(last, float(key))
                    except ValueError:
                        pass
    return last


def Vector3(value, context):
    if isinstance(value, (list, tuple)):
        values = [molang.Value(item, context) for item in value]
        while len(values) < 3:
            values.append(values[-1] if values else 0.0)
        return values[:3]
    number = molang.Value(value, context)
    return [number, number, number]


def CatmullRom(p0, p1, p2, p3, share):
    s2 = share * share
    s3 = s2 * share
    return [0.5 * (2.0 * b + (c - a) * share + (2.0 * a - 5.0 * b + 4.0 * c - d) * s2
                   + (3.0 * b - a - 3.0 * c + d) * s3) for a, b, c, d in zip(p0, p1, p2, p3)]


def Keyframes(channel, time, context):
    frames = []
    for key, value in channel.items():
        try:
            moment = float(key)
        except ValueError:
            continue
        if isinstance(value, dict):
            post = value.get("post", value.get("pre"))
            pre = value.get("pre", post)
            mode = value.get("lerp_mode", "linear")
        else:
            pre = post = value
            mode = "linear"
        frames.append((moment, pre, post, mode))
    if not frames:
        return [0.0, 0.0, 0.0]
    frames.sort(key=lambda frame: frame[0])
    if time <= frames[0][0]:
        return Vector3(frames[0][1], context)
    if time >= frames[-1][0]:
        return Vector3(frames[-1][2], context)
    for index in range(len(frames) - 1):
        start, end = frames[index], frames[index + 1]
        if start[0] <= time < end[0]:
            break
    share = (time - start[0]) / (end[0] - start[0]) if end[0] > start[0] else 0.0
    a = Vector3(start[2], context)
    b = Vector3(end[1], context)
    if start[3] == "step":
        return a
    if start[3] == "catmullrom" or end[3] == "catmullrom":
        before = Vector3(frames[index - 1][2], context) if index > 0 else a
        after = Vector3(frames[index + 2][1], context) if index + 2 < len(frames) else b
        return CatmullRom(before, a, b, after, share)
    return [x + (y - x) * share for x, y in zip(a, b)]


def Sample(animation, time, context=None):
    """
    {bone name (lower case): {channel: [x, y, z]}} for an animation `time` seconds in.
    `context` is a molang.Context; its query.anim_time is set from `time`.
    """
    context = context or molang.Context()
    local = Time(animation, time)
    context.Query["anim_time"] = local
    context.Query.setdefault("life_time", time)
    pose = {}
    for bone_name, bone in (animation.get("bones") or {}).items():
        channels = {}
        for channel in Channels:
            value = bone.get(channel)
            if value is None:
                continue
            channels[channel] = Keyframes(value, local, context) if isinstance(value, dict) else Vector3(value, context)
        if channels:
            pose[bone_name.lower()] = channels
    return pose


def Combine(samples):
    """Adds rotations and positions and multiplies scales of several samples."""
    total = {}
    for sample in samples:
        for bone, channels in sample.items():
            into = total.setdefault(bone, {})
            for channel, values in channels.items():
                if channel not in into:
                    into[channel] = list(values)
                elif channel == "scale":
                    into[channel] = [a * b for a, b in zip(into[channel], values)]
                else:
                    into[channel] = [a + b for a, b in zip(into[channel], values)]
    return total


def ResetBones(armature):
    for pose_bone in armature.pose.bones:
        pose_bone.location = (0.0, 0.0, 0.0)
        pose_bone.rotation_euler = (0.0, 0.0, 0.0)
        pose_bone.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pose_bone.scale = (1.0, 1.0, 1.0)


def Apply(armature, pose, reset=True):
    """Poses an entity rig with a sample; returns the names of the bones it moved."""
    bones = {bone.name.lower(): bone.name for bone in armature.pose.bones}
    if reset:
        ResetBones(armature)
    moved = []
    for bone, channels in pose.items():
        name = bones.get(bone)
        if name is None:
            continue
        bedrock_entity.PoseBedrock(armature, name, rotation=channels.get("rotation"),
                                   position=channels.get("position"), scale=channels.get("scale"))
        moved.append(name)
    return moved


def Bake(armature, animations, frame_start, frame_end, speed=1.0, offset=0.0, query=None, variable=None):
    """
    Keys an entity rig at every frame from frame_start to frame_end, playing
    `animations` together. `speed` scales animation time (a walk's pace), `offset`
    starts it that many seconds in. Returns the action.
    """
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    bones = {bone.name.lower(): bone.name for bone in armature.pose.bones}
    touched = set()
    for animation in animations:
        for bone_name in (animation.get("bones") or {}):
            if bone_name.lower() in bones:
                touched.add(bones[bone_name.lower()])
    context = molang.Context(query, variable)
    for frame in range(int(frame_start), int(frame_end) + 1):
        time = offset + (frame - frame_start) / fps * speed
        context.Query["delta_time"] = speed / fps
        samples = [Sample(animation, time, context) for animation in animations]
        Apply(armature, Combine(samples))
        for name in touched:
            pose_bone = armature.pose.bones[name]
            pose_bone.rotation_mode = "XYZ"
            for path in ("rotation_euler", "location", "scale"):
                pose_bone.keyframe_insert(path, frame=frame, group=name)
    return armature.animation_data.action if armature.animation_data else None


def EntityAnimations(library, armature):
    """
    The animations an entity rig can play, as [(short name, animation identifier)],
    from its client entity definition, then every animation whose bones it has.
    """
    identifier = armature.get("bedrock_entity")
    found = []
    seen = set()
    entity = library.Entities.get(identifier, {}) if identifier else {}
    for short, animation_id in (entity.get("animations") or {}).items():
        if animation_id in library.Animations and animation_id not in seen:
            found.append((short, animation_id))
            seen.add(animation_id)
    bones = {bone.name.lower() for bone in armature.pose.bones}
    family = (identifier or "").split(":")[-1]
    for animation_id, animation in library.Animations.items():
        if animation_id in seen or not family or family not in animation_id:
            continue
        names = {name.lower() for name in (animation.get("bones") or {})}
        if names and names <= bones:
            found.append((animation_id.split(".")[-1], animation_id))
            seen.add(animation_id)
    return found
