# Baked light prototype: Building 1 · Floor 1 (public sample layout)

How much realism Blender-baked lighting (bounced light, soft shadows, ambient occlusion in lightmaps) adds to the
Studio style, and what it costs in the browser. Not wired into the game; nothing in `src/` was changed.

![realtime vs baked](shots/compare.jpg)

## Files

| file | what |
|---|---|
| `export_layout.cjs` | floor → JSON with the game's own `layout.js` + `campus.js` (loaded like `src/tests/load.js`). Geometry, finishes and team colors only, no people. |
| `bake.py` | Blender 5.2 script: builds the static floor the way Studio draws it, packs lightmap UVs, bakes on the GPU (OptiX only, refuses the CPU), denoises, exports GLB + lightmaps + `bake.json` |
| `pack_images.py` | lightmap PNG → WebP (used) and AVIF (for comparison), with Pillow |
| `index.html` | standalone three.js r165 viewer (same import map as `src/build.py`): **Baked** / **Realtime (Studio)** toggle, 7 camera views, "light only" switch, GPU timer readout |
| `bench.mjs` | headless Edge on the real GPU (`--headless=new --enable-gpu --use-angle=d3d11`): before/after screenshots + frame times. Serves this folder itself. |
| `compare.py` | `shots/compare.jpg`, the side-by-side sheet above |
| `out/` | `layout-B1-1.json`, `floor-draco.glb` (+ plain `floor.glb`), `lm-floor.*`, `lm-atlas.*` (`.webp` used, `.png` 8-bit source, `.exr` raw float light), `bake.json`, `atlas-rects.json` |
| `shots/` | `<view>-realtime.png` / `<view>-baked.png` for 7 views, `overview-light-only.png`, `overview-baked-nopost.png`, `perf-*.json` |

```bash
node prototypes/baked-light/export_layout.cjs B1-1
"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -t 4 --python prototypes/baked-light/bake.py -- prototypes/baked-light/out/layout-B1-1.json prototypes/baked-light/out --atlas 2048 --floor 2048 --samples 192 --power 14 --sun 10 --sky 0.8 --sun-elev 28
python -I prototypes/baked-light/pack_images.py
node prototypes/baked-light/bench.mjs all 1920x1080
python -I prototypes/baked-light/compare.py
```

To look at it yourself, serve `prototypes/baked-light/` with any static server and open `index.html` (`B` switches
lighting). URL options: `?mode=realtime`, `?view=0..6`, `?post=0`, `?img=avif`, `?glb=floor.glb`, `?clean`.
Test bakes: `--atlas 512 --floor 512 --samples 16` takes ~1 s on the GPU. `--reencode` redoes the denoise and
encoding from the saved EXRs without Cycles; `--no-bake` only builds and exports.

## Results

**Bake** (RTX 4080 SUPER, OptiX, Blender `-t 4`): 49 s of Cycles (192 samples, 4 diffuse bounces, 2048² atlas +
2048×1546 floor), 11 s denoise (numpy, CPU-light), under 1 s for geometry, UV packing and export.

**Download**

| asset | size |
|---|---|
| `floor-draco.glb`: all static geometry, 2 UV sets, tints | 113 KB (1.1 MB without Draco) |
| `lm-floor.webp` 2048×1546 (2.3 cm per texel) | 94 KB (AVIF 62 KB) |
| `lm-atlas.webp` 2048² (1,829 faces, 3.1 cm per texel, 94% of the atlas used) | 216 KB (AVIF 132 KB) |

So the light for a whole floor is about **310 KB** (WebP) or **195 KB** (AVIF). The 8-bit PNG sources are 3.3 to 3.5 MB each.

**GPU time per frame**: mean of 240 frames from WebGL timer queries in headless Edge (ANGLE D3D11, RTX 4080 SUPER,
pixel ratio 1). The batch wall time agrees within 0.03 ms. "Realtime" is Studio's rig: hemisphere light, sun with a
2048 PCF soft shadow map fitted to the view, fill light, RoomEnvironment, GTAO and bloom with the game's settings,
MSAA 4. "Baked" uses the same post chain minus GTAO, and has no lights and no shadow map. Frames were rendered back
to back, so the GPU ran at full clock. The viewer's live readout shows higher numbers, because the card clocks down
between frames when it is this lightly loaded.

