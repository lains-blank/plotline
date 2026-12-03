#!/usr/bin/env python3
"""Render Plotline's icons. Requires Pillow.

build/icon.png          app icon, 1024x1024
build/file-icon.ico     .plotline document icon for Windows
build/file-icon.icns    .plotline document icon for macOS
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

S = 2048  # draw at 2x, downsample for smooth edges
OUT = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
m = S * 40 // 1024
d.rounded_rectangle([m, m, S - m, S - m], radius=S * 200 // 1024, fill=(34, 38, 46, 255))
inner = S * 90 // 1024
for k in range(1, 8):  # grid
    v = m + k * (S - 2 * m) / 8
    d.line([(v, inner), (v, S - inner)], fill=(60, 66, 78, 255), width=S // 256)
    d.line([(inner, v), (S - inner, v)], fill=(60, 66, 78, 255), width=S // 256)
d.line([(S / 2, inner), (S / 2, S - inner)], fill=(150, 158, 170, 255), width=S // 128)  # axes
d.line([(inner, S / 2), (S - inner, S / 2)], fill=(150, 158, 170, 255), width=S // 128)


def curve(f, color):
    # stamp round dots densely along the path: smooth, even stroke edges
    x0, x1 = S * 140 / 1024, S - S * 140 / 1024
    r = S * 22 / 1024
    n = 4000
    for t in range(n + 1):
        x = x0 + t / n * (x1 - x0)
        y = f(t / n)
        d.ellipse([x - r, y - r, x + r, y + r], fill=color)


curve(lambda t: S / 2 - S * 300 / 1024 * math.sin(t * 2 * math.pi * 1.25), (110, 168, 255, 255))
curve(lambda t: S / 2 + S * 340 / 1024 - S * 680 / 1024 * t * t, (232, 96, 92, 255))
build = Path(__file__).resolve().parent.parent / 'build'
app = img.resize((OUT, OUT), Image.LANCZOS)
app.save(build / 'icon.png')
print(f'wrote {build / "icon.png"} ({OUT}x{OUT})')

# document icon: a white page with a folded corner, the app icon on it
doc = Image.new('RGBA', (S, S), (0, 0, 0, 0))
dd = ImageDraw.Draw(doc)
L, T, R, B = S * 0.16, S * 0.06, S * 0.84, S * 0.94
fold = S * 0.17
page = [(L, T), (R - fold, T), (R, T + fold), (R, B), (L, B)]
dd.polygon([(x + S * 0.008, y + S * 0.012) for x, y in page], fill=(0, 0, 0, 60))  # soft shadow
dd.polygon(page, fill=(250, 251, 253, 255), outline=(170, 176, 186, 255), width=S // 200)
dd.polygon([(R - fold, T), (R - fold, T + fold), (R, T + fold)], fill=(222, 226, 233, 255), outline=(170, 176, 186, 255), width=S // 200)
badge = int(S * 0.5)
doc.alpha_composite(img.resize((badge, badge), Image.LANCZOS), (int((L + R) / 2 - badge / 2), int(B - badge - S * 0.07)))
doc = doc.resize((OUT, OUT), Image.LANCZOS)
doc.save(build / 'file-icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
doc.save(build / 'file-icon.icns')
print(f'wrote {build / "file-icon.ico"} and {build / "file-icon.icns"}')
