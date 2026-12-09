#!/usr/bin/env python3
"""PIL assets for TrendLab: letter-mark icons, banner, editor sample photo."""
import os
from PIL import Image, ImageDraw, ImageFont

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site")
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
BG = (13, 15, 34)
ACC = (79, 70, 229)
ACC2 = (129, 140, 248)


def rounded(draw, xy, r, fill):
    draw.rounded_rectangle(xy, radius=r, fill=fill)


def icon(size, path):
    img = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(img)
    m = size * 0.08
    rounded(d, [m, m, size - m, size - m], size * 0.22, ACC)
    f = ImageFont.truetype(BOLD, int(size * 0.58))
    t = "T"
    bb = d.textbbox((0, 0), t, font=f)
    d.text(((size - (bb[2] - bb[0])) / 2 - bb[0], (size - (bb[3] - bb[1])) / 2 - bb[1]),
           t, font=f, fill=(255, 255, 255))
    img.save(path)


icon(192, os.path.join(SITE, "icon-192.png"))
icon(512, os.path.join(SITE, "icon-512.png"))
icon(180, os.path.join(SITE, "apple-touch-icon.png"))

# banner 1200x630
b = Image.new("RGB", (1200, 630), BG)
d = ImageDraw.Draw(b)
for i in range(630):
    c = tuple(int(BG[j] + (ACC[j] - BG[j]) * (i / 630) * 0.35) for j in range(3))
    d.line([(0, i), (1200, i)], fill=c)
f1 = ImageFont.truetype(BOLD, 110)
f2 = ImageFont.truetype(BOLD, 44)
d.text((70, 190), "TrendLab", font=f1, fill=(255, 255, 255))
d.text((74, 330), "Your face. Every trend.", font=f2, fill=ACC2)
# little puppet: stick figure with a big head
cx, cy = 950, 300
d.line([(cx, cy + 90), (cx, cy + 230)], fill=(255, 255, 255), width=26)
d.line([(cx, cy + 120), (cx - 110, cy + 40)], fill=(255, 255, 255), width=20)
d.line([(cx, cy + 120), (cx + 110, cy + 40)], fill=(255, 255, 255), width=20)
d.line([(cx, cy + 230), (cx - 80, cy + 360)], fill=(255, 255, 255), width=20)
d.line([(cx, cy + 230), (cx + 80, cy + 360)], fill=(255, 255, 255), width=20)
d.ellipse([cx - 85, cy - 85, cx + 85, cy + 85], fill=(255, 217, 160), outline=(255, 255, 255), width=8)
d.ellipse([cx - 32, cy - 20, cx - 14, cy - 2], fill=(17, 24, 39))
d.ellipse([cx + 14, cy - 20, cx + 32, cy - 2], fill=(17, 24, 39))
d.arc([cx - 34, cy + 8, cx + 34, cy + 56], 15, 165, fill=(17, 24, 39), width=7)
b.save(os.path.join(SITE, "banner.png"))

# editor sample photo: a colourful little scene
s = Image.new("RGB", (1200, 900), (30, 41, 82))
d = ImageDraw.Draw(s)
for i in range(900):
    t = i / 900
    col = (int(30 + 190 * t), int(41 + 90 * t), int(82 + 20 * t))
    d.line([(0, i), (1200, i)], fill=col)
d.ellipse([880, 90, 1060, 270], fill=(251, 191, 36))          # sun
d.polygon([(0, 900), (380, 480), (760, 900)], fill=(6, 78, 59))   # hill 1
d.polygon([(420, 900), (820, 540), (1200, 900)], fill=(4, 60, 46))  # hill 2
for x, y, r in [(180, 640, 46), (300, 700, 34), (1020, 660, 40), (920, 730, 28)]:
    d.ellipse([x - r, y - r, x + r, y + r], fill=(220, 38, 38))
    d.rectangle([x - 5, y + r - 6, x + 5, y + r + 42], fill=(92, 64, 51))
f3 = ImageFont.truetype(BOLD, 72)
txt = "TRENDLAB SAMPLE"
bb = d.textbbox((0, 0), txt, font=f3)
d.text(((1200 - (bb[2] - bb[0])) / 2, 380), txt, font=f3, fill=(255, 255, 255), stroke_width=3, stroke_fill=(0, 0, 0))
s.save(os.path.join(SITE, "sample.jpg"), quality=88)
print("assets written to", SITE)
