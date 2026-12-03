#!/usr/bin/env python3
"""Render Plotline's app icon (build/icon.png, 1024x1024). Requires Pillow."""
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
out = Path(__file__).resolve().parent.parent / 'build' / 'icon.png'
img.resize((OUT, OUT), Image.LANCZOS).save(out)
print(f'wrote {out} ({OUT}x{OUT})')
