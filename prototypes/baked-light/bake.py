"""Bake lightmaps for one floor of the RC office sample campus (prototype, not used by the game yet).

usage (GPU only: Cycles on OptiX; the script refuses to run on the CPU):
  blender -b --factory-startup -t 4 --python prototypes/baked-light/bake.py -- \\
      prototypes/baked-light/out/layout-B1-1.json prototypes/baked-light/out \\
      [--atlas 1024] [--floor 1024] [--samples 64] [--power 20] [--sun 2.8] [--sky 0.55]
  --no-bake    build geometry + lightmap UVs and export the GLB only (no Cycles)
  --reencode   re-encode the saved float lightmaps (lm-*.exr) into PNGs, no Cycles
  --blend      also save the scene as bake.blend (for a look in Blender)

What it does
  * builds the floor's static geometry from the layout JSON the way the game's Studio style draws it
    (src/js/game-2c-hd.js: walls with real window openings, cores, desks, partitions, big furniture)
  * gives every baked face its own rectangle in one lightmap atlas (own shelf packer: pixel-snapped, padded),
    and the floor a separate top-down lightmap
  * lights it like a real interior: sun + sky through the windows, a grid of soft ceiling panels, a white ceiling
    that exists only for the bake (the game has no ceiling, so it is not exported), 4 diffuse bounces
  * bakes Cycles' DIFFUSE light (direct + indirect, no color) = irradiance / pi, into float images
  * writes lm-floor.png / lm-atlas.png (8-bit sRGB of light/K, dithered), lm-*.exr (raw float),
    floor.glb (+ floor-draco.glb) with TEXCOORD_1 = lightmap UVs and COLOR_0 = per-piece tint, and bake.json
Coordinates: the game is Y-up (x east, z south); Blender is Z-up. game (x, y, z) -> Blender (x, -z, y); glTF export
maps it back.
"""
import bpy, sys, os, json, math, time, struct, zlib
import numpy as np
from mathutils import Vector

T0 = time.time()
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pos = [a for a in argv if not a.startswith('--')]
def opt(name, d):
    if name in argv:
        i = argv.index(name)
        return type(d)(argv[i + 1])
    return d
LAYOUT_PATH = os.path.abspath(pos[0])
OUT = os.path.abspath(pos[1] if len(pos) > 1 else os.path.dirname(LAYOUT_PATH))
ATLAS = opt('--atlas', 1024)
FLOOR_RES = opt('--floor', 1024)
SAMPLES = opt('--samples', 64)
POWER = opt('--power', 20.0)     # W per ceiling panel
SUN = opt('--sun', 2.8)          # W/m2, same number as the game's Studio sun intensity
SKY = opt('--sky', 0.55)         # world radiance
PAD = opt('--pad', 3)            # px around every atlas rectangle (bake margin fills it)
SUN_ELEV = opt('--sun-elev', -1.0)  # degrees above the horizon; keeps the game's compass direction (default: the game's own sun)
NO_BAKE = '--no-bake' in argv
REENCODE = '--reencode' in argv
os.makedirs(OUT, exist_ok=True)
L = json.load(open(LAYOUT_PATH, encoding='utf-8'))
H = L.get('H', 3.0)
W, D = L['w'], L['d']
APRON = 3.0                      # ground beyond the outer walls (the game's ground is W+6 x D+6)
GW, GD = W + 2 * APRON, D + 2 * APRON
log = lambda *a: print('[bake %5.1fs]' % (time.time() - T0), *a, flush=True)


# ---------------------------------------------------------------- materials (Studio colors, game-2c-hd.js) ----------
def srgb2lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def hexlin(h):
    return tuple(float(v) for v in srgb2lin(np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)))

# name: (sRGB base color, roughness, metalness). The viewer keeps its own copy of the finishes (textures, env).
MATS = {
    'wallWhite': ('#E9E6E0', .92, 0), 'spandrel': ('#D9D6D0', .8, 0), 'core': ('#D8D4CC', .85, 0), 'coreTop': ('#9E9A93', .8, 0),
    'felt': ('#AEB4AC', .97, 0), 'team': ('#FFFFFF', .97, 0), 'birch': ('#D9C6A5', .42, 0), 'laminate': ('#E9E6DF', .45, 0),
    'white': ('#E8E6E0', .55, 0), 'offwhite': ('#E6E3DC', .6, 0), 'steel': ('#AEB3B8', .28, .95), 'darkMetal': ('#2A2D31', .45, .6),
    'rackFace': ('#16181B', .5, .4), 'oak': ('#D8C3A8', .5, 0), 'sofa': ('#5A6470', .9, 0), 'fridge': ('#D5D8DB', .3, .2),
    'counterTop': ('#2B3833', .3, 0), 'cabinet': ('#E9E6DF', .45, 0),
    # details (not lightmapped: lit from the floor lightmap below them in the viewer)
    'baseboard': ('#5F6266', .6, 0), 'alu': ('#B9BEC4', .3, .9), 'aluDark': ('#43474D', .35, .7), 'graphite': ('#3A3E44', .45, .6),
    'monitor': ('#1C1E21', .4, .3), 'pot': ('#E6E3DC', .6, 0), 'plant': ('#3D7B47', .7, 0),
    # glass (viewer only; not in the bake, so sun and sky pass straight through)
    'glass': ('#CFE3EC', .04, 0),
    # bake only
    'ceiling': ('#F2F0EC', .9, 0),
}
# floor finishes: the viewer draws them with the game's canvas textures; the bake only needs their average albedo
CONCRETE = '#C4BEB4'   # '#E9E3D9' x the concrete texture's mid tone
AREA_ALBEDO = {'lobby': '#D2CEC6', 'tile': '#E4E2DC', 'wood': '#9C8063', 'esd': '#6F8597', 'carpet': '#A29E97'}


