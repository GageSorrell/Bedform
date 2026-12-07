"""
Practical lights: torches, lanterns and other light sources inside the shot.

Each one is a point light plus a halo, the soft glow that the trailers show around a
flame where its light scatters in the air. The halo is a small emissive volume that
only the camera sees, so subjects in front of it hide it and it lights nothing.

Practical lights join the "Practical" light group, which the transparent output reads
to put their light on the omitted floor and walls in absolute terms. They light the
omitted surfaces like any other light, so those surfaces bounce torchlight back onto
the subjects.
"""

import math

import bpy
from mathutils import Vector

from . import transparent_output

PracticalGroup = "Practical"
EnvironmentGroup = "Environment"
HalosName = "Halos"
# Marks halo meshes, which glow in the air around a light and are not solid.
HaloMarker = "bedform_halo"


def Collection(name, parent):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
    if parent is not None and collection.name not in parent.children:
        parent.children.link(collection)
    return collection


def HaloMaterial(name, colour, strength, falloff):
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    coords = tree.nodes.new("ShaderNodeTexCoord")
    coords.location = (-800, 0)
    radius = tree.nodes.new("ShaderNodeVectorMath")
    radius.operation = "LENGTH"
    radius.location = (-600, 0)
    inside = tree.nodes.new("ShaderNodeMath")
    inside.operation = "SUBTRACT"
    inside.use_clamp = True
    inside.inputs[0].default_value = 1.0
    inside.location = (-420, 0)
    shape = tree.nodes.new("ShaderNodeMath")
    shape.operation = "POWER"
    shape.name = "Halo falloff"
    shape.inputs[1].default_value = falloff
    shape.location = (-240, 0)
    amount = tree.nodes.new("ShaderNodeMath")
    amount.operation = "MULTIPLY"
    amount.name = "Halo strength"
    amount.inputs[1].default_value = strength
    amount.location = (-60, 0)
    emission = tree.nodes.new("ShaderNodeEmission")
    emission.name = "Halo colour"
    emission.inputs["Color"].default_value = (*colour, 1.0)
    emission.location = (120, 0)
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    output.location = (320, 0)
    tree.links.new(coords.outputs["Object"], radius.inputs[0])
    tree.links.new(radius.outputs["Value"], inside.inputs[1])
    tree.links.new(inside.outputs[0], shape.inputs[0])
    tree.links.new(shape.outputs[0], amount.inputs[0])
    tree.links.new(amount.outputs[0], emission.inputs["Strength"])
    tree.links.new(emission.outputs[0], output.inputs["Volume"])
    return material


def HaloMesh():
    mesh = bpy.data.meshes.get("Halo · unit sphere")
    if mesh:
        return mesh
    import bmesh
    mesh = bpy.data.meshes.new("Halo · unit sphere")
    shape = bmesh.new()
    bmesh.ops.create_uvsphere(shape, u_segments=24, v_segments=12, radius=1.0)
    shape.to_mesh(mesh)
    shape.free()
    return mesh


def AddPractical(name, location, collection, power=45.0, colour=(1.0, 0.68, 0.38), radius=0.06,
                 halo_radius=0.55, halo_strength=1.2, halo_falloff=2.6, halo_aspect=(1.0, 1.0, 0.85),
                 halo_colour=None, emitters=(), halo_collection=None):
    """
    Adds a point light at `location` with its halo. `emitters` are emissive meshes that
    belong to the light (a torch's flame texels) and share its light group.
    `halo_aspect` stretches the halo per axis; (1, 1, 0.85) is slightly wider than tall.
    The halo goes in `halo_collection`, by default the scene's "Halos" collection, which
    the transparent output leaves out of its stage measurements.
    """
    scene = bpy.context.scene
    data = bpy.data.lights.new(name, "POINT")
    data.energy = power
    data.color = colour
    data.shadow_soft_size = radius
    light = bpy.data.objects.new(name, data)
    collection.objects.link(light)
    light.location = location
    light.lightgroup = PracticalGroup
    for emitter in emitters:
        emitter.lightgroup = PracticalGroup

    halos = halo_collection or Collection(HalosName, scene.collection)
    halo = bpy.data.objects.new(name + " · halo", HaloMesh())
    halo[HaloMarker] = True
    halos.objects.link(halo)
    halo.parent = light
    halo.scale = Vector(halo_aspect) * halo_radius
    halo.data.materials.clear()
    halo.data.materials.append(HaloMaterial(name + " · halo", halo_colour or colour, halo_strength, halo_falloff))
    for attribute in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter",
                      "visible_shadow"):
        setattr(halo, attribute, False)
    EnsureGroups(scene)
    return light, halo


