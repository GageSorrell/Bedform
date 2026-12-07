"""
The trailer look: materials, sky, sun, render and colour settings that make Bedrock
models read like Mojang's cinematic trailers.
"""

import math

import bpy
from mathutils import Euler


def Node(tree, kind, location, **settings):
    node = tree.nodes.new(kind)
    node.location = location
    for key, value in settings.items():
        setattr(node, key, value)
    return node


def EntityMaterial(image, roughness=0.85, specular=0.08, bevel=0.0045, name=None):
    """
    A pixel-exact, matte material with a softened edge highlight.

    Specular stays low: the trailers' top faces show no sky sheen at grazing angles.

    Point sampling keeps texels crisp; the alpha is hardened to a cutout as Bedrock's
    alpha-test materials do; a small render-time bevel catches the light on cube
    edges the way the trailers' slightly rounded geometry does.
    """
    name = name or "Trailer · " + image.name
    material = bpy.data.materials.get(name)
    if material:
        return material
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    output = Node(tree, "ShaderNodeOutputMaterial", (900, 0))
    shader = Node(tree, "ShaderNodeBsdfPrincipled", (550, 0))
    texture = Node(tree, "ShaderNodeTexImage", (-50, 120), image=image, interpolation="Closest")
    cutout = Node(tree, "ShaderNodeMath", (250, -120), operation="GREATER_THAN")
    cutout.inputs[1].default_value = 0.5
    edges = Node(tree, "ShaderNodeBevel", (250, -320), samples=8)
    edges.inputs["Radius"].default_value = bevel
    tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    tree.links.new(texture.outputs["Alpha"], cutout.inputs[0])
    tree.links.new(cutout.outputs[0], shader.inputs["Alpha"])
    tree.links.new(edges.outputs["Normal"], shader.inputs["Normal"])
    tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Specular IOR Level"].default_value = specular
    material.surface_render_method = "DITHERED"
    material["trailer_bevel"] = bevel
    return material


def ConfigureRender(scene, width=1920, height=1080, samples=384, transparent=False):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.01
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 3
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.blur_glossy = 1.0
    scene.cycles.sample_clamp_indirect = 8.0
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.render.filter_size = 1.2
    # Khronos PBR Neutral keeps texture colours true below the highlights. The transparent
    # output applies it in the compositor instead and saves with the Standard view.
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.image_settings.color_depth = "8"


def Linear(hex_colour):
    """An sRGB hex colour as linear RGBA."""
    value = hex_colour.lstrip("#")
    result = []
    for index in range(0, 6, 2):
        channel = int(value[index:index + 2], 16) / 255.0
        result.append(channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4)
    return (result[0], result[1], result[2], 1.0)