# ---------------------------------------------------------------- geometry buckets ----------------------------------
class Bucket:
    """one exported mesh object; faces are polygons with per-corner face-local coords (ua, va) in meters"""
    def __init__(self, name, kind):
        self.name, self.kind = name, kind            # kind: 'atlas' | 'floor' | 'detail' | 'glass' | 'bakeonly'
        self.verts, self.faces, self.fmat, self.fuv0, self.fcol, self.flocal, self.fcap = [], [], [], [], [], [], []
        self.mats = []
    def mat(self, name):
        if name not in self.mats: self.mats.append(name)
        return self.mats.index(name)
    def poly(self, pts, local, mat, tint=None, cap=False):
        if self.kind in ('atlas', 'detail') and sealed(pts): return
        i0 = len(self.verts)
        self.verts.extend((p[0], -p[2], p[1]) for p in pts)          # game -> Blender
        self.faces.append(list(range(i0, i0 + len(pts))))
        self.fmat.append(self.mat(mat)); self.fuv0.append(local); self.flocal.append(local)
        self.fcol.append(hexlin(tint) if tint else (1.0, 1.0, 1.0)); self.fcap.append(cap)

B = {k: Bucket(k, k) for k in ('atlas', 'detail', 'glass', 'bakeonly')}
SOLID = [r for r in L['rooms'] if r['solid'] and r['type'] != 'open']
def sealed(pts):
    """a face entirely inside a solid core (walls of restrooms, storage...) can never be seen: no atlas space for it"""
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts); cz = sum(p[2] for p in pts) / len(pts)
    if cy > H - .01: return False
    for r in SOLID:
        hx, hz = r['w'] / 2, r['d'] / 2
        if abs(cx - r['x']) < hx - .02 and abs(cz - r['z']) < hz - .02 and all(abs(p[0] - r['x']) <= hx + .01 and abs(p[2] - r['z']) <= hz + .01 for p in pts):
            return True
    return False
MAXSEG = 6.0   # long faces are split so the atlas packs well

BOX_FACES = [  # normal, u axis, v axis (u x v = normal), size index along u, along v
    ((1, 0, 0), (0, 0, -1), (0, 1, 0), 2, 1), ((-1, 0, 0), (0, 0, 1), (0, 1, 0), 2, 1),
    ((0, 1, 0), (1, 0, 0), (0, 0, -1), 0, 2), ((0, -1, 0), (1, 0, 0), (0, 0, 1), 0, 2),
    ((0, 0, 1), (1, 0, 0), (0, 1, 0), 0, 1), ((0, 0, -1), (-1, 0, 0), (0, 1, 0), 0, 1)]

def box(bk, cx, cy, cz, sx, sy, sz, a, mat, tint=None, bottom=None):
    """axis box centered at (cx, cy, cz), size (sx, sy, sz) in its own frame, turned a about +Y (three.js sense).
    bottom: True keeps the underside, False drops it, None drops it only when the box rests on the floor"""
    if sx <= 1e-4 or sy <= 1e-4 or sz <= 1e-4: return
    b = B[bk]; c, s = math.cos(a), math.sin(a); size = (sx, sy, sz)
    def wp(lx, ly, lz): return (cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c)
    for n, u, v, iu, iv in BOX_FACES:
        if n[1] < 0 and (bottom is False or (bottom is None and cy - sy / 2 < 0.003)): continue   # resting on the floor
        if n[1] > 0 and cy + sy / 2 > H + 0.03: continue
        ul, vl = size[iu], size[iv]
        fc = (n[0] * sx / 2, n[1] * sy / 2, n[2] * sz / 2)
        cap = n[1] > 0 and cy + sy / 2 >= H - 0.005      # top at ceiling height: hidden in a real building
        k = max(1, math.ceil(ul / MAXSEG)) if bk == 'atlas' and not cap else 1
        for i in range(k):
            ua0, ua1 = -ul / 2 + ul * i / k, -ul / 2 + ul * (i + 1) / k
            loc = [(ua0, -vl / 2), (ua1, -vl / 2), (ua1, vl / 2), (ua0, vl / 2)]
            pts = [wp(fc[0] + u[0] * p + v[0] * q, fc[1] + u[1] * p + v[1] * q, fc[2] + u[2] * p + v[2] * q) for p, q in loc]
            b.poly(pts, loc, mat, tint, cap)

