"""
Builds the "Bedform Trailer Scene" app template's startup file,
AppTemplate/bedform_trailer_scene/startup.blend: an empty trailer scene (sun, sky, hidden
ground, camera and transparent output), the 3D views open on the Trailer sidebar tab,
and a Dress workspace with the kit's Asset Browser under the viewport.

Workspace areas only exist with a window, so this runs in a short-lived Blender window,
which closes itself. From the repository root:

    blender --factory-startup --python Artwork/Landing/TrailerKit/Script/build_template.py
"""

import os
import sys
import traceback

import bpy

Kit = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(Kit, "Extension"))

import bedform_trailer  # noqa: E402
from bedform_trailer import paths  # noqa: E402
from bedform_trailer import scene_setup  # noqa: E402

Target = os.path.join(Kit, "AppTemplate", "bedform_trailer_scene", "startup.blend")
DressName = "Dress"
# A short web loop: 4 seconds at 24 frames per second.
FrameEnd = 96
# The Dress workspace's Asset Browser share of the viewport's height.
BrowserShare = 0.34


def Window():
    return bpy.context.window_manager.windows[0]


def SetUpViews(screen):
    for area in screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.show_region_ui = True
        # Solid view with each texture's own colours: fast to dress and pose in, and the
        # hidden ground still shows for placing subjects.
        space.shading.type = "SOLID"
        space.shading.color_type = "TEXTURE"
        space.shading.light = "STUDIO"
        space.overlay.show_relationship_lines = False


def Stage1():
    try:
        window = Window()
        # Never save this throwaway session's preferences.
        bpy.context.preferences.use_preferences_save = False
        bedform_trailer.register()
        bedform_trailer.EnsureLibrary()
        scene = window.scene
        for obj in list(bpy.data.objects):
            bpy.data.objects.remove(obj)
        for collection in list(bpy.data.collections):
            bpy.data.collections.remove(collection)
        for block in (bpy.data.meshes, bpy.data.cameras, bpy.data.lights, bpy.data.materials):
            for item in list(block):
                if item.users == 0:
                    block.remove(item)
        scene.name = "Trailer"
        scene_setup.SetupTrailerScene(scene, preset="LATE_MORNING", camera=True)
        scene.frame_start = 1
        scene.frame_end = FrameEnd
        scene.render.fps = 24
        scene.render.filepath = "//Render/"

        layout = bpy.data.workspaces["Layout"]
        with bpy.context.temp_override(window=window):
            window.workspace = layout
        bpy.app.timers.register(Stage2, first_interval=0.5)
    except Exception:
        traceback.print_exc()
        Quit()
    return None


def Stage2():
    try:
        window = Window()
        before = set(bpy.data.workspaces)
        with bpy.context.temp_override(window=window, screen=window.screen):
            bpy.ops.workspace.duplicate()
        # The window moves to the copy later: find it by name instead.
        dress = next(workspace for workspace in bpy.data.workspaces if workspace not in before)
        dress.name = DressName
        for workspace in bpy.data.workspaces:
            for screen in workspace.screens:
                SetUpViews(screen)
        window.workspace = dress
        bpy.app.timers.register(Stage3, first_interval=0.5)
    except Exception:
        traceback.print_exc()
        Quit()
    return None


def OpenTrailerTab(window):
    """Draws the window, so its sidebars list their tabs, then opens each on the Trailer tab."""
    with bpy.context.temp_override(window=window, screen=window.screen):
        bpy.ops.wm.redraw_timer(type="DRAW_WIN", iterations=1)
    opened = 0
    for area in window.screen.areas:
        if area.type == "VIEW_3D":
            for region in area.regions:
                if region.type == "UI":
                    region.active_panel_category = "Trailer"
                    opened += 1
    return opened


def Stage3():
    try:
        window = Window()
        # The kit's Asset Browser takes the lower third of the viewport.
        view = next(area for area in window.screen.areas if area.type == "VIEW_3D")
        with bpy.context.temp_override(window=window, screen=window.screen, area=view):
            bpy.ops.screen.area_split(direction="HORIZONTAL", factor=BrowserShare)
        views = sorted((area for area in window.screen.areas if area.type == "VIEW_3D"), key=lambda area: area.y)
        views[0].ui_type = "ASSETS"
        print("Browser height", views[0].height, "viewport height", views[1].height)
        with bpy.context.temp_override(window=window, screen=window.screen):
            bpy.ops.wm.redraw_timer(type="DRAW_WIN", iterations=1)
        for area in window.screen.areas:
            if area.type == "FILE_BROWSER" and area.ui_type == "ASSETS":
                params = area.spaces.active.params
                params.asset_library_reference = paths.LibraryName
                params.import_method = "APPEND"
                params.instance_collections_on_append = False
                params.display_size = 128
        print("Dress sidebars on the Trailer tab:", OpenTrailerTab(window))
        window.workspace = bpy.data.workspaces["Layout"]
        bpy.app.timers.register(Stage4, first_interval=0.5)
    except Exception:
        traceback.print_exc()
        Quit()
    return None


def Stage4():
    try:
        window = Window()
        print("Layout sidebars on the Trailer tab:", OpenTrailerTab(window))
        window.workspace = bpy.data.workspaces[DressName]
        bpy.app.timers.register(Stage5, first_interval=0.5)
    except Exception:
        traceback.print_exc()
        Quit()
    return None


def Stage5():
    try:
        window = Window()
        os.makedirs(os.path.dirname(Target), exist_ok=True)
        with bpy.context.temp_override(window=window):
            bpy.ops.wm.save_as_mainfile(filepath=Target, compress=True)
        print("Active workspace:", window.workspace.name)
        print("Saved", Target)
    except Exception:
        traceback.print_exc()
    Quit()
    return None


def Quit():
    with bpy.context.temp_override(window=Window()):
        bpy.ops.wm.quit_blender()


bpy.app.timers.register(Stage1, first_interval=1.0)