def Daylight(scene, elevation=30.0, rotation=35.0, sun_strength=2.8, sun_colour=(1.0, 0.88, 0.72),
             sun_angle=1.4, ambient=1.6, horizon="#f4e6cf", zenith="#9fb0c8"):
    """
    The trailers' daylight: a warm sun for the key and a soft sky gradient for the fill.

    The fill is deliberately not a physical sky: Mojang's trailers keep each texture's own
    hue in shade (warm-neutral, not blue), which a warm horizon and a muted zenith give.
    The world is never seen in a transparent render, only felt.
    Elevation and rotation are in degrees; rotation turns the sun about the vertical axis
    (0 lights from +Y, positive turns towards -X).
    """
    world = bpy.data.worlds.get("Trailer daylight") or bpy.data.worlds.new("Trailer daylight")
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    coords = Node(tree, "ShaderNodeTexCoord", (-900, 0))
    axes = Node(tree, "ShaderNodeSeparateXYZ", (-700, 0))
    height = Node(tree, "ShaderNodeMapRange", (-500, 0), clamp=True)
    height.inputs["From Min"].default_value = 0.0
    height.inputs["From Max"].default_value = 0.7
    gradient = Node(tree, "ShaderNodeMix", (-250, 0), data_type="RGBA", name="Sky gradient")
    gradient.inputs["A"].default_value = Linear(horizon)
    gradient.inputs["B"].default_value = Linear(zenith)
    background = Node(tree, "ShaderNodeBackground", (0, 0), name="Ambient")
    background.inputs["Strength"].default_value = ambient
    output = Node(tree, "ShaderNodeOutputWorld", (220, 0))
    tree.links.new(coords.outputs["Generated"], axes.inputs[0])
    tree.links.new(axes.outputs["Z"], height.inputs["Value"])
    tree.links.new(height.outputs["Result"], gradient.inputs["Factor"])
    tree.links.new(gradient.outputs["Result"], background.inputs["Color"])
    tree.links.new(background.outputs[0], output.inputs["Surface"])

    sun_data = bpy.data.lights.get("Trailer sun") or bpy.data.lights.new("Trailer sun", "SUN")
    sun_data.energy = sun_strength
    sun_data.color = sun_colour
    sun_data.angle = math.radians(sun_angle)
    sun = bpy.data.objects.get("Trailer sun") or bpy.data.objects.new("Trailer sun", sun_data)
    if not sun.users_collection:
        scene.collection.objects.link(sun)
    # A sun light shines along its local -Z.
    sun.rotation_euler = Euler((math.radians(90.0 - elevation), 0.0, math.radians(rotation) + math.pi), "XYZ")
    return world, sun


# Lighting presets, in the units Daylight and the transparent output take. "Late
# morning" is calibrated against Trails & Tales trailer still 02 (the Sniffer meadow):
# a strong, slightly golden sun with a softer sky, so lit faces glow against cooler
# shade. "Dusk" dims the daylight to show practical lights. "Golden hour" is a starting
# point, not calibrated: a low, orange sun.
LightingPresets = {
    "LATE_MORNING": {
        "ambient": 1.55,
        "elevation": 35.0,
        "haze": 0.25,
        "haze_depth": 50.0,
        "haze_start": 0.0,
        "horizon": "#f6dccb",
        "label": "Late morning",
        "rotation": 65.0,
        "saturation": 1.0,
        "sun": 8.5,
        "sun_colour": (1.0, 0.84, 0.64),
        "zenith": "#97aed0"
    },
    "GOLDEN_HOUR": {
        "ambient": 0.9,
        "elevation": 14.0,
        "haze": 0.35,
        "haze_depth": 45.0,
        "haze_start": 0.0,
        "horizon": "#f7c9a0",
        "label": "Golden hour",
        "rotation": 65.0,
        "saturation": 1.0,
        "sun": 7.0,
        "sun_colour": (1.0, 0.7, 0.44),
        "zenith": "#8a9abf"
    },
    "DUSK": {
        "ambient": 0.14,
        "elevation": 35.0,
        "haze": 0.25,
        "haze_depth": 50.0,
        "haze_start": 0.0,
        "horizon": "#f6dccb",
        "label": "Dusk (practical lights)",
        "rotation": 65.0,
        "saturation": 1.0,
        "sun": 0.25,
        "sun_colour": (1.0, 0.84, 0.64),
        "zenith": "#97aed0"
    }
}


def PresetItems():
    return [(key, value["label"], "") for key, value in LightingPresets.items()]


def ApplyLighting(scene, preset):
    """Sets the scene's sun, sky, haze and grade to a preset (a key or a dict)."""
    from . import transparent_output

    values = LightingPresets[preset] if isinstance(preset, str) else preset
    world, sun = Daylight(scene, elevation=values["elevation"], rotation=values["rotation"],
                          sun_strength=values["sun"], sun_colour=values["sun_colour"], ambient=values["ambient"],
                          horizon=values["horizon"], zenith=values["zenith"])
    transparent_output.SetGrade(scene, saturation=values["saturation"], haze=values["haze"],
                                haze_start=values["haze_start"], haze_depth=values["haze_depth"])
    return world, sun
