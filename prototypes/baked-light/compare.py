"""Side-by-side before/after sheet from the bench screenshots: shots/compare.jpg (left: realtime Studio, right: baked).

usage: python -I prototypes/baked-light/compare.py
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(HERE, 'shots')
VIEWS = ['overview', 'north-windows', 'morning-sun', 'car-eye']
W, H, G, T = 800, 512, 8, 30
try: font = ImageFont.truetype('segoeui.ttf', 20)
except OSError: font = ImageFont.load_default()
sheet = Image.new('RGB', (2 * W + 3 * G, T + len(VIEWS) * (H + G) + G), '#F4F2EE')
d = ImageDraw.Draw(sheet)
d.text((G + 6, 4), 'Realtime (Studio today): sun + shadow map + GTAO', fill='#1D2023', font=font)
d.text((2 * G + W + 6, 4), 'Baked in Blender: lightmaps, no shadow map, no GTAO', fill='#1D2023', font=font)
for r, v in enumerate(VIEWS):
    for c, mode in enumerate(['realtime', 'baked']):
        im = Image.open(os.path.join(S, f'{v}-{mode}.png')).convert('RGB').resize((W, H), Image.LANCZOS)
        sheet.paste(im, (G + c * (W + G), T + r * (H + G)))
sheet.save(os.path.join(S, 'compare.jpg'), quality=88)
print('wrote shots/compare.jpg', sheet.size)
