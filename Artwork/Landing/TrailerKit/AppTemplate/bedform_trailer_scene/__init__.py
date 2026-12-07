"""
The "Bedform Trailer Scene" app template (File › New › Bedform Trailer Scene): a new
file opens as an empty trailer scene, with a Dress workspace whose Asset Browser shows
the Bedform Trailer Kit's subjects, poses and skies.

It needs the Bedform Trailer Kit extension (TrailerKit/Script/install.py installs both),
and turns it on while the template is in use.
"""

import addon_utils
import bpy
from bpy.app.handlers import persistent

ExtensionId = "bedform_trailer"
DressName = "Dress"
LibraryName = "Bedform Trailer Kit"

Enabled = []


def KitModule():
    """The installed kit add-on's module name, such as bl_ext.bedform.bedform_trailer."""
    for module in addon_utils.modules(refresh=False):
        if module.__name__.rsplit(".", 1)[-1] == ExtensionId:
            return module.__name__
    return None


def ShowKit():
    """Points the Dress workspace's Asset Browser at the kit's library."""
    import sys

    name = KitModule()
    if name and name in sys.modules and hasattr(sys.modules[name], "EnsureLibrary"):
        sys.modules[name].EnsureLibrary()
    libraries = {library.name for library in bpy.context.preferences.filepaths.asset_libraries}
    workspace = bpy.data.workspaces.get(DressName)
    if workspace is None:
        return None
    for screen in workspace.screens:
        for area in screen.areas:
            if area.type != "FILE_BROWSER" or area.ui_type != "ASSETS":
                continue
            params = area.spaces.active.params
            if params is None:
                continue
            # The file stores the library as a position in the preferences' list, which
            # differs between machines: set it again by name.
            params.asset_library_reference = LibraryName if LibraryName in libraries else "ALL"
            params.import_method = "APPEND"
            params.instance_collections_on_append = False
    return None


@persistent
def OnLoad(_):
    # Only new files: a saved file keeps the browser as its author left it.
    if not bpy.data.filepath:
        bpy.app.timers.register(ShowKit, first_interval=0.6)


def register():
    name = KitModule()
    if name is None:
        print("Bedform Trailer: install the Bedform Trailer Kit extension (TrailerKit/Script/install.py).")
    elif name not in bpy.context.preferences.addons:
        addon_utils.enable(name, default_set=False, persistent=True)
        Enabled.append(name)
    if OnLoad not in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.append(OnLoad)
    bpy.app.timers.register(ShowKit, first_interval=0.6)


def unregister():
    if OnLoad in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.remove(OnLoad)
    while Enabled:
        addon_utils.disable(Enabled.pop(), default_set=False)