def prism(bk, cx, cy, cz, r, h, mat, n=16, tint=None, bottom=None):
    """n-sided upright cylinder (round tables, pots, legs): caps are n-gons, sides are quads"""
    b = B[bk]; ang = [2 * math.pi * (i + .5) / n for i in range(n)]
    ring = lambda y: [(cx + r * math.cos(t), y, cz + r * math.sin(t)) for t in ang]
    top, bot = ring(cy + h / 2), ring(cy - h / 2)
    # top face: counter-clockwise seen from above (+Y): in x/z that is clockwise order of increasing angle reversed
    b.poly(list(reversed(top)), [(r * math.cos(t), r * math.sin(t)) for t in reversed(ang)], mat, tint, cy + h / 2 >= H - .005)
    if not (bottom is False or (bottom is None and cy - h / 2 < .003)):
        b.poly(bot, [(r * math.cos(t), r * math.sin(t)) for t in ang], mat, tint)
    side = 2 * r * math.sin(math.pi / n)
    for i in range(n):
        j = (i + 1) % n
        b.poly([bot[j], bot[i], top[i], top[j]], [(0, 0), (side, 0), (side, h), (0, h)], mat, tint)

def loc(it, lx, lz):
    c, s = math.cos(it['a']), math.sin(it['a'])
    return it['x'] + lx * c + lz * s, it['z'] - lx * s + lz * c

def put(bk, it, lx, y, lz, w, h, d, mat, tint=None, bottom=None):
    x, z = loc(it, lx, lz); box(bk, x, y, z, w, h, d, it['a'], mat, tint, bottom)

def mixh(a, b, t):
    pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]; pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return '#' + ''.join('%02X' % round(x + (y - x) * t) for x, y in zip(pa, pb))


