"""
Transparent final renders that keep what the omitted surroundings would contribute.

The floor, walls and ceiling live in a "Stage" collection. In the subjects' view layer
they are ordinary surfaces that the camera cannot see: every light, torches included,
reaches them, and they bounce that light onto the subjects. Two more view layers
measure what the subjects do to those surfaces by rendering a visible copy of them,
once with the subjects ("Stage light") and once bare ("Bare stage"). The compositor
folds it all into one RGBA image:

- subjects as rendered, saturated by the grade and veiled by distance haze;
- shadows from the sun and sky: 1 - (stage with subjects / bare stage), in the
  "Environment" light group;
- sun and sky light the subjects bounce onto the stage: what the stage gains over
  bare, above a noise floor;
- practical lights' light on the stage (a torch's pool), from the "Practical" light
  group: all of it counts as added, so a torch's shadow only takes away its own light;
- bloom around bright parts; halos come from practical_light's volumes;
- an encoding for straight-alpha PNGs that composites exactly over black and white
  pages, because browsers blend in display space while glow and shadow are linear.

The compositor applies the tone map, so the scene saves with the Standard view.
"""

import bpy

SubjectsLayer = "Subjects"
StageLayer = "Stage light"
StageName = "Stage"
StageCopyName = "Stage · lit copy"
BareLayer = "Bare stage"
EnvironmentGroup = "Environment"
PracticalGroup = "Practical"


def Node(tree, kind, location, label=None, **inputs):
    node = tree.nodes.new(kind)
    node.location = location
    if label:
        node.label = label
    for key, value in inputs.items():
        if key in node.inputs:
            node.inputs[key].default_value = value
        else:
            setattr(node, key, value)
    return node


def VectorMath(tree, operation, location, a=None, b=None, label=None):
    node = Node(tree, "ShaderNodeVectorMath", location, label=label, operation=operation)
    for index, value in ((0, a), (1, b)):
        if value is None:
            continue
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, node.inputs[index])
        else:
            node.inputs[index].default_value = value
    return node


def Math(tree, operation, location, a=None, b=None, label=None, clamp=False):
    node = Node(tree, "ShaderNodeMath", location, label=label, operation=operation)
    node.use_clamp = clamp
    for index, value in ((0, a), (1, b)):
        if value is None:
            continue
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, node.inputs[index])
        else:
            node.inputs[index].default_value = value
    return node


def StageCopyTree():
    """Geometry nodes that realise the whole Stage collection on one object."""
    tree = bpy.data.node_groups.get("Stage · realise")
    if tree:
        return tree
    tree = bpy.data.node_groups.new("Stage · realise", "GeometryNodeTree")
    tree.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    tree.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    info = Node(tree, "GeometryNodeCollectionInfo", (0, 0), transform_space="RELATIVE")
    info.inputs["Separate Children"].default_value = False
    info.inputs["Reset Children"].default_value = False
    info.inputs["Collection"].default_value = bpy.data.collections[StageName]
    realise = Node(tree, "GeometryNodeRealizeInstances", (250, 0))
    output = Node(tree, "NodeGroupOutput", (500, 0))
    tree.links.new(info.outputs[0], realise.inputs[0])
    tree.links.new(realise.outputs[0], output.inputs[0])
    return tree


def Exclude(layer, name, value):
    """Sets whether a view layer excludes the named collection, wherever it is nested."""
    def Walk(layer_collection):
        if layer_collection.collection.name == name:
            layer_collection.exclude = value
            return True
        return any(Walk(child) for child in layer_collection.children)
    return Walk(layer.layer_collection)


