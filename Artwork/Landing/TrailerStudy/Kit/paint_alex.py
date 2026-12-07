"""
Paints Trails & Tales Alex over the pack's Alex: a plum jacket with a red sash and bare
arms. Her pauldrons and chestplate are separate boxes (see gear.py); the arms are skin
below them.
"""
import sys
from PIL import Image

source, target = sys.argv[1], sys.argv[2]
im = Image.open(source).convert("RGBA")

Skin = (0xf2, 0xda, 0xba, 255)
SkinShade = (0xe0, 0xc4, 0xa2, 255)
Jacket = (0x3a, 0x2a, 0x40, 255)
JacketDark = (0x2a, 0x1f, 0x33, 255)
JacketLight = (0x4c, 0x3a, 0x56, 255)
Red = (0xc4, 0x2a, 0x31, 255)
RedDark = (0x93, 0x1f, 0x27, 255)
Navy = (0x2a, 0x20, 0x36, 255)
Pants = (0x36, 0x28, 0x46, 255)
PantsLight = (0x4a, 0x39, 0x5e, 255)
Boot = (0x1e, 0x19, 0x2b, 255)
BootLight = (0x2a, 0x23, 0x3a, 255)


def fill(x0, y0, x1, y1, colour):
    for y in range(y0, y1):
        for x in range(x0, x1):
            im.putpixel((x, y), colour)


def column(x0, y0, w, rows):
    """Paints rows of a limb face top to bottom: rows is a list of colours or callables."""
    for index, colour in enumerate(rows):
        for x in range(x0, x0 + w):
            value = colour(x - x0, index) if callable(colour) else colour
            im.putpixel((x, y0 + index), value)


def checker(offset):
    return lambda x, y: Red if (x + y + offset) % 2 == 0 else Navy


# Torso: front (20,20) 8x12, sides (16,20) and (28,20) 4x12, back (32,20) 8x12, top/bottom.
fill(16, 20, 40, 32, Jacket)
fill(20, 16, 36, 20, Jacket)
front = [
    "JJssssJJ",
    "JJsSSsJJ",
    "JLrrrrLJ",
    "JLrRrrLJ",
    "JLrrrRLJ",
    "JLrrrrLJ",
    "JLrRrrLJ",
    "JLJJJrrJ",
    "JLJJJrRJ",
    "JLJJJrrJ",
    "JJJJJJJJ",
    "DDDDDDDD"
]
palette = {
    "C": Navy,
    "D": JacketDark,
    "J": Jacket,
    "L": JacketLight,
    "R": RedDark,
    "S": SkinShade,
    "c": Red,
    "r": Red,
    "s": Skin
}
for y, row in enumerate(front):
    for x, key in enumerate(row):
        im.putpixel((20 + x, 20 + y), palette[key])
# Back: plain jacket with a darker hem.
fill(32, 30, 40, 31, Jacket)
fill(32, 31, 40, 32, JacketDark)
# Sides: plain jacket with the darker hem.
for x0 in (16, 28):
    fill(x0, 31, x0 + 4, 32, JacketDark)


def sleeve(x0, y0, width):
    # Slim arm layout from (x0, y0): top, bottom 4 tall; sides 12 tall. Bare skin: the
    # pauldron covers the upper arm.
    fill(x0 + 4, y0, x0 + 4 + 2 * width, y0 + 4, Skin)
    faces = [(x0, 4), (x0 + 4, width), (x0 + 4 + width, 4), (x0 + 8 + width, width)]
    for face_x, face_w in faces:
        column(face_x, y0 + 4, face_w, [Skin] * 11 + [SkinShade])


sleeve(40, 16, 3)   # right arm
sleeve(32, 48, 3)   # left arm


def leg(x0, y0):
    fill(x0 + 4, y0, x0 + 8, y0 + 4, Pants)
    fill(x0 + 8, y0, x0 + 12, y0 + 4, Boot)
    for face in range(4):
        rows = [Pants] * 10 + [BootLight, Boot]
        column(x0 + face * 4, y0 + 4, 4, rows)
    # A lighter knee patch on the outer side and front.
    fill(x0 + 1, y0 + 8, x0 + 3, y0 + 10, PantsLight)
    fill(x0 + 5, y0 + 8, x0 + 7, y0 + 10, PantsLight)


leg(0, 16)    # right leg
leg(16, 48)   # left leg

# Clear every overlay layer except the hat.
for box in ((16, 32, 40, 48), (40, 32, 56, 48), (0, 32, 16, 48), (0, 48, 16, 64), (48, 48, 64, 64)):
    fill(*box, (0, 0, 0, 0))


def overlay(source_box, target_origin, keep_skin=False):
    """Copies clothing from a base-layer region onto its outer-layer region.

    The game draws the outer layer as a shell 0.25 px proud of each face (0.5 px for the
    hat), so clothes worn there read thicker, as the trailer's outfit does. Bare skin
    stays on the base layer only.
    """
    x0, y0, x1, y1 = source_box
    tx, ty = target_origin
    for y in range(y0, y1):
        for x in range(x0, x1):
            colour = im.getpixel((x, y))
            if colour[3] == 0 or (not keep_skin and colour in (Skin, SkinShade)):
                continue
            im.putpixel((tx + x - x0, ty + y - y0), colour)


overlay((0, 16, 16, 32), (0, 32))     # right leg -> right pants
overlay((16, 48, 32, 64), (0, 48))    # left leg -> left pants
overlay((16, 16, 40, 32), (16, 32))   # body -> jacket
overlay((40, 16, 56, 32), (40, 32))   # right arm -> right sleeve
overlay((32, 48, 48, 64), (48, 48))   # left arm -> left sleeve

im.save(target)
print("saved", target)