| 1920×1080 | Realtime + post (game High) | Baked + post | Realtime, no post (game Low) | Baked, no post |
|---|---|---|---|---|
| Overview | 1.76 ms | 0.91 ms | 0.27 ms | 0.11 ms |
| Morning sun | 2.21 ms | 0.84 ms | 0.28 ms | 0.13 ms |
| Car eye | 2.00 ms | 0.81 ms | 0.30 ms | 0.14 ms |
| **3840×2160** | | | | |
| Overview | 7.10 ms | 3.97 ms | 0.89 ms | 0.63 ms |
| Morning sun | 9.28 ms | 3.65 ms | 0.87 ms | 0.55 ms |
| Car eye | 8.49 ms | 3.62 ms | 0.91 ms | 0.54 ms |

Realtime High draws the scene three times: shadow map, GTAO normals, then color. That comes to 102 to 138 draws and
about 132k triangles. Baked draws it once: 19 to 49 draws and 33k triangles.

What carries over to the laptops and phones the game runs on is the ratio, not the absolute numbers (a 4080 is fast
at everything):
- With the same post chain, the baked look costs **2 to 2.6× less GPU** than today's High.
- Baked without any post looks almost the same as baked with it (`shots/overview-baked-nopost.png`). It costs less
  than today's Low, yet has the AO, bounce light and soft shadows that Low lacks.

**GPU memory**: the two RGBA8 lightmaps take about 33 MB (17 MB for the floor with mips, 16 MB for the atlas), against
today's 16 MB shadow map plus the GTAO targets. KTX2 (Basis UASTC or ETC1S, three's `KTX2Loader`) would bring the
lightmaps down to roughly 4 to 8 MB.

**What it adds** (see the sheet):
- daylight through the windows, with soft-edged mullion stripes and light splashing up the spandrels
- light pools from the ceiling panels on walls and cores
- warm bounce light, and soft contact shadows under desks, tables and partitions
- darker corners, no hard shadows from a sun that would be overhead in a building with a roof

What it loses: moving things (chairs, the car, people) cast no sun shadows in baked mode. They get the game's AO blobs
instead.

## How the bake works

- **Geometry**: the static floor, built from the layout JSON the way `game-2c-hd.js` draws it.
  - Exterior walls have a real window opening (spandrel, mullions, head), so sun and sky come in.
  - Interior and glass walls, cores, desk tops, bench screens, partitions and big furniture are boxes. The game uses
    Kenney and Blender models for some furniture, so the viewer's realtime mode is close to Studio but not pixel-identical.
  - Faces sealed inside solid cores are dropped.
  - Faces at ceiling height (wall and core tops, which a real ceiling would hide) share one constant "lit from above"
    block in the atlas.
  - Hollow column tops are capped.
- **Light**:
  - A white ceiling that exists only for the bake (the game has no ceiling, so it is never exported).
  - 170 soft 0.6×1.2 m ceiling panels on a 2.4 m grid, plus one in any closed room the grid misses.
  - A sky (strength 0.8) and a sun 28° above the horizon on the game's sun compass bearing (a morning sun from the
    east-north-east). The game's own 45° sun only reached about 1.7 m into the room.
  - Cycles `DIFFUSE` bake, direct + indirect, no color. That is irradiance/π. The viewer multiplies it by π·K.
- **UVs**: a shelf packer in `bake.py` gives every face its own pixel-snapped rectangle with 3 px of padding, which
  Blender's bake margin fills. The floor and its finishes get a separate top-down lightmap (UV = world x/z).
- **Encoding**: light/K is stored as dithered 8-bit sRGB. K (3.7) is in `bake.json` along with the floor mapping.
- **Not baked**: chairs, legs, mullions, monitors and plants. They block light in the bake, so their contact shadows
  are in the floor, but they are not lightmapped. In the viewer they read the floor lightmap under them: mip 4, pushed
  0.35 m out along the normal, darker for faces that point down. This is the cheapest possible light probe.