def SetupStage(scene, bare_samples=96):
    """
    Hides the Stage from the camera, keeps it lighting the subjects, and adds the two
    view layers that measure its shadows and light.
    """
    stage = bpy.data.collections[StageName]
    for obj in stage.all_objects:
        obj.is_shadow_catcher = False
        obj.visible_camera = False
    copy_collection = bpy.data.collections.get(StageCopyName)
    if copy_collection is None:
        copy_collection = bpy.data.collections.new(StageCopyName)
        scene.collection.children.link(copy_collection)
    copy = bpy.data.objects.get(StageCopyName)
    if copy is None:
        mesh = bpy.data.meshes.new(StageCopyName)
        copy = bpy.data.objects.new(StageCopyName, mesh)
        copy_collection.objects.link(copy)
        modifier = copy.modifiers.new("Realise stage", "NODES")
        modifier.node_group = StageCopyTree()
    copy.is_shadow_catcher = False
    copy.visible_camera = True

    subjects = scene.view_layers[0]
    subjects.name = SubjectsLayer
    subjects.cycles.use_pass_shadow_catcher = False
    lit = scene.view_layers.get(StageLayer) or scene.view_layers.new(StageLayer)
    bare = scene.view_layers.get(BareLayer) or scene.view_layers.new(BareLayer)

    Exclude(subjects, StageCopyName, True)
    Exclude(subjects, StageName, False)
    Exclude(lit, StageName, True)
    Exclude(lit, StageCopyName, False)
    # The bare stage: the copy alone, under the sun and sky.
    for child in bare.layer_collection.children:
        child.exclude = child.collection.name != StageCopyName
    bare.samples = bare_samples

    # Mist (for haze) and denoising data (to clean the light-group passes) come from
    # the stage-light layer, where the omitted surfaces are visible.
    lit.use_pass_mist = True
    lit.cycles.denoising_store_passes = True

    # Light groups split the stage's light into what the sun and sky give it and what
    # practical lights (torches, lanterns) add; see practical_light.
    for layer in (subjects, lit, bare):
        for group in (EnvironmentGroup, PracticalGroup):
            if group not in layer.lightgroups:
                layer.lightgroups.add(name=group)
    if scene.world:
        scene.world.lightgroup = EnvironmentGroup
    for obj in scene.objects:
        if obj.type == "LIGHT" and obj.data.type == "SUN":
            obj.lightgroup = EnvironmentGroup
    return subjects, lit, bare


def Denoise(tree, image, layer, location, name):
    """Cleans a light-group pass, which Cycles does not denoise, with OpenImageDenoise."""
    node = Node(tree, "CompositorNodeDenoise", location, label=name)
    node.name = name
    tree.links.new(image, node.inputs["Image"])
    for socket, source in (("Albedo", "Denoising Albedo"), ("Normal", "Denoising Normal")):
        if socket in node.inputs and source in layer.outputs:
            tree.links.new(layer.outputs[source], node.inputs[socket])
    if "HDR" in node.inputs:
        node.inputs["HDR"].default_value = True
    return node.outputs[0]


