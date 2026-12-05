"""Gera build/icon.png e build/icon.ico (coral + brilho azul-marinho)."""
import math
from pathlib import Path
from PIL import Image, ImageDraw

CORAL = (244, 63, 94, 255)
NAVY = (15, 23, 42, 255)
SS = 4            # supersampling
SIZE = 1024 * SS


def sparkle(cx, cy, radius, p=0.62, steps=720):
    """Estrela de 4 pontas com lados côncavos (superelipse |x|^p + |y|^p = 1)."""
    pts = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        c, s = math.cos(t), math.sin(t)
        x = math.copysign(abs(c) ** (2 / p), c)
        y = math.copysign(abs(s) ** (2 / p), s)
        pts.append((cx + x * radius, cy + y * radius))
    return pts


img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

margin = int(SIZE * 0.06)
d.rounded_rectangle((margin, margin, SIZE - margin, SIZE - margin), radius=int(SIZE * 0.22), fill=CORAL)

d.polygon(sparkle(SIZE * 0.46, SIZE * 0.56, SIZE * 0.31), fill=NAVY)
d.polygon(sparkle(SIZE * 0.73, SIZE * 0.27, SIZE * 0.14), fill=NAVY)
d.polygon(sparkle(SIZE * 0.78, SIZE * 0.70, SIZE * 0.075), fill=NAVY)

img = img.resize((1024, 1024), Image.LANCZOS)
out = Path(__file__).parent
img.save(out / "icon.png")
img.save(out / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ok")
