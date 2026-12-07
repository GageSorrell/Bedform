"""Blends a transparent render over a reference still, and builds side-by-side sheets."""
import sys
from PIL import Image, ImageEnhance

mode, reference, render, out = sys.argv[1:5]
ref = Image.open(reference).convert("RGBA")
ren = Image.open(render).convert("RGBA").resize(ref.size, Image.LANCZOS)
if mode == "ghost":
    faded = ImageEnhance.Brightness(ref.convert("RGB")).enhance(0.55).convert("RGBA")
    alpha = ren.split()[3].point(lambda a: int(a * 0.72))
    ren.putalpha(alpha)
    faded.alpha_composite(ren)
    faded.convert("RGB").save(out)
elif mode == "side":
    backdrop = Image.new("RGBA", ref.size, (128, 128, 128, 255))
    backdrop.alpha_composite(ren)
    sheet = Image.new("RGB", (ref.width * 2 + 16, ref.height), (20, 20, 20))
    sheet.paste(ref.convert("RGB"), (0, 0))
    sheet.paste(backdrop.convert("RGB"), (ref.width + 16, 0))
    sheet.save(out)