def TransparentCompositor(scene, bloom=0.9, bloom_threshold=1.0, bloom_size=0.55, shadow=1.0,
                          stage_light=1.0, noise_floor=0.12, haze=0.55, haze_colour=(0.62, 0.70, 0.82),
                          haze_start=4.0, haze_depth=60.0, saturation=1.0, practical_light=1.0,
                          tone="Khronos PBR Neutral sRGB", tree_name="Trailer · transparent output"):
    """
    Builds the compositor that writes subjects, shadows, stage light, haze and glow to RGBA.

    `haze` is the share of haze_colour (linear) mixed in at haze_start + haze_depth metres,
    growing linearly from nothing at haze_start; it veils the omitted surfaces' shadows too.
    `noise_floor` ignores sun and sky light on the stage within that share above the bare
    stage's, which is noise rather than light the subjects add.
    """
    tree = bpy.data.node_groups.get(tree_name) or bpy.data.node_groups.new(tree_name, "CompositorNodeTree")
    tree.nodes.clear()
    tree.interface.clear()
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")

    mist = scene.world.mist_settings
    mist.start = haze_start
    mist.depth = haze_depth
    mist.falloff = "LINEAR"

    subjects = Node(tree, "CompositorNodeRLayers", (-1900, 300), label="Subjects")
    subjects.layer = SubjectsLayer
    lit = Node(tree, "CompositorNodeRLayers", (-1900, -250), label="Stage light")
    lit.layer = StageLayer
    bare = Node(tree, "CompositorNodeRLayers", (-1900, -700), label="Bare stage")
    bare.layer = BareLayer

    image = subjects.outputs["Image"]
    alpha = subjects.outputs["Alpha"]
    stage = Denoise(tree, lit.outputs["Combined_" + EnvironmentGroup], lit, (-1600, -150), "Stage sun and sky")
    practical = Denoise(tree, lit.outputs["Combined_" + PracticalGroup], lit, (-1600, -350), "Stage practical light")
    bare_stage = bare.outputs["Image"]
    floor_seen = bare.outputs["Alpha"]

    # Grade: saturation about luminance, before haze (linear, so it holds for premultiplied colour).
    luminance = Node(tree, "CompositorNodeRGBToBW", (-1300, 1050))
    tree.links.new(image, luminance.inputs[0])
    vivid = VectorMath(tree, "SCALE", (-1100, 1000), image, None, "Saturation")
    vivid.inputs["Scale"].default_value = saturation
    vivid.name = "Saturation"
    grey_share = Math(tree, "MULTIPLY", (-1100, 1150), luminance.outputs[0], 1.0 - saturation, "Grey share")
    grey_share.name = "Grey share"
    graded = VectorMath(tree, "ADD", (-900, 1050), vivid.outputs[0], grey_share.outputs[0], "Graded")
    image = VectorMath(tree, "MAXIMUM", (-700, 1050), graded.outputs[0], (0.0, 0.0, 0.0)).outputs[0]

    # Haze: atmospheric perspective by distance.
    veil = Math(tree, "MULTIPLY", (-1300, 800), lit.outputs["Mist"], haze, "Haze amount", clamp=True)
    veil.name = "Haze amount"
    clear = Math(tree, "SUBTRACT", (-1100, 800), 1.0, veil.outputs[0], clamp=True)
    kept = VectorMath(tree, "SCALE", (-900, 800), image)
    tree.links.new(clear.outputs[0], kept.inputs["Scale"])
    veil_alpha = Math(tree, "MULTIPLY", (-1100, 650), veil.outputs[0], alpha)
    airlight = VectorMath(tree, "SCALE", (-900, 650), haze_colour, None, "Haze colour")
    airlight.name = "Haze colour"
    tree.links.new(veil_alpha.outputs[0], airlight.inputs["Scale"])
    image = VectorMath(tree, "ADD", (-700, 750), kept.outputs[0], airlight.outputs[0], "Hazed subjects").outputs[0]

    # Shadows: how much the subjects darken the omitted surfaces under the sun and sky,
    # where those surfaces are, veiled by haze.
    safe = VectorMath(tree, "MAXIMUM", (-1300, 450), bare_stage, (0.0001, 0.0001, 0.0001))
    ratio = VectorMath(tree, "DIVIDE", (-1150, 450), stage, safe.outputs[0], "Stage / bare")
    transmit = VectorMath(tree, "MINIMUM", (-1000, 450), ratio.outputs[0], (1.0, 1.0, 1.0), "Shadow transmittance")
    grey = Node(tree, "CompositorNodeRGBToBW", (-850, 450))
    tree.links.new(transmit.outputs[0], grey.inputs[0])
    darkening = Math(tree, "SUBTRACT", (-700, 450), 1.0, grey.outputs[0], "Shadow alpha", clamp=True)
    darkening = Math(tree, "MULTIPLY", (-550, 450), darkening.outputs[0], floor_seen)
    darkening = Math(tree, "MULTIPLY", (-400, 450), darkening.outputs[0], clear.outputs[0])
    darkening = Math(tree, "MULTIPLY", (-250, 450), darkening.outputs[0], shadow, "Shadow strength", clamp=True)
    darkening.name = "Shadow strength"

    # Light the subjects add to the omitted surfaces, in absolute terms.
    baseline = VectorMath(tree, "SCALE", (-1150, 100), bare_stage, None)
    baseline.inputs["Scale"].default_value = 1.0 + noise_floor
    gain = VectorMath(tree, "SUBTRACT", (-1000, 100), stage, baseline.outputs[0])
    gain = VectorMath(tree, "MAXIMUM", (-850, 100), gain.outputs[0], (0.0, 0.0, 0.0), "Bounced sun and sky")
    added = VectorMath(tree, "SCALE", (-700, 100), gain.outputs[0], None, "Stage light strength")
    added.inputs["Scale"].default_value = stage_light
    added.name = "Stage light strength"
    # The page stands for the stage under the sun and sky, so practical light is all added.
    torchlight = VectorMath(tree, "SCALE", (-700, -50), practical, None, "Practical light strength")
    torchlight.inputs["Scale"].default_value = practical_light
    torchlight.name = "Practical light strength"
    added = VectorMath(tree, "ADD", (-550, 50), added.outputs[0], torchlight.outputs[0], "All added light")
    added = VectorMath(tree, "SCALE", (-400, 50), added.outputs[0], None, "Added light through haze")
    tree.links.new(clear.outputs[0], added.inputs["Scale"])

    # Subjects over the added light (premultiplied).
    uncovered = Math(tree, "SUBTRACT", (-300, -100), 1.0, alpha, clamp=True)
    behind = VectorMath(tree, "SCALE", (-100, 0), added.outputs[0])
    tree.links.new(uncovered.outputs[0], behind.inputs["Scale"])
    base = VectorMath(tree, "ADD", (100, 200), image, behind.outputs[0], "Subjects + stage light")

    # Glow around bright parts.
    glare = Node(tree, "CompositorNodeGlare", (800, 500), label="Glow")
    glare.name = "Glow"
    glare.inputs["Type"].default_value = "Bloom"
    glare.inputs["Quality"].default_value = "High"
    glare.inputs["Threshold"].default_value = bloom_threshold
    glare.inputs["Size"].default_value = bloom_size
    glare.inputs["Strength"].default_value = bloom
    tree.links.new(base.outputs[0], glare.inputs["Image"])
    lit_image = VectorMath(tree, "ADD", (1000, 200), base.outputs[0], glare.outputs["Glare"], "With glow")

    # Coverage: subjects, then shadows behind them.
    shadow_behind = Math(tree, "MULTIPLY", (800, -300), uncovered.outputs[0], darkening.outputs[0])
    coverage = Math(tree, "ADD", (1000, -300), alpha, shadow_behind.outputs[0], clamp=True)

    # Encode for pages. Browsers blend straight alpha in display (sRGB) space, while glow
    # and shadows are linear light. Tone-map the picture over black, then choose the alpha
    # and colour that composite exactly over both a black and a white page:
    #   over black: colour * alpha = display(picture)
    #   over white: colour * alpha + 1 - alpha = display(picture + (1 - coverage) * white)
    # and close to right over anything between.
    display = Node(tree, "CompositorNodeConvertColorSpace", (1200, 200), label="Tone map",
                   from_color_space="Linear Rec.709", to_color_space=tone)
    display.name = "Tone map"
    tree.links.new(lit_image.outputs[0], display.inputs[0])
    shown = Node(tree, "CompositorNodeConvertColorSpace", (1400, 200), from_color_space="sRGB",
                 to_color_space="Linear Rec.709")
    tree.links.new(display.outputs[0], shown.inputs[0])
    page = Math(tree, "SUBTRACT", (1200, -300), 1.0, coverage.outputs[0], clamp=True)
    on_white = VectorMath(tree, "ADD", (1600, 0), shown.outputs[0], page.outputs[0])
    on_white = VectorMath(tree, "MINIMUM", (1750, 0), on_white.outputs[0], (1.0, 1.0, 1.0))
    on_white_shown = Node(tree, "CompositorNodeConvertColorSpace", (1900, 0), from_color_space="Linear Rec.709",
                          to_color_space="sRGB")
    tree.links.new(on_white.outputs[0], on_white_shown.inputs[0])
    spread = VectorMath(tree, "SUBTRACT", (2100, 0), on_white_shown.outputs[0], display.outputs[0])
    needed = VectorMath(tree, "SUBTRACT", (2250, 0), (1.0, 1.0, 1.0), spread.outputs[0])
    for source, location in ((needed, (2400, 0)), (display, (2400, 250))):
        parts = Node(tree, "ShaderNodeSeparateXYZ", location)
        tree.links.new(source.outputs[0], parts.inputs[0])
        most = Math(tree, "MAXIMUM", (location[0] + 180, location[1]), parts.outputs[0], parts.outputs[1])
        most = Math(tree, "MAXIMUM", (location[0] + 330, location[1]), most.outputs[0], parts.outputs[2])
        if source is needed:
            from_page = most
        else:
            from_colour = most
    final_alpha = Math(tree, "MAXIMUM", (2800, 100), from_page.outputs[0], from_colour.outputs[0], "Final alpha",
                       clamp=True)
    final_alpha.name = "Final alpha"
    safe_alpha = Math(tree, "MAXIMUM", (2950, 250), final_alpha.outputs[0], 0.00001)
    straight = VectorMath(tree, "DIVIDE", (3100, 250), display.outputs[0], None)
    tree.links.new(safe_alpha.outputs[0], straight.inputs[1])
    straight = VectorMath(tree, "MINIMUM", (3250, 250), straight.outputs[0], (1.0, 1.0, 1.0))
    # The scene saves with the Standard view, which encodes sRGB and un-premultiplies, so
    # hand it linear light premultiplied by the final alpha.
    linear = Node(tree, "CompositorNodeConvertColorSpace", (3400, 250), from_color_space="sRGB",
                  to_color_space="Linear Rec.709")
    tree.links.new(straight.outputs[0], linear.inputs[0])
    premultiplied = VectorMath(tree, "SCALE", (3600, 250), linear.outputs[0])
    tree.links.new(final_alpha.outputs[0], premultiplied.inputs["Scale"])

    channels = Node(tree, "ShaderNodeSeparateXYZ", (3800, 250))
    tree.links.new(premultiplied.outputs[0], channels.inputs[0])
    combine = Node(tree, "CompositorNodeCombineColor", (4000, 250))
    tree.links.new(channels.outputs[0], combine.inputs["Red"])
    tree.links.new(channels.outputs[1], combine.inputs["Green"])
    tree.links.new(channels.outputs[2], combine.inputs["Blue"])
    tree.links.new(final_alpha.outputs[0], combine.inputs["Alpha"])
    output = Node(tree, "NodeGroupOutput", (4200, 250))
    tree.links.new(combine.outputs[0], output.inputs[0])

    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.compositing_node_group = tree
    scene.render.use_compositing = True
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    return tree


