"""
Where the kit finds what it builds from: resource packs, the Bedrock client, the BPS
player rig, the asset library and the kit's own data.

Each comes from the add-on's preferences when the extension is enabled, otherwise
from the folders around the kit in the Bedform repository (Artwork/Landing/TrailerKit),
so the modules also work from scripts run in a background Blender.
"""

import os
import tempfile

import bpy

Package = __package__
Here = os.path.dirname(os.path.abspath(__file__))
Data = os.path.join(Here, "data")

DefaultPacks = (r"E:\MineCraft\ResourcePack\TrailersVisionRewired",)
RigName = os.path.join("Animation", "BPS_Rig_v4", "BPS Character Rig V4.0.9.blend")
LibraryName = "Bedform Trailer Kit"


def Preferences():
    addon = bpy.context.preferences.addons.get(Package) if Package else None
    return addon.preferences if addon else None


def Artwork():
    """The repository's Artwork folder, found above the kit, or None."""
    folder = Here
    for _ in range(8):
        if os.path.isfile(os.path.join(folder, RigName)):
            return folder
        parent = os.path.dirname(folder)
        if parent == folder:
            break
        folder = parent
    return None


def KitRoot():
    """Artwork/Landing/TrailerKit when the extension runs from the repository."""
    candidate = os.path.dirname(os.path.dirname(Here))
    return candidate if os.path.isdir(os.path.join(candidate, "Library")) else None


def PackRoots():
    prefs = Preferences()
    roots = []
    if prefs:
        roots = [path for path in (prefs.pack_root, prefs.extra_pack_root) if path]
    if not roots:
        roots = list(DefaultPacks)
    return [bpy.path.abspath(root) for root in roots if os.path.isdir(bpy.path.abspath(root))]


def Client():
    prefs = Preferences()
    if prefs and prefs.client_root and os.path.isdir(prefs.client_root):
        return prefs.client_root
    return None


def RigFile():
    prefs = Preferences()
    if prefs and prefs.rig_file and os.path.isfile(bpy.path.abspath(prefs.rig_file)):
        return bpy.path.abspath(prefs.rig_file)
    artwork = Artwork()
    if artwork:
        return os.path.join(artwork, RigName)
    raise FileNotFoundError("Set the BPS Character Rig v4 file in the Bedform Trailer Kit preferences.")


def LibraryDirectory():
    prefs = Preferences()
    if prefs and prefs.library_directory and os.path.isdir(bpy.path.abspath(prefs.library_directory)):
        return bpy.path.abspath(prefs.library_directory)
    root = KitRoot()
    return os.path.join(root, "Library") if root else None


def LibraryFile():
    directory = LibraryDirectory()
    path = os.path.join(directory, "TrailerKit.blend") if directory else None
    return path if path and os.path.isfile(path) else None


def Cache():
    """A folder for textures extracted from the client."""
    try:
        return bpy.utils.extension_path_user(Package, path="client_textures", create=True)
    except (ValueError, TypeError, AttributeError):
        return os.path.join(tempfile.gettempdir(), "bedform_trailer_textures")


def DataFile(name):
    return os.path.join(Data, name)