def EnsureGroups(scene):
    """Light groups on every view layer; the sun and sky are the environment."""
    for layer in scene.view_layers:
        for group in (EnvironmentGroup, PracticalGroup):
            if group not in layer.lightgroups:
                layer.lightgroups.add(name=group)
    if scene.world:
        scene.world.lightgroup = EnvironmentGroup
    for obj in scene.objects:
        if obj.type == "LIGHT" and obj.data.type == "SUN":
            obj.lightgroup = EnvironmentGroup
    # Halos are a camera effect: keep them out of the stage-light measurement.
    for name in (transparent_output.StageLayer, transparent_output.BareLayer):
        layer = scene.view_layers.get(name)
        if layer and bpy.data.collections.get(HalosName):
            transparent_output.Exclude(layer, HalosName, True)


def AddTorch(name, location, collection, packs, power=45.0, emission=10.0, halo_collection=None):
    """
    A standing torch from the resource pack's torch_on texture, with its flame light.

    `packs` is a bedrock_entity.TexturePacks. The stick is a 2 x 10 x 2 pixel box mapped
    onto the texture; the flame texels glow by the pack's MER map (green = emissive),
    or by their brightness where the pack has none. The mesh casts no shadow, so the
    light inside its tip shines out.
    """
    import bmesh

    pixel = 1.0 / 16.0
    mesh = bpy.data.meshes.new(name)
    shape = bmesh.new()
    uv_layer = shape.loops.layers.uv.new("UVMap")
    x0, x1, y0, y1, z0, z1 = -pixel, pixel, -pixel, pixel, 0.0, 10 * pixel

    def Face(points, uvs):
        face = shape.faces.new([shape.verts.new(point) for point in points])
        for loop, (u, v) in zip(face.loops, uvs):
            loop[uv_layer].uv = (u / 16.0, 1.0 - v / 16.0)

    side = [(7, 16), (9, 16), (9, 6), (7, 6)]
    Face([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], side)
    Face([(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)], side)
    Face([(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)], side)
    Face([(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)], side)
    Face([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], [(7, 8), (9, 8), (9, 6), (7, 6)])
    Face([(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)], [(7, 16), (9, 16), (9, 14), (7, 14)])
    shape.to_mesh(mesh)
    shape.free()
    torch = bpy.data.objects.new(name, mesh)
    collection.objects.link(torch)
    torch.location = location
    torch.visible_shadow = False

    material = bpy.data.materials.get("Trailer · torch_on.png") or bpy.data.materials.new("Trailer · torch_on.png")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    colour = tree.nodes.new("ShaderNodeTexImage")
    colour.image = bpy.data.images.load(packs.Find("textures/blocks/torch_on"), check_existing=True)
    colour.interpolation = "Closest"
    colour.location = (-600, 200)
    try:
        mer_path = packs.Find("textures/blocks/torch_on_mer")
    except FileNotFoundError:
        mer_path = None
    if mer_path:
        mer = tree.nodes.new("ShaderNodeTexImage")
        mer.image = bpy.data.images.load(mer_path, check_existing=True)
        mer.image.colorspace_settings.name = "Non-Color"
        mer.interpolation = "Closest"
        mer.location = (-600, -150)
        channels = tree.nodes.new("ShaderNodeSeparateColor")
        channels.location = (-350, -150)
        tree.links.new(mer.outputs["Color"], channels.inputs[0])
        emissive = channels.outputs["Green"]
    else:
        # No emission map: the flame is the texture's brightest texels.
        brightness = tree.nodes.new("ShaderNodeRGBToBW")
        brightness.location = (-350, -150)
        tree.links.new(colour.outputs["Color"], brightness.inputs[0])
        threshold = tree.nodes.new("ShaderNodeMath")
        threshold.operation = "GREATER_THAN"
        threshold.inputs[1].default_value = 0.55
        threshold.location = (-200, -150)
        tree.links.new(brightness.outputs[0], threshold.inputs[0])
        emissive = threshold.outputs[0]
    glow = tree.nodes.new("ShaderNodeMath")
    glow.operation = "MULTIPLY"
    glow.name = "Emission strength"
    glow.inputs[1].default_value = emission
    glow.location = (-150, -200)
    shader = tree.nodes.new("ShaderNodeBsdfPrincipled")
    shader.inputs["Roughness"].default_value = 0.85
    shader.inputs["Specular IOR Level"].default_value = 0.08
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    output.location = (300, 100)
    tree.links.new(colour.outputs["Color"], shader.inputs["Base Color"])
    tree.links.new(colour.outputs["Color"], shader.inputs["Emission Color"])
    tree.links.new(emissive, glow.inputs[0])
    tree.links.new(glow.outputs[0], shader.inputs["Emission Strength"])
    tree.links.new(shader.outputs[0], output.inputs[0])
    mesh.materials.append(material)

    light, halo = AddPractical(name + " flame", Vector(location) + Vector((0.0, 0.0, 9 * pixel)), collection,
                               power=power, halo_radius=0.75, halo_strength=2.4, halo_falloff=2.4,
                               emitters=[torch], halo_collection=halo_collection)
    return torch, light, halo