def Nodes(scene):
    tree = getattr(scene, "compositing_node_group", None)
    return tree.nodes if tree else None


def GradeValue(scene, key, fallback=0.0):
    """Reads one of the transparent output's settings (see SetGrade) from its nodes."""
    nodes = Nodes(scene)
    try:
        if key == "saturation":
            return nodes["Saturation"].inputs["Scale"].default_value
        if key == "haze":
            return nodes["Haze amount"].inputs[1].default_value
        if key == "haze_start":
            return scene.world.mist_settings.start
        if key == "haze_depth":
            return scene.world.mist_settings.depth
        if key == "bloom":
            return nodes["Glow"].inputs["Strength"].default_value
        if key == "bloom_threshold":
            return nodes["Glow"].inputs["Threshold"].default_value
        if key == "shadow":
            return nodes["Shadow strength"].inputs[1].default_value
        if key == "stage_light":
            return nodes["Stage light strength"].inputs["Scale"].default_value
        if key == "practical_light":
            return nodes["Practical light strength"].inputs["Scale"].default_value
    except (AttributeError, KeyError, TypeError):
        pass
    return fallback


def SetGrade(scene, **values):
    """
    Changes the transparent output's settings in place: saturation, haze (its share at
    haze_start + haze_depth metres), haze_start, haze_depth, bloom, bloom_threshold,
    shadow, stage_light and practical_light. Settings it cannot find are skipped.
    """
    nodes = Nodes(scene)
    for key, value in values.items():
        try:
            if key == "saturation":
                # Saturation is the image scaled about its luminance: both nodes change.
                nodes["Saturation"].inputs["Scale"].default_value = value
                nodes["Grey share"].inputs[1].default_value = 1.0 - value
            elif key == "haze":
                nodes["Haze amount"].inputs[1].default_value = value
            elif key == "haze_start" and scene.world:
                scene.world.mist_settings.start = value
            elif key == "haze_depth" and scene.world:
                scene.world.mist_settings.depth = value
            elif key == "bloom":
                nodes["Glow"].inputs["Strength"].default_value = value
            elif key == "bloom_threshold":
                nodes["Glow"].inputs["Threshold"].default_value = value
            elif key == "shadow":
                nodes["Shadow strength"].inputs[1].default_value = value
            elif key == "stage_light":
                nodes["Stage light strength"].inputs["Scale"].default_value = value
            elif key == "practical_light":
                nodes["Practical light strength"].inputs["Scale"].default_value = value
        except (AttributeError, KeyError, TypeError):
            continue


