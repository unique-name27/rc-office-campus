"""Compress the baked lightmaps for the web: out/lm-*.png (8-bit, from bake.py) -> .webp (and .avif for comparison).

usage: python -I prototypes/baked-light/pack_images.py [quality]
"""
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
q = int(sys.argv[1]) if len(sys.argv) > 1 else 88
for n in ('lm-floor', 'lm-atlas'):
    im = Image.open(os.path.join(OUT, n + '.png')).convert('RGB')
    im.save(os.path.join(OUT, n + '.webp'), 'WEBP', quality=q, method=6)
    im.save(os.path.join(OUT, n + '.avif'), 'AVIF', quality=q - 23)
    sz = {e: os.path.getsize(os.path.join(OUT, n + '.' + e)) // 1024 for e in ('png', 'webp', 'avif')}
    print(n, im.size, ', '.join(f'{e} {v} KB' for e, v in sz.items()))
