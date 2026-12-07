"""Side-by-side of a reference crop and a border render of the same region."""
import sys
from PIL import Image
reference, render, out = sys.argv[1:4]
x0, y0, x1, y1 = (int(v) for v in sys.argv[4:8])
ref = Image.open(reference).convert("RGB").crop((x0, y0, x1, y1))
ren = Image.open(render).convert("RGBA")
bg = Image.new("RGBA", ren.size, (110, 140, 90, 255))
bg.alpha_composite(ren)
sheet = Image.new("RGB", (ref.width * 2 + 10, ref.height), (0, 0, 0))
sheet.paste(ref, (0, 0))
sheet.paste(bg.convert("RGB"), (ref.width + 10, 0))
sheet.save(out)