def RepairLayers(scene):
    """
    Keeps the stage measurements right as a scene grows: the bare stage shows the
    stage copy alone, the stage-light layer leaves out the hidden stage and halos, and
    the subjects leave out the copy. Renderable objects put straight in the scene's
    master collection, which no view layer can leave out, move to "Cast". Returns how
    many things it changed.
    """
    if not scene.get("bedform_trailer") or StageCopyName not in bpy.data.collections:
        return 0
    changed = 0
    loose = [obj for obj in scene.collection.objects
             if obj.type in ("MESH", "ARMATURE", "EMPTY", "CURVE", "FONT", "VOLUME", "POINTCLOUD", "CURVES")
             or (obj.type == "LIGHT" and obj.data.type != "SUN")]
    if loose:
        cast = bpy.data.collections.get("Cast")
        if cast is None:
            cast = bpy.data.collections.new("Cast")
        if cast.name not in scene.collection.children:
            scene.collection.children.link(cast)
        for obj in loose:
            if obj.name not in cast.objects:
                cast.objects.link(obj)
            scene.collection.objects.unlink(obj)
            changed += 1
    bare = scene.view_layers.get(BareLayer)
    if bare:
        for child in bare.layer_collection.children:
            wanted = child.collection.name != StageCopyName
            if child.exclude != wanted:
                child.exclude = wanted
                changed += 1
    lit = scene.view_layers.get(StageLayer)
    if lit:
        for name in (StageName, "Halos"):
            child = lit.layer_collection.children.get(name)
            if child and not child.exclude:
                child.exclude = True
                changed += 1
    subjects = scene.view_layers.get(SubjectsLayer)
    if subjects:
        child = subjects.layer_collection.children.get(StageCopyName)
        if child and not child.exclude:
            child.exclude = True
            changed += 1
    return changed