# ---------------------------------------------------------------- the floor, as Studio draws it ---------------------
def build():
    # walls (game-2c-hd.js buildWalls)
    for w in L['walls']:
        x1, z1, x2, z2 = w['x1'], w['z1'], w['x2'], w['z2']; Lw = math.hypot(x2 - x1, z2 - z1)
        if Lw < .02: continue
        a = math.atan2(-(z2 - z1), x2 - x1); it = {'x': (x1 + x2) / 2, 'z': (z1 + z2) / 2, 'a': a}; k = w['kind'] or 'int'
        t = w['t'] if w.get('t', 0) > 0 else {'ext': .3, 'part': .06, 'glass': .05}.get(k, .15)
        h = w['h'] if w.get('h', 0) > 0 else {'part': 1.3, 'glass': 2.7}.get(k, H)
        if k == 'ext':   # curtain wall: spandrel, a real daylight opening split by mullions, a head band
            put('atlas', it, 0, .45, 0, Lw + t, .9, t, 'spandrel')
            put('atlas', it, 0, (H + 2.75) / 2, 0, Lw + t, H - 2.75, t, 'spandrel', bottom=True)
            put('glass', it, 0, 1.825, 0, Lw, 1.85, .02, 'glass', bottom=True)
            n = max(1, round(Lw / 1.5))
            for i in range(n + 1): put('detail', it, -Lw / 2 + Lw * i / n, 1.825, 0, .06, 1.85, t * .9, 'aluDark', bottom=False)
            put('detail', it, 0, .91, 0, Lw, .04, t + .06, 'alu', bottom=True)
        elif k == 'glass':
            put('glass', it, 0, h / 2, 0, Lw, h, .02, 'glass')
            put('detail', it, 0, .03, 0, Lw, .06, .07, 'alu'); put('detail', it, 0, h - .03, 0, Lw, .06, .07, 'alu', bottom=True)
            n = max(1, round(Lw / 1.2))
            for i in range(n + 1): put('detail', it, -Lw / 2 + Lw * i / n, h / 2, 0, .045, h, .06, 'alu')
        elif k == 'part':
            put('atlas', it, 0, h / 2, 0, Lw, h, t, 'felt'); put('detail', it, 0, h + .01, 0, Lw, .02, t + .02, 'alu', bottom=True)
        else:
            put('atlas', it, 0, h / 2, 0, Lw + t * .98, h, t, 'wallWhite'); put('detail', it, 0, .04, 0, Lw + t, .08, t + .02, 'baseboard')
    # columns are drawn as four short walls around a hollow: close the hollow at the top (else it bakes black)
    shorts = [((w['x1'] + w['x2']) / 2, (w['z1'] + w['z2']) / 2) for w in L['walls'] if (w['kind'] or 'int') == 'int' and math.hypot(w['x2'] - w['x1'], w['z2'] - w['z1']) < .5]
    used = set()
    for i, (x, z) in enumerate(shorts):
        if i in used: continue
        grp = [j for j, (x2, z2) in enumerate(shorts) if j not in used and abs(x2 - x) < .5 and abs(z2 - z) < .5]
        if len(grp) == 4:
            used.update(grp); cx = sum(shorts[j][0] for j in grp) / 4; cz = sum(shorts[j][1] for j in grp) / 4
            B['atlas'].poly([(cx - .23, H, cz + .23), (cx + .23, H, cz + .23), (cx + .23, H, cz - .23), (cx - .23, H, cz - .23)],
                            [(-.23, -.23), (.23, -.23), (.23, .23), (-.23, .23)], 'wallWhite', None, True)
    # solid cores (HD cores): a body and a darker top
    for r in L['rooms']:
        if r['solid'] and r['w'] > 0 and r['d'] > 0 and r['type'] != 'open':
            box('atlas', r['x'], H / 2, r['z'], r['w'], H, r['d'], 0, 'core', '#BCC1C6' if r['type'] == 'elevator' else None)
    # furniture (HD buildItems, boxes standing in for the Kenney and Blender models)
    for it in L['items']:
        t, q = it['t'], it
        w, d, h, y0 = q['w'], q['d'], q['h'], q.get('y', 0)
        if t == 'rtable':
            put('atlas', it, 0, h - .02, 0, w, .04, d, 'laminate', bottom=True)
            for sx in (-1, 1): put('detail', it, sx * (w / 2 - .3), (h - .04) / 2, 0, .06, h - .04, max(.1, d * .7), 'steel')
        elif t == 'table':
            prism('atlas', it['x'], h - .02, it['z'], w / 2, .04, 'white', 20, bottom=True)
            prism('detail', it['x'], (h - .04) / 2, it['z'], .05, h - .04, 'steel', 10)
            prism('detail', it['x'], .012, it['z'], min(.6, w * .5) / 2, .024, 'steel', 16)
        elif t == 'cabinet':
            put('atlas', it, 0, h / 2, 0, w, h, d, 'offwhite'); put('atlas', it, 0, h + .01, 0, w + .02, .02, d + .02, 'laminate', bottom=False)
        elif t == 'rack':
            put('atlas', it, 0, h / 2, 0, w, h, d, 'rackFace')
        elif t == 'reception':
            put('atlas', it, 0, h / 2, 0, w, h, d, 'white'); put('atlas', it, 0, h + .02, 0, w + .06, .04, d + .06, 'oak', bottom=False)
            x, z = loc(it, w / 2 + 1.1, 0); prism('atlas', x, .5, z, .21, 1, 'white', 16)
        elif t == 'sofa':
            put('atlas', it, 0, .22, 0, w, .44, d, 'sofa'); put('atlas', it, 0, .6, d / 2 - .1, w, .4, .2, 'sofa', bottom=False)
            for sx in (-1, 1): put('atlas', it, sx * (w / 2 - .1), .32, 0, .2, .2, d, 'sofa', bottom=False)
        elif t == 'fridge':
            put('atlas', it, 0, h / 2, 0, w, h, d, 'fridge')
        elif t == 'counter':
            put('atlas', it, 0, .475, 0, w, .95, d, 'cabinet'); put('atlas', it, 0, .97, 0, w + .02, .05, d + .04, 'counterTop', bottom=False)
        elif t == 'coffee':
            put('detail', it, 0, y0 + .275, 0, .45, .55, .4, 'monitor')
        elif t == 'screen':
            put('detail', it, 0, y0 + h / 2, 0, w, h, .05, 'monitor', bottom=False)
        elif t == 'elevdoor':
            for sx in (-1, 1): put('atlas', it, sx * w / 4, h / 2, 0, w / 2 - .02, h, .06, 'steel')
            put('atlas', it, 0, h + .08, 0, w + .24, .16, .1, 'darkMetal', bottom=False)
        elif t == 'plant':
            prism('detail', it['x'], .19, it['z'], .2, .38, 'pot', 12)
            box('detail', it['x'], .72, it['z'], .6, .62, .6, .4, 'plant', bottom=False)
        elif t == 'panel':
            put('atlas', it, 0, h / 2, 0, w, h, max(.03, d), 'felt', mixh('#FFFFFF', it['c'], .25) if it.get('c') else None)
        elif t in ('whiteboard',):
            put('atlas', it, 0, (y0 or .9) + h / 2, 0, w, h, .03, 'white', bottom=False)
        elif t == 'booth':
            put('glass', it, 0, h / 2, 0, w, h, d, 'glass')
    # desks (HD buildDesks): birch top, graphite end frames, a team-tinted privacy screen on benches, monitors
    for dk in L['desks']:
        if dk['arr'] in ('hot', 'lab'): continue
        w, dd = dk['w'], dk['dd']; it = {'x': dk['x'], 'z': dk['z'], 'a': dk['a']}
        put('atlas', it, 0, .76, 0, w, .03, dd, 'birch', bottom=True)
        for sx in (-1, 1):
            put('detail', it, sx * (w / 2 - .04), .37, 0, .05, .74, dd - .1, 'graphite')
            put('detail', it, sx * (w / 2 - .04), .015, 0, .07, .03, dd - .04, 'graphite')
        if dk['arr'] == 'bench':
            put('atlas', it, 0, .775 + .19, -(dd / 2 - .0125), w - .02, .38, .025, 'team',
                mixh('#B4B8B2', dk['team'], .5) if dk['sit'] and dk['team'] else '#B4B8B2', bottom=False)
        if dk['sit'] and dk['mon']:
            put('detail', it, 0, .775 + .27, -(dd / 2 - .2), .52, .31, .025, 'monitor', bottom=False)
            put('detail', it, 0, .775 + .06, -(dd / 2 - .16), .05, .12, .05, 'monitor', bottom=False)
    # bake only: the ceiling the game never draws
    box('bakeonly', 0, H + .1, 0, W + .6, .2, D + .6, 0, 'ceiling', bottom=True)


