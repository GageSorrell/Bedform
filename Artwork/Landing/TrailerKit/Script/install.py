"""
Installs the Bedform Trailer Kit into Blender's preferences, or takes it out again.

Installing:
- adds a local extension repository, "Bedform", reading TrailerKit/Extension, and turns
  on its Bedform Trailer Kit add-on;
- registers TrailerKit/Library as the "Bedform Trailer Kit" asset library, appending;
- links the "Bedform Trailer Scene" app template (File › New) to TrailerKit/AppTemplate,
  with a directory junction on Windows and a symbolic link elsewhere.

Nothing is copied, so edits to the kit show up after Blender restarts. Run it from
Blender's Scripting workspace (Text › Run Script), or from a terminal:

    blender --background --python Artwork/Landing/TrailerKit/Script/install.py
    blender --background --python Artwork/Landing/TrailerKit/Script/install.py -- --uninstall
"""

import os
import subprocess
import sys

import addon_utils
import bpy

Kit = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Extension = os.path.join(Kit, "Extension")
Library = os.path.join(Kit, "Library")
# Blender imports an app template as a top-level module named after its folder, so the
# template must not share the extension's package name.
TemplateId = "bedform_trailer_scene"
Template = os.path.join(Kit, "AppTemplate", TemplateId)
RepoName = "Bedform"
RepoModule = "bedform"
AddonModule = "bl_ext." + RepoModule + ".bedform_trailer"
LibraryName = "Bedform Trailer Kit"


def Same(first, second):
    return os.path.normcase(os.path.realpath(first)) == os.path.normcase(os.path.realpath(second))


def TemplateLink():
    return os.path.join(bpy.utils.resource_path("USER"), "scripts", "startup", "bl_app_templates_user",
                        TemplateId)


def Repo():
    for repo in bpy.context.preferences.extensions.repos:
        if repo.module == RepoModule:
            return repo
    return None


def Install():
    preferences = bpy.context.preferences
    repo = Repo()
    if repo is None:
        repo = preferences.extensions.repos.new(name=RepoName, module=RepoModule, custom_directory=Extension,
                                                source="USER")
    elif not Same(repo.directory, Extension):
        raise RuntimeError("An extension repository named \"" + RepoModule + "\" already reads " + repo.directory)
    repo.enabled = True
    addon_utils.modules_refresh()
    addon_utils.enable(AddonModule, default_set=True, persistent=True, handle_error=None)
    if AddonModule not in preferences.addons:
        raise RuntimeError("Blender did not turn on " + AddonModule)
    library = sys.modules[AddonModule].EnsureLibrary()
    if library is None:
        raise RuntimeError("The kit's asset library folder is missing: " + Library)

    link = TemplateLink()
    os.makedirs(os.path.dirname(link), exist_ok=True)
    if os.path.lexists(link):
        if not Same(link, Template):
            raise RuntimeError(link + " already exists and is not this kit's app template")
    elif os.name == "nt":
        # A junction needs no administrator rights.
        subprocess.run([ "cmd", "/c", "mklink", "/J", link, Template ], check=True, capture_output=True)
    else:
        os.symlink(Template, link, target_is_directory=True)
    bpy.ops.wm.save_userpref()
    print("Installed:", AddonModule, "| asset library", library.name, "->", library.path, "| app template", link)


def Uninstall():
    preferences = bpy.context.preferences
    if AddonModule in preferences.addons:
        addon_utils.disable(AddonModule, default_set=True)
    libraries = preferences.filepaths.asset_libraries
    for library in list(libraries):
        if library.path and os.path.isdir(library.path) and Same(library.path, Library):
            libraries.remove(library)
    repo = Repo()
    if repo is not None and Same(repo.directory, Extension):
        preferences.extensions.repos.remove(repo)
    link = TemplateLink()
    if os.path.lexists(link) and Same(link, Template):
        # Removes the link itself, never the kit's files it points at.
        if os.path.islink(link):
            os.unlink(link)
        else:
            os.rmdir(link)
    bpy.ops.wm.save_userpref()
    print("Uninstalled the Bedform Trailer Kit; its files in", Kit, "are untouched.")


arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if "--uninstall" in arguments:
    Uninstall()
else:
    Install()