- **Exposure**: baked mode meters on the interior the way a camera does indoors (0.72 × 0.93 / interior median).
  This keeps the real contrast between sun stripes and the room.

## Folding it into the game (`src/js/game-2c-hd.js`)

1. **One source of truth for geometry (recommended).** Move the list of static faces into JS: a pure
   `HD.bakeFaces(m)` (or a small module beside `layout.js`) that emits every static face plus the packer's lightmap UVs.
   - The game builds merged static meshes from it, with a `uv1` attribute.
   - `bake.py` reads the same list through node instead of rebuilding it, so it only has to light and bake.
   - The game then ships **only the lightmaps**: about 300 KB per floor, about 2.5 MB for the 8 sample floors,
     lazy-loaded per floor.
   - The simpler alternative is to load the per-floor GLB (113 KB) in place of `ground()`, `buildWalls()`, `cores()`
     and the static part of `buildItems()`. That means keeping the geometry rules in two places.
2. **Merged static meshes on baked floors.** Today's instanced batches (`batch()`, `deskG`, `IG`) share one UV set, so
   they cannot carry per-instance lightmap rectangles cheaply.
   - Draw walls, cores and furniture as merged meshes, one per material. That is also fewer draw calls than now.
   - Keep desk tops instanced, so route targets can still light up via `deskG.paint`. Give them a per-instance
     `lmRect` vec4 attribute (`uv1 = lmRect.xy + uv * lmRect.zw`).
3. **Invalidation.** Key each bake by a hash of the floor's geometry (walls, rooms, desks, items; never people).
   - When the owner edits a floor in the editor, the hash stops matching and HD falls back to today's realtime Studio
     with no extra code path.
   - Re-baking saved layouts is an offline step (an owner tool or CI job). Never bake in the browser.
4. **Lighting switch** in `HD.floor()` / `HD.enter()` when a bake matches:
   - Turn off the hemisphere, sun and fill (`lights()` in `game-2-world.js`).
   - Set `renderer.shadowMap.enabled = false` and `gtao.enabled = false`, and show `aoBlobs` for chairs.
   - Add the two shader patches from `index.html`:
     - `patchStatic` (lightmap plus environment reflections only) on `MAT`/`std()` static materials.
     - `patchProbe` (the floor lightmap under the fragment) on `KMAT`/`tintMat`/`roleMat`: chairs, Kenney props,
       cars, people, pets.
   - The RC car then brightens as it drives through a sun stripe.
5. **Quality levels.** A baked floor looks like High at Low cost, so Auto can stay at `post:false` on phones. A
   "High (baked)" level would only add bloom and MSAA.
6. **Props as occluders.** Feed the Kenney and Blender props (`KITMESH` in `kit-meshes.js`, or just their boxes) to
   the bake as occluders, so plants, monitors and the kitchen cast soft contact shadows. They stay probe-lit.
7. **The campus stays realtime.** Outdoors the sun and its shadows are the look, and the area is large. A coarse baked
   AO texture under buildings and trees would be a cheap later add-on.

## Limits and next steps

- **Moving shadows.** If moving things need sun shadows, keep the shadow map for dynamic casters only and darken the
  lightmap with it inside `patchStatic`. That brings the shadow pass back, about 0.15 ms at 1080p here.
- **Time of day.** There is one fixed time of day. Two bakes (morning sun, and an evening with panels only) could be
  crossfaded in the shader for a day cycle, at the cost of one extra texture fetch.
- **Denoising.** The denoiser is a simple edge-aware filter. It is clean at 192 samples but blotchy at 64 (see the
  early test bakes). OIDN through Blender's compositor would allow about 4× fewer samples.
- **Atlas mipmaps** are off, because mip levels would mix neighbouring rectangles. No seams are visible at 3 px of
  padding at the game's camera distances.
- **Baking all 8 sample floors** takes about 8 × 65 s, one Blender process at a time, GPU only, `-t 4`.