# ---------------------------------------------------------------- atlas packing -------------------------------------
def pack(rects, S, pad):
    """shelf-pack rectangles (w, h in meters) into an S x S atlas at the highest uniform texel density that fits"""
    def attempt(dens):
        dims = []
        for (w, h) in rects:
            pw, ph = max(1, math.ceil(w * dens)), max(1, math.ceil(h * dens))
            rot = ph > pw
            dims.append((ph, pw, rot) if rot else (pw, ph, rot))
        order = sorted(range(len(rects)), key=lambda i: (-dims[i][1], -dims[i][0]))
        x = y = shelf = 0; out = [None] * len(rects)
        for i in order:
            pw, ph, rot = dims[i]; w2, h2 = pw + 2 * pad, ph + 2 * pad
            if w2 > S: return None
            if x + w2 > S: x, y, shelf = 0, y + shelf, 0
            if y + h2 > S: return None
            out[i] = (x + pad, y + pad, pw, ph, rot); x += w2; shelf = max(shelf, h2)
        return out
    lo, hi, best = 1.0, 2000.0, None
    for _ in range(28):
        mid = (lo + hi) / 2; r = attempt(mid)
        if r: lo, best = mid, (mid, r)
        else: hi = mid
    return best

CAP_BLOCK = 8  # px: one constant patch shared by every face that sits at ceiling height (wall and core tops)

def lightmap_uvs():
    b = B['atlas']; S = ATLAS
    idx = [i for i in range(len(b.faces)) if not b.fcap[i]]
    rects = []
    for i in idx:
        us = [p[0] for p in b.flocal[i]]; vs = [p[1] for p in b.flocal[i]]
        rects.append((max(us) - min(us), max(vs) - min(vs)))
    rects.append((1e-3, 1e-3))   # placeholder: the cap block, sized below
    dens, placed = pack(rects[:-1] + [(CAP_BLOCK / 50.0, CAP_BLOCK / 50.0)], S, PAD)
    # (the cap block's meter size only matters for packing; it becomes a CAP_BLOCK px square at any density)
    uv1 = [None] * len(b.faces)
    for k, i in enumerate(idx):
        x, y, pw, ph, rot = placed[k]
        us = [p[0] for p in b.flocal[i]]; vs = [p[1] for p in b.flocal[i]]
        u0, v0, wu, wv = min(us), min(vs), max(1e-9, max(us) - min(us)), max(1e-9, max(vs) - min(vs))
        corners = []
        for (u, v) in b.flocal[i]:
            s, t = (u - u0) / wu, (v - v0) / wv
            if rot: s, t = t, s
            corners.append(((x + s * pw) / S, (y + t * ph) / S))
        uv1[i] = corners
    cx, cy, cw, ch, _ = placed[-1]
    capuv = ((cx + cw / 2) / S, (cy + ch / 2) / S)
    for i in range(len(b.faces)):
        if b.fcap[i]: uv1[i] = [capuv] * len(b.faces[i])
    used = sum((p[2] + 2 * PAD) * (p[3] + 2 * PAD) for p in placed) / (S * S)
    return uv1, dens, (cx, cy, cw, ch), used, [p[:4] for p in placed[:-1]]


# ---------------------------------------------------------------- Blender objects -----------------------------------
def add_target(m, img):
    nt = m.node_tree
    if img is None or nt.nodes.get('bake_target'): return m
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; tn.name = 'bake_target'
    for n in nt.nodes: n.select = False
    tn.select = True; nt.nodes.active = tn
    return m

def material(name, target_img=None, albedo_img=None):
    hexc, rough, metal = MATS[name] if name in MATS else (CONCRETE, .55, 0)
    if bpy.data.materials.get(name): return add_target(bpy.data.materials[name], target_img)
    m = bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0      # the bake wants irradiance: treat everything as diffuse
    m['rc_metal'] = metal
    if albedo_img is not None:
        uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'lightmap'
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = albedo_img; tex.interpolation = 'Linear'
        nt.links.new(uvn.outputs['UV'], tex.inputs['Vector']); nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'tint'
        mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'
        mul.inputs[0].default_value = hexlin(hexc)
        nt.links.new(col.outputs['Color'], mul.inputs[1]); nt.links.new(mul.outputs['Vector'], bsdf.inputs['Base Color'])
        bsdf.inputs['Base Color'].default_value = (*hexlin(hexc), 1)
    return add_target(m, target_img)

