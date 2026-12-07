"""
Bedform Trailer Kit: small Minecraft Bedrock scenes in the look of Mojang's cinematic
trailers, rendered as transparent stills and short animations for web pages.

The kit builds rigged mobs from the installed game, players on the BPS Character Rig
v4, practical lights with halos, and a transparent output that keeps the shadows and
bounced light of the floor it leaves out. See the kit's ReadMe.md.
"""

import os

import bpy
from bpy.props import BoolProperty, PointerProperty, StringProperty

from . import cast
from . import operators
from . import paths
from . import settings
from . import ui


class BedformTrailerPreferences(bpy.types.AddonPreferences):
    bl_idname = __package__

    pack_root: StringProperty(name="Resource pack", description="Folder of the resource pack whose textures the "
                              "kit uses first (Trailers Vision: Rewired)", subtype="DIR_PATH",
                              default=paths.DefaultPacks[0] if os.path.isdir(paths.DefaultPacks[0]) else "")
    extra_pack_root: StringProperty(name="Second resource pack", description="Another pack to look in before the "
                                    "game's own textures", subtype="DIR_PATH")
    client_root: StringProperty(name="Bedrock client", description="The game's Content folder; empty finds "
                                "Minecraft for Windows under C:\\XboxGames", subtype="DIR_PATH")
    rig_file: StringProperty(name="BPS rig", description="BPS Character Rig v4 .blend for players; empty uses "
                             "the one in the Bedform repository's Artwork", subtype="FILE_PATH")
    library_directory: StringProperty(name="Kit library", description="Folder of the kit's asset library "
                                      "(TrailerKit.blend); empty uses the one beside the extension",
                                      subtype="DIR_PATH")
    realise_drops: BoolProperty(name="Make dropped subjects posable", description="Turn kit subjects dropped "
                                "from the Asset Browser into real collections instead of instances",
                                default=True)

    def draw(self, context):
        layout = self.layout
        layout.prop(self, "pack_root")
        layout.prop(self, "extra_pack_root")
        layout.prop(self, "client_root")
        layout.prop(self, "rig_file")
        layout.prop(self, "library_directory")
        layout.prop(self, "realise_drops")
        box = layout.box()
        box.label(text="In use")
        packs = paths.PackRoots()
        box.label(text="Packs: " + (", ".join(packs) if packs else "none; the game's own textures"))
        try:
            rig = paths.RigFile()
        except FileNotFoundError:
            rig = "not found"
        box.label(text="Rig: " + rig)
        box.label(text="Library: " + (paths.LibraryFile() or "not found"))
        box.operator("bedform.register_library", icon="ASSET_MANAGER")


class BEDFORM_OT_register_library(bpy.types.Operator):
    """Add the kit's asset library to Blender's asset libraries, appending its subjects as copies"""

    bl_idname = "bedform.register_library"
    bl_label = "Register Kit Asset Library"

    def execute(self, context):
        library = EnsureLibrary()
        if library is None:
            self.report({"ERROR"}, "The kit's library folder was not found")
            return {"CANCELLED"}
        self.report({"INFO"}, "Asset library \"" + library.name + "\" ready")
        return {"FINISHED"}


def EnsureLibrary():
    """The kit's entry in Preferences › File Paths › Asset Libraries, added if missing."""
    directory = paths.LibraryDirectory()
    if not directory or not os.path.isdir(directory):
        return None
    libraries = bpy.context.preferences.filepaths.asset_libraries
    wanted = os.path.normcase(os.path.normpath(directory))
    for library in libraries:
        if library.path and os.path.normcase(os.path.normpath(bpy.path.abspath(library.path))) == wanted:
            return library
    library = libraries.new(name=paths.LibraryName, directory=directory)
    # Every drop is its own copy, to pose apart from the others.
    library.import_method = "APPEND"
    return library


Classes = (
    BedformTrailerPreferences,
    BEDFORM_OT_register_library,
    settings.BedformTrailerSettings
) + operators.Classes


def Deferred():
    try:
        EnsureLibrary()
    except (AttributeError, RuntimeError, TypeError):
        pass
    return None


def register():
    for cls in Classes:
        bpy.utils.register_class(cls)
    bpy.types.Scene.bedform_trailer = PointerProperty(type=settings.BedformTrailerSettings)
    ui.Register()
    cast.Register()
    # Preferences may not be ready while Blender starts: register the library after.
    bpy.app.timers.register(Deferred, first_interval=0.5)


def unregister():
    cast.Unregister()
    ui.Unregister()
    del bpy.types.Scene.bedform_trailer
    for cls in reversed(Classes):
        bpy.utils.unregister_class(cls)
