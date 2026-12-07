"""
The Trailer panel's scene settings. They hold no state of their own: each reads and
writes the scene's trailer sun, sky world, compositor or hidden ground, so the panel
always shows what will render.
"""

import math

import bpy
from bpy.props import FloatProperty, FloatVectorProperty

from . import scene_setup
from . import transparent_output

SunName = "Trailer sun"


def Sun():
    sun = bpy.data.objects.get(SunName)
    return sun if sun and sun.type == "LIGHT" else None


def WorldNode(scene, name):
    world = scene.world
    if world and world.node_tree:
        return world.node_tree.nodes.get(name)
    return None


def GetSunStrength(self):
    sun = Sun()
    return sun.data.energy if sun else 0.0


def SetSunStrength(self, value):
    sun = Sun()
    if sun:
        sun.data.energy = value


def GetSunColour(self):
    sun = Sun()
    return tuple(sun.data.color) if sun else (1.0, 1.0, 1.0)


def SetSunColour(self, value):
    sun = Sun()
    if sun:
        sun.data.color = value


def GetElevation(self):
    sun = Sun()
    return 90.0 - math.degrees(sun.rotation_euler.x) if sun else 0.0


def SetElevation(self, value):
    sun = Sun()
    if sun:
        sun.rotation_euler.x = math.radians(90.0 - value)


def GetRotation(self):
    sun = Sun()
    # The sun's z rotation is the preset rotation plus 180 degrees.
    return math.degrees(sun.rotation_euler.z) % 360.0 - 180.0 if sun else 0.0


def SetRotation(self, value):
    sun = Sun()
    if sun:
        sun.rotation_euler.z = math.radians(value) + math.pi


def GetSky(self):
    node = WorldNode(self.id_data, "Ambient")
    return node.inputs["Strength"].default_value if node else 0.0


def SetSky(self, value):
    node = WorldNode(self.id_data, "Ambient")
    if node:
        node.inputs["Strength"].default_value = value


def SkyColour(end):
    def Get(self):
        node = WorldNode(self.id_data, "Sky gradient")
        return tuple(node.inputs[end].default_value)[:3] if node else (1.0, 1.0, 1.0)

    def Set(self, value):
        node = WorldNode(self.id_data, "Sky gradient")
        if node:
            node.inputs[end].default_value = (*value, 1.0)

    return Get, Set


GetHorizon, SetHorizon = SkyColour("A")
GetZenith, SetZenith = SkyColour("B")


def Grade(key, fallback):
    def Get(self):
        return transparent_output.GradeValue(self.id_data, key, fallback)

    def Set(self, value):
        transparent_output.SetGrade(self.id_data, **{key: value})

    return Get, Set


def GetGround(self):
    return scene_setup.GroundColour()


def SetGround(self, value):
    material = bpy.data.materials.get(scene_setup.GroundMaterial)
    if material:
        material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*value, 1.0)


class BedformTrailerSettings(bpy.types.PropertyGroup):
    sun_strength: FloatProperty(name="Sun", description="Sun strength (W/m²); the key light", min=0.0,
                                soft_max=20.0, get=GetSunStrength, set=SetSunStrength)
    sun_colour: FloatVectorProperty(name="Sun colour", subtype="COLOR", size=3, min=0.0, max=1.0, get=GetSunColour,
                                    set=SetSunColour)
    sun_elevation: FloatProperty(name="Elevation", description="Sun height above the horizon, in degrees",
                                 min=-10.0, max=90.0, get=GetElevation, set=SetElevation)
    sun_rotation: FloatProperty(name="Rotation", description="Sun direction about the vertical, in degrees: 0 "
                                "lights from +Y (behind the default camera's subject), positive turns to -X",
                                min=-180.0, max=180.0, get=GetRotation, set=SetRotation)
    sky_strength: FloatProperty(name="Sky", description="Sky light strength; the fill in shade", min=0.0,
                                soft_max=5.0, get=GetSky, set=SetSky)
    horizon: FloatVectorProperty(name="Horizon", subtype="COLOR", size=3, min=0.0, max=1.0, get=GetHorizon,
                                 set=SetHorizon)
    zenith: FloatVectorProperty(name="Zenith", subtype="COLOR", size=3, min=0.0, max=1.0, get=GetZenith,
                                set=SetZenith)
    haze: FloatProperty(name="Haze", description="Share of haze at the haze distance; it lifts and cools "
                        "far subjects", min=0.0, max=1.0, get=Grade("haze", 0.0)[0], set=Grade("haze", 0.0)[1])
    haze_depth: FloatProperty(name="Haze distance", description="Distance in metres at which the haze reaches "
                              "its full share", min=1.0, soft_max=200.0, subtype="DISTANCE",
                              get=Grade("haze_depth", 50.0)[0], set=Grade("haze_depth", 50.0)[1])
    saturation: FloatProperty(name="Saturation", description="Colour saturation of the grade; 1 keeps the "
                              "textures' own", min=0.0, soft_max=2.0, get=Grade("saturation", 1.0)[0],
                              set=Grade("saturation", 1.0)[1])
    bloom: FloatProperty(name="Bloom", description="Glow around the brightest parts, such as flames", min=0.0,
                         soft_max=2.0, get=Grade("bloom", 0.9)[0], set=Grade("bloom", 0.9)[1])
    bloom_threshold: FloatProperty(name="Bloom threshold", description="Brightness above which parts glow",
                                   min=0.0, soft_max=10.0, get=Grade("bloom_threshold", 1.0)[0],
                                   set=Grade("bloom_threshold", 1.0)[1])
    shadow: FloatProperty(name="Shadows", description="Strength of the shadows cast onto the hidden floor",
                          min=0.0, max=1.0, get=Grade("shadow", 1.0)[0], set=Grade("shadow", 1.0)[1])
    ground: FloatVectorProperty(name="Ground", description="Colour of the hidden ground, which tints the light it "
                                "bounces onto the subjects", subtype="COLOR", size=3, min=0.0, max=1.0,
                                get=GetGround, set=SetGround)