def make_object(b, uv1=None, target_img=None):
    me = bpy.data.meshes.new(b.name)
    me.from_pydata(b.verts, [], b.faces)
    me.polygons.foreach_set('material_index', b.fmat)
    uv0 = me.uv_layers.new(name='UVMap')
    flat0 = [c for f in b.fuv0 for p in f for c in p]
    uv0.data.foreach_set('uv', flat0)
    if uv1 is not None:
        lm = me.uv_layers.new(name='lightmap')
        lm.data.foreach_set('uv', [c for f in uv1 for p in f for c in p])
    ca = me.color_attributes.new('tint', 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set('color', [c for i, f in enumerate(b.faces) for _ in f for c in (*b.fcol[i], 1.0)])
    me.color_attributes.active_color = ca
    me.update()
    ob = bpy.data.objects.new(b.name, me); bpy.context.scene.collection.objects.link(ob)
    for n in b.mats: me.materials.append(material(n, target_img))
    return ob

def floor_objects(target_img):
    """the ground (lightmapped top-down) and the finish areas on it (same lightmap, not in the bake)"""
    x0, z0 = -GW / 2, -GD / 2
    def planar(x, z): return ((x - x0) / GW, (-z - (-GD / 2)) / GD)     # Blender v runs along -z
    # floor albedo for the bounce light: concrete with the finish areas painted in
    ar = 256; ah = max(8, round(ar * GD / GW)); alb = np.empty((ah, ar, 3), np.float32); alb[:] = hexlin(CONCRETE)
    for a in L['areas']:
        c = hexlin(AREA_ALBEDO.get(a['kind'], AREA_ALBEDO['carpet']) if not a.get('team') else mixh(AREA_ALBEDO['carpet'], a['team'], .32))
        u0, v0 = planar(a['x'] - a['w'] / 2, a['z'] + a['d'] / 2); u1, v1 = planar(a['x'] + a['w'] / 2, a['z'] - a['d'] / 2)
        alb[max(0, int(v0 * ah)):int(math.ceil(v1 * ah)), max(0, int(u0 * ar)):int(math.ceil(u1 * ar))] = c
    aimg = bpy.data.images.new('floor_albedo', ar, ah, float_buffer=True, alpha=False)
    aimg.pixels.foreach_set(np.concatenate([alb, np.ones((ah, ar, 1), np.float32)], 2).ravel())
    objs = []
    def quad(name, x, z, w, d, y, mat, tgt, alb_img, hide):
        me = bpy.data.meshes.new(name)
        xs, zs = (x - w / 2, x + w / 2), (z - d / 2, z + d / 2)
        pts = [(xs[0], zs[1]), (xs[1], zs[1]), (xs[1], zs[0]), (xs[0], zs[0])]   # CCW seen from above
        me.from_pydata([(px, -pz, y) for px, pz in pts], [], [[0, 1, 2, 3]])
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', [c for px, pz in pts for c in (px, -pz)])
        me.uv_layers.new(name='lightmap').data.foreach_set('uv', [c for px, pz in pts for c in planar(px, pz)])
        ca = me.color_attributes.new('tint', 'BYTE_COLOR', 'CORNER'); ca.data.foreach_set('color', [1.0] * 16)
        me.color_attributes.active_color = ca
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        me.materials.append(material(mat, tgt, alb_img)); ob.hide_render = hide; objs.append(ob)
        return ob
    ground = quad('floor_ground', 0, 0, GW, GD, 0, 'ground', target_img, aimg, False)
    for i, a in enumerate(L['areas']):
        if a['w'] > 0 and a['d'] > 0:
            quad('floor_area_%d_%s' % (i, a['kind']), a['x'], a['z'], a['w'], a['d'], .004 + i * .0004, 'area_' + a['kind'], None, None, True)
    return ground, objs


# ---------------------------------------------------------------- lights ----------------------------------------------
SUN_USED = []
def add_lights():
    sc = bpy.context.scene
    sd = Vector((L['sunDir'][0], -L['sunDir'][2], L['sunDir'][1])).normalized()   # towards the sun, in Blender axes
    if SUN_ELEV > 0:
        hz = Vector((sd.x, sd.y, 0)).normalized(); e = math.radians(SUN_ELEV)
        sd = Vector((hz.x * math.cos(e), hz.y * math.cos(e), math.sin(e)))
    SUN_USED[:] = [round(sd.x, 4), round(sd.z, 4), round(-sd.y, 4)]    # back in game axes
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = SUN; sun.data.angle = math.radians(2.5); sun.data.color = (1.0, .95, .88)
    sun.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()
    world = bpy.data.worlds.new('sky'); sc.world = world; world.use_nodes = True
    bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (*hexlin('#D6E4F5'), 1); bg.inputs['Strength'].default_value = SKY
    # ceiling panels: a 2.4 m grid over the open floor, skipping solid cores; every closed room gets at least one
    solid = [r for r in L['rooms'] if r['solid']]
    inside = lambda x, z, r, g=0: abs(x - r['x']) < r['w'] / 2 + g and abs(z - r['z']) < r['d'] / 2 + g
    pts, SP = [], 2.4
    nx, nz = int(W // SP), int(D // SP)
    for i in range(nx):
        for j in range(nz):
            x = -W / 2 + (W - (nx - 1) * SP) / 2 + i * SP; z = -D / 2 + (D - (nz - 1) * SP) / 2 + j * SP
            if not any(inside(x, z, r, .35) for r in solid): pts.append((x, z))
    for r in L['rooms']:
        if r['solid'] or r['type'] == 'open': continue
        if not any(inside(x, z, r) for x, z in pts): pts.append((r['x'], r['z']))
    ld = bpy.data.lights.new('panel', 'AREA'); ld.shape = 'RECTANGLE'; ld.size = .6; ld.size_y = 1.2
    ld.energy = POWER; ld.color = (1.0, .96, .9)
    for k, (x, z) in enumerate(pts):
        o = bpy.data.objects.new('panel%d' % k, ld); o.location = (x, -z, H - .03); sc.collection.objects.link(o)
    return len(pts)


# ---------------------------------------------------------------- GPU only --------------------------------------------
def gpu_only():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'
    sc.render.threads_mode = 'FIXED'; sc.render.threads = 4
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'; p.refresh_devices()
    gpus = [d for d in p.devices if d.type == 'OPTIX']
    if not gpus: raise SystemExit('no OptiX GPU found: refusing to bake on the CPU')
    for d in p.devices: d.use = d.type == 'OPTIX'
    sc.cycles.device = 'GPU'
    log('devices:', [(d.name, d.type) for d in p.devices if d.use])


# ---------------------------------------------------------------- encode ---------------------------------------------
def write_png(path, rgb):
    h, w, _ = rgb.shape
    raw = b''.join(b'\x00' + rgb[y].tobytes() for y in range(h))
    ck = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ck(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ck(b'IDAT', zlib.compress(raw, 9)) + ck(b'IEND', b''))

def img_array(img):
    w, h = img.size; a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()          # top row first

def encode(arr, K, path, seed):
    v = np.clip(arr / K, 0, 1)
    s = np.where(v <= .0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - .055)
    rng = np.random.default_rng(seed)
    q = np.clip(np.floor(s * 255 + rng.random(s.shape) * .999), 0, 255).astype(np.uint8)   # dithered
    write_png(path, q)

def denoise(img, ids=None, radius=3, sigma_s=1.8, sigma_r=.2, passes=2):
    """edge-aware (cross-bilateral on log light) smoothing; with ids, never mixes two atlas rectangles"""
    h, w, _ = img.shape
    for _ in range(passes):
        lum = np.log(np.maximum(img.mean(2), 0) + .02)
        P = np.pad(img, ((radius, radius), (radius, radius), (0, 0)), mode='edge'); PL = np.pad(lum, radius, mode='edge')
        PI = np.pad(ids, radius, mode='constant', constant_values=-2) if ids is not None else None
        acc = np.zeros_like(img); ws_ = np.zeros((h, w), np.float32)
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                sl = (slice(radius + dy, radius + dy + h), slice(radius + dx, radius + dx + w))
                d = PL[sl] - lum
                wt = math.exp(-(dx * dx + dy * dy) / (2 * sigma_s ** 2)) * np.exp(-(d * d) / (2 * sigma_r ** 2))
                if PI is not None: wt = wt * (PI[sl] == ids)
                acc += P[sl] * wt[..., None]; ws_ += wt
        img = (acc / np.maximum(ws_, 1e-6)[..., None]).astype(np.float32)
    return img

def finish(floor_lin, atlas_lin, cap_rect, meta, rects):
    S = atlas_lin.shape[0]
    ids = np.full((S, S), -1, np.int32)
    for k, (x, y, pw, ph) in enumerate(rects): ids[S - (y + ph + PAD):S - (y - PAD), x - PAD:x + pw + PAD] = k
    t = time.time(); floor_lin = denoise(floor_lin); atlas_lin = denoise(atlas_lin, ids); log('denoised in %.1fs' % (time.time() - t))
    # constant for faces at ceiling height (wall/core tops): a bright "section cut", about the lit interior's top end
    interior = floor_lin[int(floor_lin.shape[0] * APRON / GD) + 4:-int(floor_lin.shape[0] * APRON / GD) - 4,
                         int(floor_lin.shape[1] * APRON / GW) + 4:-int(floor_lin.shape[1] * APRON / GW) - 4]
    lum = interior.mean(2)
    # tops read as lit from above, like the realtime style: the sunlit ground outside the building
    ap = int(floor_lin.shape[0] * APRON / GD) - 3
    apron = np.concatenate([floor_lin[:ap].reshape(-1, 3), floor_lin[-ap:].reshape(-1, 3)]).mean(1)
    capv = float(np.percentile(apron, 80))
    cx, cy, cw, ch = cap_rect
    atlas_lin[S - (cy + ch + PAD):S - (cy - PAD), cx - PAD:cx + cw + PAD] = capv   # image rows are top-first
    K = float(math.ceil(max(np.percentile(floor_lin, 99.7), np.percentile(atlas_lin, 99.7)) * 1.08 * 10) / 10)
    encode(floor_lin, K, os.path.join(OUT, 'lm-floor.png'), 1)
    encode(atlas_lin, K, os.path.join(OUT, 'lm-atlas.png'), 2)
    stats = {'interiorFloorMedian': float(np.median(lum)), 'interiorFloorP10': float(np.percentile(lum, 10)),
             'interiorFloorP99': float(np.percentile(lum, 99)), 'capValue': capv}
    meta.update({'K': K, 'stats': stats})
    log('K', K, stats)


def save_exr(img, path):
    """raw float light, half precision + ZIP (EXR is written linear: no view transform)"""
    st = bpy.context.scene.render.image_settings
    st.file_format = 'OPEN_EXR'; st.color_depth = '16'; st.exr_codec = 'ZIP'; st.color_mode = 'RGB'
    img.save_render(path, scene=bpy.context.scene)


# ---------------------------------------------------------------- main ------------------------------------------------
def main():
    meta_path = os.path.join(OUT, 'bake.json')
    if REENCODE:
        meta = json.load(open(meta_path))
        fi, ai = (bpy.data.images.load(os.path.join(OUT, n + '.exr')) for n in ('lm-floor', 'lm-atlas'))
        fl, at = img_array(fi), img_array(ai)
        if '--resave' in argv:   # rewrite the EXRs (older bakes were full float, uncompressed) and check the round trip
            for im, n, ref in ((fi, 'lm-floor', fl), (ai, 'lm-atlas', at)):
                save_exr(im, os.path.join(OUT, n + '.tmp.exr'))
                back = img_array(bpy.data.images.load(os.path.join(OUT, n + '.tmp.exr')))
                err = float(np.max(np.abs(back - ref) / (np.abs(ref) + 1e-3)))
                log(n, 'half-float round trip, max relative error %.4f' % err)
                if err < .01: os.replace(os.path.join(OUT, n + '.tmp.exr'), os.path.join(OUT, n + '.exr'))
                else: os.remove(os.path.join(OUT, n + '.tmp.exr'))
        finish(fl, at, tuple(meta['atlas']['capRect']), meta, json.load(open(os.path.join(OUT, 'atlas-rects.json'))))
        json.dump(meta, open(meta_path, 'w'), indent=1); log('re-encoded'); return
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    build()
    uv1, dens, cap_rect, used, rects = lightmap_uvs()
    json.dump(rects, open(os.path.join(OUT, 'atlas-rects.json'), 'w'))
    log('atlas faces %d, texel density %.1f px/m (%.1f cm/texel), %.0f%% of the atlas used' % (len(B['atlas'].faces), dens, 100 / dens, used * 100))
    fh = max(8, round(FLOOR_RES * GD / GW))
    floor_img = bpy.data.images.new('lm_floor', FLOOR_RES, fh, float_buffer=True, alpha=False)
    atlas_img = bpy.data.images.new('lm_atlas', ATLAS, ATLAS, float_buffer=True, alpha=False)
    ground, areas = floor_objects(floor_img)
    atlas = make_object(B['atlas'], uv1, atlas_img)
    detail = make_object(B['detail']); glass = make_object(B['glass']); glass.hide_render = True
    ceiling = make_object(B['bakeonly'])
    nl = add_lights()
    log('objects built: %d atlas faces, %d detail faces, %d glass faces, %d ceiling panels' % (len(B['atlas'].faces), len(B['detail'].faces), len(B['glass'].faces), nl))
    meta = {'key': L['key'], 'source': L['source'], 'H': H, 'K': None, 'sunDir': SUN_USED, 'gameSunDir': L['sunDir'], 'sun': SUN, 'sky': SKY, 'panelPower': POWER, 'panels': nl,
            'samples': SAMPLES, 'floor': {'file': 'lm-floor', 'x0': -GW / 2, 'z0': -GD / 2, 'w': GW, 'd': GD, 'px': [FLOOR_RES, fh]},
            'atlas': {'file': 'lm-atlas', 'size': ATLAS, 'pad': PAD, 'pxPerM': round(dens, 2), 'used': round(used, 3), 'capRect': list(cap_rect)}}
    # export first (the bake target nodes are not linked, so the exporter ignores them)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [ground, *areas, atlas, detail, glass]: o.select_set(True)
    common = dict(export_format='GLB', use_selection=True, export_texcoords=True, export_normals=True, export_materials='EXPORT',
                  export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_yup=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'floor.glb'), **common)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'floor-draco.glb'), export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_texcoord_quantization=14,
                              export_draco_normal_quantization=8, export_draco_color_quantization=8, **common)
    meta['glb'] = {'plain': os.path.getsize(os.path.join(OUT, 'floor.glb')), 'draco': os.path.getsize(os.path.join(OUT, 'floor-draco.glb'))}
    log('exported', meta['glb'])
    if '--blend' in argv: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'bake.blend'))
    if NO_BAKE:
        json.dump(meta, open(meta_path, 'w'), indent=1); return
    gpu_only()
    sc = bpy.context.scene; cy = sc.cycles
    cy.samples = SAMPLES; cy.max_bounces = 6; cy.diffuse_bounces = 4; cy.glossy_bounces = 2; cy.transmission_bounces = 2; cy.transparent_max_bounces = 4
    cy.use_light_tree = True; cy.sample_clamp_indirect = 8.0
    bk = sc.render.bake; bk.margin = PAD; bk.margin_type = 'EXTEND'; bk.use_clear = True
    bpy.ops.object.select_all(action='DESELECT')
    ground.select_set(True); atlas.select_set(True); bpy.context.view_layer.objects.active = atlas
    t = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=PAD, margin_type='EXTEND', use_clear=True,
                        uv_layer='lightmap', target='IMAGE_TEXTURES')
    meta['bakeSeconds'] = round(time.time() - t, 1); log('baked in %.1fs' % meta['bakeSeconds'])
    save_exr(floor_img, os.path.join(OUT, 'lm-floor.exr')); save_exr(atlas_img, os.path.join(OUT, 'lm-atlas.exr'))
    finish(img_array(floor_img), img_array(atlas_img), cap_rect, meta, rects)
    json.dump(meta, open(meta_path, 'w'), indent=1)
    log('done')

main()
