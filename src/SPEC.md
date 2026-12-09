# RC Campus v4 — module contracts

The page is ONE html file (a claude.ai artifact; the baked-light images in `src/assets/bake/` sit beside it, section 11) built by concatenating modules into a single
`(function(){"use strict"; ... })();` script inside one `<script type="module">`, which imports three.js r165 (and its post-processing
add-ons) from jsDelivr through an import map; only the game/renderer uses `THREE`. Generated data modules: `js/avatar-meshes.js`
(`AVMESH`, from `src/blender/avatars.py`), `js/kit-meshes.js` (`KITMESH`, from `src/tools/pack_kit.py`) and `js/sound-data.js`
(`SOUND_DATA`, the recordings in `src/assets/sounds`, from `src/tools/pack_sounds.py`). Studio is the HD style
(`js/game-2c-hd.js`: color-managed, image-based light) and the only look players get, always at the Low quality level (no
post-processing; Auto may drop a slow device to Lowest and back, never higher). The other styles in `ST` and the High and Balanced
levels stay in the code, unused by players (bench.mjs measures High).
It is a **San Jose campus: 2 buildings x 4 floors** with coworkers loaded from facilities data, per-team desk arrangements,
floor-plan import, routes and races. The player is always in a car, a dog or a cat: `mode` is "overview" or "drive" (there is no walking mode).

Files (all under `src/`):

| file | global | owner | depends on |
|---|---|---|---|
| `js/layout.js` | `LAYOUT` | agent | nothing |
| `js/campus.js` | `CAMPUS` | agent | nothing at load; tests may use LAYOUT |
| `js/nav.js` | `NAV` | agent | nothing |
| `js/guide.js` | `GUIDE` | agent | nothing (section 6b: step-by-step directions for a NAV route) |
| `js/importers.js` | `IMPORT` | agent | nothing (pdf.js passed in at call time) |
| `js/editor.js` | `EDITOR` | agent | nothing at load; gets helpers via `open(opts)`; `painter()` lends its floor drawing to the map |
| `js/props.js` | `PROPS` | agent | nothing (section 10) |
| `js/game-*.js` | — | main | everything above + THREE (one shared scope, in build.py's GAME order) |
| `js/game-3c-map.js` | — | main | the directions map (section 6b): `EDITOR.painter`, `GUIDE`, the game's models and routes |
| `js/game-2f-physics.js` | `PHYS` | agent | the game scope, `PROPS`, Rapier (lazy, optional; section 10) |
| `js/game-2d-fx.js` | `FX` | agent | the game scope, `FX_DATA` (`js/fx-data.js`, from `src/blender/fx_sim.py`; section 11) |
| `js/game-2e-bake.js` | `BAKE` | agent | the game scope, `BAKES` (`js/bake-data.js`, from `src/tools/bake/`; section 11) |

## Module rules (all modules)
* Exactly one top-level declaration: `const NAME=(()=>{ ... return { ... }; })();` — no `import`/`export`/`require`, no other globals,
  no side effects at load (no DOM access, no timers) except `EDITOR` may touch the DOM inside `open()`.
* Plain modern JS (ES2020), runs in Chrome/Safari/Firefox and in Node 24 (tests).
* Deterministic: any randomness uses a seeded PRNG (mulberry32-style). Never `Math.random()` in LAYOUT/CAMPUS/NAV/IMPORT.
* Never throw on bad input data (it comes from spreadsheets and other people's edits): clamp, skip, and report.
* Tests: `src/tests/<module>.test.js`, run with `node src/tests/<module>.test.js` (use `node:assert`, no npm packages).
  Load modules with `require('./load')('nav.js','NAV')` (see tests/load.js). Keep test runtime < 10 s and single-threaded
  (the user's PC is unstable under heavy CPU load: no worker pools, no parallel test runners).

## Coordinates & conventions
* Meters. **Floor frame**: origin at the floor plate's center, +x = east (screen right), +z = south (screen down on maps).
  The plate is the rectangle x∈[-w/2, w/2], z∈[-d/2, d/2].
* **Yaw / facing `a`** (radians), same as the game's car heading: forward vector = (-sin a, -cos a).
  a=0 faces north (-z), a=π faces south (+z), a=π/2 faces west (-x), a=-π/2 faces east (+x).
* Floor keys: `"B1-3"` = building `B1`, floor 3. The outdoor world's key is `"campus"`.
* Heights: floor-to-ceiling interior walls are 3.0 m. Car is ~0.46 m long, 0.26 m wide (drawn at CAR_S .85 of its Blender size; body radius .132), drives UNDER desks (desk top at 0.75 m).

## 1. Layout spec  (authored data; stored in db doc `floors/<key>`; produced by CAMPUS.demo() or the EDITOR)
```js
{
  v: 1, key: "B1-3", b: "B1", f: 3,
  w: 72, d: 44,                               // floor plate size, meters
  door: null | { side: "s"|"n"|"e"|"w", at: 0, w: 3 },  // exterior doorway (floor 1 only). at = offset along that wall from its center
  plan: null | { asset: "<32 hex>", x: -36, z: -22, w: 72, d: 44, opacity: 0.55 }, // plan image: top-left corner + size in floor meters, north up
  walls: [[x1,z1,x2,z2], ...],                // full-height interior walls (0.15 m thick). ANY angle allowed.
  glass: [[x1,z1,x2,z2], ...],                // full-height glass partitions. ANY angle.
  rooms: [{ id: "r1", type: ROOM_TYPE, name: "Silicon", x, z, w, d, door: "n"|"s"|"e"|"w"|null, seats?: 8 }], // x,z = center, axis-aligned
  zones: [{ id: "z1", team: "Validation Lab", arr: ARR|null, x, z, w, d, dir?: "h"|"v" }],  // team neighborhoods, auto-filled with desks
  desks: [{ id: "3-114", x, z, a, arr?: ARR, team?: "..." }],   // explicit desks (facilities coordinates / hand placed); a snapped to 90°
  ramps: null | [{ k: "kick"|"hump", x, z, ax: "x"|"z", dir: 1|-1, len, w, h }],  // null => LAYOUT auto-places fun ramps
  updatedAt: 0
}
```
* `ROOM_TYPE`: `conf` (glass walls, table, chairs, wall screen), `office` (private office, solid walls + door, one desk inside whose id is
  `room.id`), `phone` (1-2 person booth), `kitchen` (counter, coffee machine, fridge, tables; coffee-run pickup), `lab` (room shell only:
  contents come from zones inside it), `restroom`, `stairs`, `elevator` (shaft with doors on its `door` side), `lobby` (reception desk,
  sofas; floor 1), `server` (racks), `storage`, `mail` (counter+printer), `wellness`, `open` (label only, no walls).
  `door:null` => the room is a solid block (not enterable), except an `office` (its doorway faces the plate centre) and a `kitchen` (an
  open area with no walls). A `lobby` never has walls. Doorway = 1.0 m gap centered on that side (none for `elevator`: elevator doors
  are closed panels; the car rides by stopping on the elevator **pad** in front of them).
* `ARR` (desk arrangement): `"bench"` open bench pods, `"cubes"` cubicles, `"offices"` private offices, `"lab"` lab benches,
  `"hot"` hot desks / shared tables. `null` => use the team's default (teams map below), else `"bench"`.
* Elevators: every floor of a building has its elevator rooms at the same x,z (same `id` across floors) so a ride keeps you in place.

## 2. Teams map (stored in db doc `campus/main`.teams)
`{ "<team name>": { color: "#RRGGBB", arr: ARR } }`. Team names come from the people data verbatim (trimmed).
`CAMPUS.defaultArr(name)` guesses: /\blab(?:s?\b|orator)|validation|characteri|reliab|failure|test floor|bring.?up|silicon val/i→lab,
/financ|legal|exec|ceo|cfo|counsel/i→offices, /\bhr|people|account|payroll|procure|supply|operation|quality|facilit/i→cubes,
/sales|market|customer|field|support|business dev/i→hot, else bench.

## 3. Roster (people)  (db doc `roster/<key>` = `{ v:1, rows: [[desk, name, team, title], ...], src, updatedAt }`)
In code: `[{ desk: "3-114", name: "Priya Shah", team: "Verification", title: "Staff engineer" }]`. desk may be "" (unknown).
Only these four fields are ever stored. (Import ignores every other column: no ids, emails, managers, HR fields.) Desk positions
from the file go to db doc `deskxy/<key>` = `{ rows: [[desk, x, y, rot], ...], updatedAt }` (for "Place desks from your facilities file").

## 4. FloorModel  = `LAYOUT.build(spec, roster, teams)`   (pure, deterministic, < 20 ms for 400 people)
```js
{
  key, b, f, w, d,
  walls:  [{ x1, z1, x2, z2, t, h, kind: "ext"|"int"|"glass"|"part" }],  // every wall to draw (exterior shell with door gap, spec walls,
                                                                          // room walls with door gaps, cube/office partitions). part = 1.3 m high
  rooms:  [{ id, type, name, x, z, w, d, door, solid }],                  // for signs, minimap, destinations
  areas:  [{ kind: "carpet"|"esd"|"tile"|"lobby"|"wood", x, z, w, d, team?, color? }],  // floor finishes (team neighborhoods = carpet tinted by team color, lab zones = esd)
  desks:  [{ id, x, z, a, w, dd, arr, team, zone, person: -1|peopleIndex, mon: bool, chair: chairIndex|-1 }],  // w = width across the sitter, dd = depth
  people: [{ name, team, title, desk: deskIndex, auto: bool }],          // auto = desk id didn't match; placed in their team's area
  unplaced: [{ name, team, title, desk }],                                 // no free desk anywhere on this floor
  chairs: [{ x, z, a, desk: deskIndex|-1, kind: "task"|"stool"|"conf"|"guest" }],  // pushable chairs, home positions
  items:  [{ t: ITEM, x, z, y?: 0, a, w, d, h, c?: "#hex" }],           // furniture/equipment to draw (desks/chairs/monitors are NOT items)
  blocks: [{ x0, x1, z0, z1, m, tall }],                                  // AABB colliders. m: 1 car, 2 chair, 4 walker (bitmask). tall: 1 if h > 0.7 m
  posts:  [{ x, z, r, m, tall }],                                          // circle colliders (desk legs r .03 m=3, pots, pedestals, rack feet...)
  elevators: [{ id, x, z, a, pad: { x, z, r: 1.0 } }],                   // a = facing out of the doors; pad = where the car stops to ride
  stairs: [{ id, x, z }],
  exit: null | { x, z, a, r: 1.2 },                                        // floor with `door`: pad just inside the doorway, a = facing outward
  spawn: { x, z, a },                                                      // where you appear: floor 1 = inside the door facing in; else in front of an elevator facing out
  kitchen: null | { x, z, pickup: { x, z, r: 0.9 } },
  coffee: [deskIndex x5],                                                  // coffee-run recipients: occupied desks spread far apart (deterministic). [] if < 5 occupied
  ramps:  [{ k, x, z, ax, dir, len, w, h }],                               // same shape as the game's RAMPS today; placed only in open aisle space
  signs:  [{ lines: [title, sub?], x, y, z, h, stripe: "#hex"|null }],    // team area signs (y≈3.4), room signs (y≈2.9)
  dests:  [{ id: "desk:3-114"|"room:r1"|"elev:e1"|"kitchen"|"exit", kind: "desk"|"room"|"amenity", name, sub, x, z, a }], // routable; sub "" for a room named like its type; x,z = a FREE standing point in front (aisle side), a = facing toward the thing
  teams:  [{ team, color, count }],
  stats:  { desks, occupied, open, unplaced }
}
```
Collision masks (match the game): walls/solid rooms/racks/cabinets m=7 tall=1. Desk tops: walker-only block m=4 over the desk
footprint (the car drives under), plus 4 leg posts r=.03 m=3. Bench divider panels: m=2 (chairs) + walker m=4 (cars pass under? no: panels
go down to 0.3 m, so m=7, tall=0). Lab benches: m=7 tall=1 (solid cabinets underneath). Tables: pedestal post m=3 + walker block m=4.
Chairs are NOT in blocks (they are dynamic). Everything must leave >= 1.4 m clear aisles between groups so cars, walkers and routes pass.

ITEM vocabulary (renderer draws these; y = base height, h = height, w along local x, d along local z, rotated by a):
`panel` bench divider, `table` round (w = diameter), `rtable` rectangle, `bench` lab bench (top 0.9), `shelf` lab riser shelf on a bench,
`rack` equipment rack (c = LED color), `scope` instrument box on a bench (y = bench top), `chamber` thermal test chamber, `probe` probe
station, `cabinet`, `plant`, `counter`, `coffee` machine (y = counter top), `fridge`, `screen` wall TV, `sofa`, `reception`, `printer`,
`whiteboard`, `elevdoor` elevator door pair (w = width, a = facing out), `booth` phone booth shell, `locker`.

## 5. Campus  (`CAMPUS`)
```js
CAMPUS.demo() -> { campus: CampusDoc, floors: { key: LayoutSpec }, rosters: { key: Roster } }   // 8 believable semiconductor floors, fake names
CAMPUS.exterior(campusDoc, floorSpecs?) -> CampusModel   // floorSpecs["<b>-1"].door places each front door; without it: middle of the south wall
CAMPUS.key(b, f) -> "B1-3";  CAMPUS.parseKey("B1-3") -> { b: "B1", f: 3 } | null
CAMPUS.defaultArr(team) -> ARR;  CAMPUS.teamColor(team, i) -> "#hex" (stable, distinct, readable on light and dark)
   // campus.js, layout.js and editor.js each keep a copy of the team color list, and campus.js and editor.js a copy of the arrangement guesses: keep them in step
CAMPUS.sampleSeat(spec, roster, teams?) -> Roster   // sample mode only: seat the sample people at a hand-drawn floor's own assigned desks
   // (not hot desks: a desk's own arr, else, for a desk with none, its team's default in teams, exact name then any case, as LAYOUT
   // decides it), team by team, ~1 in 8 left open
CAMPUS.ARR_NAMES = { bench: "Open benches", cubes: "Cubicles", offices: "Private offices", lab: "Lab benches", hot: "Hot desks" }
CAMPUS.ROOM_TYPES = [...]   // with display names
```
CampusDoc (db `campus/main`):
```js
{ v: 1, name: "San Jose campus", demo: true,       // demo=false once real people are imported
  buildings: [{ id: "B1", name: "Building 1", short: "B1", floors: 4, x: -46, z: 0, w: 72, d: 44 },
              { id: "B2", name: "Building 2", short: "B2", floors: 4, x: 46, z: 0, w: 64, d: 48 }],
  teams: { ... } }
```
Building x,z = footprint center in campus meters; floors share the building's w,d (the floor plate is the footprint, unrotated).
CampusModel (outdoor world, same frame rules, origin = campus center):
```js
{ key: "campus", w, d,
  buildings: [{ id, name, short, x, z, w, d, floors, h, door: { x, z, a, r: 1.2 } }],  // door pad OUTSIDE the floor-1 doorway; a faces away from the building
  areas: [{ kind: "road"|"parking"|"plaza"|"walk", x, z, w, d }],       // "walk": footpaths
  lines: [{ x1, z1, x2, z2, c }],                    // parking stripes / road markings
  items: [{ t: "tree"|"lamp"|"car"|"bench"|"bollard"|"planter"|"bikerack"|"flag"|"sign", x, z, a, w?, d?, h?, c?, text? }],
  blocks, posts, ramps, signs, spawn: { x, z, a },
  dests: [{ id: "bldg:B1", kind: "amenity", name: "Building 1 entrance", sub, x, z, a }] }
```
Building footprints are blocks (m=7, tall=1) except their doorway. The building door pad (campus) and the floor-1 `exit` pad (floor frame)
are the same physical doorway: campus x = building.x + floorExit.x, campus z = building.z + floorExit.z (+/- the 2.4 m between the pads).

## 6. NAV  (`NAV`)
```js
NAV.grid(model, { cell: 0.4, clear: 0.32 }) -> Grid   // blocks/posts with (m & 5) rasterized + inflated by `clear`; outside plate = blocked
NAV.findPath(grid, ax, az, bx, bz) -> { pts: [[x,z],...], len } | null   // A* 8-conn, no corner cutting, string-pulled; snaps blocked endpoints, and ones in a closed-off island of <= 4 m² (never through a wall, desk or post), to the nearest free cell within 4 m
NAV.plan(world, from, to) -> Route | null
   world = { campus: CampusModel, floors: { key: FloorModel }, grid(key) -> Grid (memoized by caller or NAV) }
   from/to = { w: "B1-3"|"campus", x, z }
   Route = { legs: [{ w, pts, len, end: { kind: "dest"|"elev"|"exit"|"enter", to?: key, elev?: id, label } }], len }
   same world: 1 leg. Floor->floor same building: go to the elevator whose total route is shortest, ride, continue from the same elevator
   id's pad; when the two floors share no elevator id, continue from the target floor's first elevator (as a ride does).
   Other building: (elevator to floor 1) -> exit pad -> campus from door A to door B -> floor 1 from its exit pad -> (elevator) -> dest.
   label examples: "Take the elevator to Floor 3", "Head outside", "Go into Building 2", "Arrive at Silicon".
NAV.track(leg, x, z, hint) -> { i, along, remain, off, ahead: [x,z] }   // projection on the polyline; hint = previous i (search near it)
NAV.gates(pts, spacing = 10) -> [{ x, z, a }]                            // race checkpoints along a path (a = travel yaw); last gate = finish
NAV.sample(pts, spacing = 1.2, offset = 0) -> [{ x, z, a }]              // evenly spaced arrows along a path (for chevrons)
```

## 6b. GUIDE  (`GUIDE`) and the directions map  (`js/guide.js` pure; `js/game-3c-map.js` game)
```js
GUIDE.build(plan, ctx) -> { len, mins, rides, legs: [{ li, w, place, short, len, from, a, steps }], steps, summary }
   plan = NAV.plan(...);  ctx = { model(key) -> FloorModel | CampusModel ("campus"), place(key) -> "Building 1 · Floor 3",
                                  short(key) -> "B1 · 3F", to: the Find entry {w,kind,id,di?,name,team?,sub?,x,z,a?}, from: { label, a | null } }
   Step = { n (1..N over the whole trip), li (the plan leg), w, k: "start"|"turn"|"pass"|"elev"|"exit"|"enter"|"arrive"|"here",
            side, deg (+ = right), head, at: [x,z], s (arc length along the leg = NAV.track().along), dist, distText,
            lm: { kind, id, name } | null, text (a sentence), short (<= 32 chars: status line, 3D tags), sub }
   Junk in: { len: 0, mins: 0, rides: 0, legs: [], steps: [], summary: "" }, never an exception.
GUIDE.next(guide, li, along) -> Step | null      // what to show while following leg li: a start that asks for a turn first, then the
                                                 // next step; the hand-over (elevator, door) or the arrival stays up to the leg's end
GUIDE.ribbon(pts, width) -> { pos: Float32Array [x,z,...], idx: Uint16Array } | null   // flat triangles under a path (miter, then bevel)
GUIDE.bounds(pts, pad, minSize), GUIDE.turn(d1, d2) -> deg, GUIDE.compass(dx, dz), GUIDE.distText(m), GUIDE.landmarks(model), GUIDE.K
```
* Sign rule: +x east = screen right, +z south = screen down, yaw a faces (-sin a, -cos a). For travel d1 then d2,
  cross = d1x*d2z - d1z*d2x and `turn > 0` is a RIGHT turn (the y-up textbook rule flipped). North then east is a right turn.
* Wording comes only from the models and the Find entry (room names, team areas, clusters of a team's desks, elevators, the kitchen,
  the lobby, the front door, campus places): "Turn left at the Kitchen", "Take Elevator B up to Floor 3", "Sam Rivera's desk is on your
  right". Bends closer than 2.5 m add up to one maneuver; smaller than 25° are dropped; the last 3 m fold into the arrival.

The directions map (`#mapScr`, `game-3c-map.js`) is the page's first screen: the floor drawn by `EDITOR.painter` (no grid, no plan
image, no zone subtitles), a Where-to combobox (the game's `whereSearch`), From (where you are, when opened from 3D; My desk; each
building's entrance, standing where `goInside` puts you), the route on the plan (the leg of the floor on screen) with numbered steps,
floor tabs per leg, and the steps listed by floor. It reads `modelFor(key)` / `extModel()` and never builds a 3D world; while it is
open `frame()` only sends presence. `routeTo(dest, quiet, from)` takes the From as the route's start (kept as `route.from`, and reused
by overview replans), and stores `route.guide`. When the page's data changes while the map is open (`mapRefresh`), the destination is
looked up again (`freshDest`: the same id, a desk also by its person's name); one that is gone clears the route.
Drive it puts the car at the start of leg 0, facing `from.a` (else along the route).
See it in 3D opens the route view (`rvOpen`, `#rv`, `body[data-rview]`): the overview with the steps beside it (the start card and the
side panel step aside; `stepsInto` builds the list for both the map and the view). `rv = {li, n}`: n 0 frames the whole leg north-up
(`ovFrameRoute`); a step (`rvStep`) centers the overview on `step.at`, turned to look along the way you go there (`head`, minus `deg` for
a turn: the way you come in), zoomed to about 14 m (30 outside, via `ovBaseD`), with a label of its number and words (`stepMark`).
A step or a leg on another world goes there through the fade (`goWorld`, overview). The leg is a ribbon over everything (`ribbonFor`;
the meshes live in `fx`, outside `root`, so the bake never sees them); its start / end labels carry `act` prev / next when there is a
leg before / after worth showing (`rvLegBy` skips ones under .5 m): clicking one (`tagActAt`, a raycast on the sprites) goes on to
that leg (`rvTag`, from `route.li`, the leg whose ribbon carries the label: when stepping, the next leg's first step or the
previous leg's last step; else the whole leg). In the overview the right button, Shift-drag or two fingers
move the point it turns around (`ovPan`). Leaving the overview (Drive it), another world picked by hand (O, Campus, a building, See floor:
`goCampus` / `goFloor`), clearing the route or a replan that finds no way closes the view (a step's close-up zoom is undone); Esc and
the × button close it too, keeping the route (the X key clears it). A new route under the view (`rv.r !== route`: planned on the map or
in Find, or replanned after a data change) starts again on its first leg (the same destination keeps the step). On a phone held upright
the card is a bottom sheet and the view moves up (`vShiftY`, a view offset); on a landscape phone (520 px high or less) it is a side
column, as on the map, and the view moves right of it as on a desktop.
3rd-person camera collision (`camGuard`, game-3-play.js): obstacles per world model (`camOccList`, cached by `WM`): on a floor the
walls (`WM.walls`, with their heights), solid rooms as blocks, items 1.5 m+ standing on the floor and raised panels (screens; not
shelves, open frames); outside the buildings (kind "b"), each front-door canopy, tree crowns (round: the line test uses the solid
core .33 h from .41 h up, the camera's own spot the loose lobes to .4 h, both measured on the Studio oak) and trunks, and lamp /
flag poles (kind "p": only the camera's spot keeps .25 m off them). Where the line from the avatar (y+.3) to the camera goes into
an obstacle below its top (a raised one: between its underside less .15 and its top), the camera moves in along the line to .22 m
before it; its own spot keeps .08 m (near plane) from everything; then it rises straight up over that clear spot to .55 of its
height (the trailing camera: to the pose's height, no higher), at least .5 above the target, never into a crown or canopy. Your
target inside a building's door recess: the camera goes up over you; up in a crown: it stays under it. It runs on the pose
(drivePose, which also aims less far ahead when pulled in), on the trailing camera each frame, and on a swoop into driving once it
is down at driving height. Drive it while already driving cuts straight to the start (no glide across the floor).
Cameras: `camMode` "third" (behind and above), "iso" (2.5D) or "top" (north-up); V cycles third -> 2.5D -> top-down (CAMNEXT),
kept in localStorage `rc-cam` (default 3rd person); all three read the keys the same way (forward = the way you face). Walking was
removed: there is no walk mode and no first-person camera.
2.5D (`ISO`, game-3-play.js): a 26 degree lens 55 degrees up and far back (isoD: `isoS`, 8 m by default, of floor across the
screen's short side; 1.5x outside; .8x on a phone on its side; the aspect floored at .7; wheel or pinch zoom 4.5-18 m). The view
faces one of the plan's four directions (`isoYaw`): it turns a quarter (gliding, 2.4/s) once your heading is more than 60 degrees
off it, never by itself with reduced motion. Where something stands between your avatar (.75 of BODY_H) and the camera, the view
tips up (`isoLift`: the lowest of 7 steps to 85 degrees that is clear; up at 6/s, back at 1.2/s). It counts camOccList's walls
(not glass: kind "g"), solid rooms, items and buildings 2 m or taller, not raised ones, poles or thin trunks; standing inside a
footprint counts only in a building's door recess (as camGuard). Lower things (a desk over the RC car, a 1.3 m partition) are left
to the x-ray hatch: `xrayAdd` (game-1b-avatars.js) gives each opaque part of YOUR avatar a child mesh drawn with GreaterDepth (only
where it is hidden), .06 m toward the camera, in a hatch of its paint and an ink (light on dark paint), shown only in 2.5D
(`xrayShow` in camFrame). Draw order contract: world meshes stay under renderOrder XR_ORDER (900); the hatch is 900, your
avatar's parts 901. The 2.5D state (`isoW`, the model it belongs to) starts over on every swoop, world change, camera switch and
cut. Sounds use `earDist` (from just above your avatar in 2.5D, not the far camera); tags and pops multiply their distance by
`tagZoom` (1 at 42 degrees and wider); the sun's shadow fit uses `isoFit` instead of the camera distance.
Directions map keys: G opens the map from 3D and goes back; on the map / search, [ ] the route's floors, + − 0 zoom, X clear, Esc
closes a list or the place card (and the map, when it was opened from 3D). The page opens on a first screen (`#first`, `openPick` / `pickStart` in
game-4-ui.js) with two buttons, Drive (`introDrive`) and Map (`openMap({home:true})`); the 3D world waits paused under it, like under
the map (`pickOpen` in `frame()`, no bake wait in `hideLoading`, `revealBakeSoon` when 3D first shows). localStorage `rc-start`
("drive" / "map") remembers the last pick, whose button gets the focus; D, M or G pick. `location.hash` `3d` (the bake tools use
`rc.html#3d`) goes straight to driving, `map` straight to the map.

## 7. IMPORT  (`IMPORT`)
```js
IMPORT.parseCSV(text) -> { header: [...], rows: [[...]], delimiter, headerLine, lines: [file line of each row] }
  // BOM, quotes, "" escapes, CRLF; detects , ; \t or |, an Excel "sep=" first line, and UTF-16 / Windows-1252 text (given bytes)
IMPORT.mapColumns(header) -> { map: { building, floor, desk, name, first, last, team, title, x, y, rot }, ignored: [colNames] }  // indices or -1
IMPORT.normalize(parsed, map, campusDoc, buildingAlias?) -> { floors: { key: [{ desk, name, team, title, x?, y?, rot? }] }, problems: [{ row, msg }], buildings: { rawValue: buildingId|null },
                                                           stats: { rows, people, vacant, skipped, blank } }
  // rot in degrees (a column labelled in radians is converted); an email address next to a name is dropped, the name kept
IMPORT.diff(oldRosters, newRosters) -> { added: [...], removed: [...], moved: [{ name, from, to }], changed: [{ name, field, from, to }], same: n }
  // keyed by name (case/space-insensitive); changed = a new team or title
IMPORT.parseDXF(text) -> { units, scale, layers: { name: count }, segments: [{ layer, x1, y1, x2, y2 }], texts: [{ layer, x, y, text, h }], inserts: [{ layer, block, x, y, rot }], bounds,
                           ignored: { TYPE: n }, note, error? }   // error only when the file can't be read (empty, binary DXF, DWG)
IMPORT.similarity(p1, p2, q1, q2) -> { s, r, tx, ty, apply([x,y]) -> [x,y] }   // maps p1->q1, p2->q2 (scale+rotation+translation)
IMPORT.template() -> CSV string;  IMPORT.toCSV(rows) -> CSV string;  IMPORT.renderPDF(file, pdfjsLib) -> Promise<Blob(image/png)>
```

## 8. EDITOR  (`EDITOR`)  — floor editor overlay (admins edit; coworkers suggest)
```js
EDITOR.open({
  key, title,                 // "Building 1 · Floor 3"
  floors,                     // floors in this building (1 = no elevator warning); unknown => assume more than one
  spec,                       // LayoutSpec (editor deep-clones it)
  planUrl,                    // display URL for spec.plan.asset, or null
  teams, roster,              // teams map; this floor's people (rows may carry x,y from facilities data)
  build,                      // (spec) -> FloorModel  — live preview of auto-filled desks (LAYOUT.build bound to roster/teams)
  upload,                     // (File|Blob) -> Promise<{ asset, url }>, or null if this viewer can't upload images
  renderPDF, parseDXF, similarity,   // IMPORT helpers
  mode,                       // "suggest": a coworker's proposal: Save reads "Send suggestion", needs a change and asks for a note
  kicker, banner,             // optional: the small line above the title; a note shown over the drawing (Hide tucks it away)
  onSave,                     // (spec, {note}?) -> Promise   (resolve => editor closes; reject(Error) => show message, stay open)
  onClose                     // () -> void
}) -> { close() }
EDITOR.painter(ctx2d, S, env) -> { toS, toW, colors, paint(C, flags), seed(model), tcol, drawLabels, fitText, rotRect, segPath }
   // the editor's floor drawing without its editing overlay (the directions map). S = { spec (normalized), model, view: { cx, cz, s },
   // W, H, dpr } is the caller's and is read on every call; env = { root (CSS variables), win, teams, images }. The caller sets
   // ctx.setTransform(dpr,0,0,dpr,0,0); flags { grid, plan, zoneSub, emptyZone } default true.
```
Suggestions (game side, `game-4-ui.js`): a coworker who can't set up the page opens a floor in suggest mode ("Suggest a change to this
floor" on the start card). Stored under their own `suggestions/<uid>` (rules: `suggestions` read/write admin, `suggestions/{self}`
read/write interact): the index doc `suggestions/<uid>` = `{v, items: {<floor key>: {note (<= 400 chars), at, base (the floor's
updatedAt then)}}}` and `suggestions/<uid>/specs/<key>` = `{v, spec}`; one per person per floor. Admins see them in Set up (and a count
on the Set up button): Review opens the editor on the suggested floor (Save applies it and drops the suggestion), Dismiss drops it.
Without the db they stay in the tab.

## 8b. FUN  (`FUN`)  — coins and power-up boxes in every world (pure); the game side is `js/game-3b-fun.js`, art `js/game-3a-fun-art.js`
Where they sit is the same for everyone (seeded by the world key); what a player has picked up is that player's own and is never
sent: a coin comes back after 75 s, a box after 15 s, and leaving a world keeps what you took there. Coins collect by driving through
them (within .5 m of your body's middle in height); boxes by driving through them (unless you are more than 1.3 m above the floor they sit on). Those times and a power-up's run on the game clock (`funNow`, the
game's own `T`), which stands still while the map, the editor or a hidden tab pauses the game. The total lives in
`localStorage['rc-coins']`. A box starts a power-up at once (`me.pu` = its entry; carStep reads `jumpH`/`grav`; `turbo` keeps
`turboT` up), never the one already running. Races and coffee runs go on shared boards, so a power-up ends when one
starts and the boxes are put away until it is over (coins stay).
```js
FUN.POWERS = { coffee: {n, d, dur, turbo}, moon: {n, d, dur, jumpH, grav}, magnet: {n, d, dur, magnet (m)}, double: {n, d, dur, coin} }
FUN.roll(u, current) -> power id                                          // never `current`
FUN.place(worldKey, w, d, free(x,z) -> bool, { avoid: [[x,z,r]], trails?, boxes? }) -> { coins: [{x, z, y}], boxes: [{x, z}] }
  // coins in straight trails of 5-7 (.9 m apart, a lane clear on both sides); every third trail arcs up to y ~ .94 (jump for it)
```

## 9. PEOPLE  (`PEOPLE`)  — how coworkers look (pure)
Coworkers are creatures by default; the plain seated person is a pick. Everything is chosen from a hash of `"<floor key>|<desk id>"`
(never a name or title).
```js
PEOPLE.SPECIES -> [[id, name, weight, [[coatHex, coatName]]]]   // dragon (most common), dog, cat, fox, bear, panda, bunny, frog,
                                                                 // penguin, owl, robot, unicorn, dino, alien
PEOPLE.KINDS -> ['person', ...species ids];  PEOPLE.KIND_NAMES;  PEOPLE.coatsOf(kind) -> [[hex, name]]
PEOPLE.defaultLook(key, arr) -> { kind:<species>, coat:<one of its coats>, shirt:'team', tone, hat:'none'|'phones'|'beanie'|'cap',
                                  glasses, mug, labCoat, pants, shoes, hatColor, mugColor }   // person fields ready if they pick it; lab desks: no mug
PEOPLE.validLook(v) -> chosen fields only {kind, shirt:'team'|#hex, tone:#hex, hat, glasses, mug, labCoat, coat:#hex} | null
PEOPLE.merge(base, chosen);  PEOPLE.chosenOf(look);  PEOPLE.norm(name)   // letters of every script count; Latin names normalize as before (accents, case, punctuation dropped)
PEOPLE.validClaim(v) -> { w, desk, name, look, at } | null
PEOPLE.locate(claim, peopleOn(w) -> [{desk,name}], floorKeys, index?) -> { key, moved } | null   // same desk+name, else the one person with that name; index: optional () -> nameIndex(...) shared across claims
PEOPLE.nameIndex(peopleOn, floorKeys) -> Map norm(name) -> ["<floor key>|<desk>", ...]
PEOPLE.resolve(claims, locateFn, nameMatch) -> { winners: Map key -> claim, status: Map uid -> { key, state:'ok'|'moved'|'lost'|'taken' } }
```
Walks (creatures only; every viewer computes the same ones from the shared wall clock `T` in seconds and the desk key):
```js
PEOPLE.WALK -> { cycle: 150, p: 0.2, speed: 0.9, up: 0.9, minStay: 2 }   // s, chance per cycle, m/s, s to stand up / sit down
PEOPLE.walkCycle(key, T) -> k                       // cycles are shifted per desk
PEOPLE.walkTrip(key, k) -> null | { k, t0, end, stay, pick, mate }   // starts in the cycle's first third; pick/mate choose the place
PEOPLE.walkTimes(trip, L) -> { up, walk, stay, total } | null      // null when a path of L m can't fit before the cycle ends
PEOPLE.walkAt(trip, times, T) -> { ph: 'wait'|'up'|'out'|'stay'|'back'|'down'|'done', s (m along the path), gait 0|1 }
```
The game (`game-2b-people.js`) walks a NAV path (on the floor's grid plus every chair's home spot as a walker-only post, r .2; where those
posts make NAV move the start, the plain grid; a start NAV had to move there too means no walk) from the chair's home spot to one of the 6 rooms/amenities nearest the desk (nearer
ones more often) or, with `mate`, a teammate's desk within 18 m, never standing within .5 m of another chair's home. A walker is a standing creature (`walkerGeo`: the seated parts
moved down `WALK_DY`, legs and arms tagged for the walk shader) in a per-kind group of `WALK_POOL` slots plus one per 6 of that kind
(never more than the kind's count); the seated figure is hidden
while it is away. Locally only: walkers step aside for cars within 1.5 m (never into a wall), hop when bumped or woofed at, and ease
the player's car back out of them; while up they are kinematic bodies in `PHYS` (`PHYS.track`). Walker meshes carry `userData.dyn`.

Claims: db doc `looks/<uid>` = `{ w, desk, name, look, at }`, one per viewer. Rules: `looks` read view / write admin (editors can
remove a claim), `looks/{self}` read view / write interact. Two claims on one person: the claimant whose own profile name matches the
seating name wins, then the earliest `at`. With sample people, or no db, your claim lives in localStorage `rc-mylook` (this browser only).

## 10. Loose props and live physics  (`PROPS` in `js/props.js`, pure; `PHYS` in `js/game-2f-physics.js`, game)
`PROPS` follows the module rules above (no THREE, no DOM, seeded randomness) and is tested by `tests/props.test.js`.
```js
PROPS.KINDS -> { box, boxS, ream, bin, bottle, cone }   // each { h, m (kg), and w,d (box-like) or r (round) }, meters
PROPS.plan(model, key, free) -> [{ kind, x, y, z, a, g }]   // 20 to 40 props, the same for the same floor key and model
   free(x, z, r) -> bool: true when a circle of radius r touches no wall, post or furniture (the game asks its collider grid and spotFree)
   y = height of the prop's center (stacked props rest on the ones below), a = yaw (three's rotation.y), g = stack/cluster number
   Paper reams and a bin by each printer, water bottles by the fridge, a bin by the kitchen counter, cones outside restrooms and
   the kitchen, box stacks along `ext`/`int` walls. Kept clear of the spawn point, elevator and exit pads, the coffee pickup,
   ramps, route end points (`dests`) and chairs.
PROPS.ticks(clock = { acc }, dt, step, max) -> steps to run now   // fixed-step accumulator; time beyond `max` steps is dropped
PROPS.span(gridCollider, wallH) -> { y0, y1 } | null              // height of a game grid collider in the physics world
```
`PHYS` is part of the game scope (it uses `mat`/`IG`/`crMerge`, the collider grid, `chairs`, `me`, `bot`, `remotes`):
```js
PHYS.floor()            // called at the end of loadColliders: a world was (re)entered, its props start over
PHYS.clear()            // called by clearRoot: forget the instanced meshes (clearRoot disposed them)
PHYS.build()            // called at the end of buildWorld: plan (if the floor is new), build one instanced mesh per prop kind
PHYS.frame(dt)          // called once per frame() after remoteFrame: fixed 60 Hz steps, at most 3 per frame
PHYS.burst(x, y, z, kind = "card" | "paper" | "confetti") -> 6 | 0   // six pieces fly up, tumble and are gone after 3 s; 0 (and nothing
                                                                     // happens) while the engine isn't running. At most 48 pieces live.
PHYS.blast(x, z, r, v = 3) -> n      // push every prop within r meters outward at up to v m/s; 0 without the engine
PHYS.track(car) / PHYS.untrack(car)  // extra car-like objects { x, y, z, h, kind } that should shove props (the coworkers who get up and walk)
PHYS.ready, PHYS.state ("idle" | "wait" | "loading" | "ready" | "failed"), PHYS.error, PHYS.props, PHYS.stats, PHYS.idle
```
* The engine is `@dimforge/rapier3d-compat` at an exact version (`PHYS.VER`), fetched with a dynamic `import()` from jsDelivr 350 ms after
  the first frame. If the import or the WebAssembly start-up fails (offline, a blocked CDN, a content security policy without
  WebAssembly), `PHYS.state` becomes `"failed"`, one `console.info` line says so, and the props are not shown (nothing would stop a
  car driving through them), so the floors look and play exactly as before. They appear once the engine is running. `#nophys` in the page address turns the engine off on purpose.
* One physics world per entered floor (and one, without props, for the outside): the floor, every collider of the game's grid that
  blocks cars (mask 1) or is a surface (mask 8) as a fixed box or cylinder (desk legs under 6 cm are left out), ramps as a small
  triangle mesh from `groundY`, props as dynamic bodies, chairs and every car (me, the Mailbot, coworkers on this floor,
  `PHYS.track`ed ones) as kinematic bodies that follow the game's own positions. **Props never push back**: `carStep`, the chairs'
  physics and the collider grid are untouched, so races and routes behave the same with or without the engine.
* Props are local to each browser: coworkers do not see your knocked-over boxes. Entering the floor again (or any other) puts them back.
* Cost: nothing is stepped while every prop rests and no car or rolling chair is within 1.8 m of one. Only bodies that moved
  get their instance matrix rewritten.

## 11. Baked light, Blender materials, pre-recorded moments  (`BAKE`, `PBR_DATA`, `FX`; Studio only for the bake)
* `BAKE.world(key, model, kind)` runs at the end of `buildWorld` (before `PHYS.build`). It hashes the world's static geometry
  (the batches HD registers with `BAKE.reg` plus the flat ground pieces) and uses `BAKES[key]` only when the hash matches;
  otherwise realtime Studio. `BAKES[key].f`/`.a` name the world's floor and atlas images in `BAKE_DIR` (`src/assets/bake/`, beside the
  page, named after a hash of their bytes); a world's pair is fetched when the world is entered (a CORS `<img>` is tried when
  `fetch` is refused) and, once a world is lit, the others' bytes in the background. A failed download leaves the world
  realtime until its next visit; an image that can't be decoded keeps it realtime. `BAKE.ready()` resolves once this world's
  bake is applied (or won't be): `goWorld` waits for it behind the fade, up to 0.9 s, the page's loading cover (on from the
  first paint) up to 2.5 s, unless the map is the first screen: then closing the map to 3D waits instead, up to 0.9 s. `BAKE.reveal()` is called as a cover lifts: a bake that arrives after that is kept for the world's next
  visit instead of switching the light (and every shader) in front of the player. `build.py --inline-bakes` puts the images
  in the page as data URLs (the bake tools build that way).
  Anything that moves must not enter that hash: mark its meshes `userData.dyn = true`
  (the physics props and debris, the coins and the power-up boxes do; the figures and chairs are skipped by the capture itself). Full details and re-baking: `src/tools/bake/README.md`.
* On a baked world the sun, fill light and shadow map are off and GTAO is skipped; a hemisphere light measured from the
  bake lights cars, creatures, chairs and the physics props.
* Elsewhere (realtime Studio) `HD.render` draws the sun's shadow map at most once a frame and only when a
  caster inside the sun's shadow box changed its world matrix, instance matrices or visibility, entered or left the box, or the
  sun's view changed (`shadowSig`); a still scene keeps the last map (and a restored WebGL context redraws it). Code that renders
  outside `HD.render` and needs fresh shadows sets `renderer.shadowMap.needsUpdate = true`. Studio's Low and Lowest use a
  smaller map on desktop; on touch devices only Lowest does (`HD.shadowSize()`).
* `placeKit` draws a model's plain opaque parts (standard material without textures or glow) as ONE merged mesh whose vertices
  carry color, roughness and metalness (`rm`), and its LEDs as one more; screens, glass and tinted parts stay separate.
  The merged geometry keeps each part's index range and color in `userData.parts`, so `BAKE.capture` colors the light
  blockers per part as before.
* `PBR_DATA` (`js/pbr-data.js`, from `src/blender/pbr_textures.py` + `src/tools/pack_pbr.py`): tiling albedo, normal and
  roughness sets for concrete, terrazzo, tile, carpet, birch, oak and metal; HD falls back to its canvas finishes without them.
* `FX.crash(x, z, speed, car, isMe)` (from `carStep` on a hit over 2.2 m/s): desk scatter or a coffee splash, replayed from
  Blender tracks with instanced groups; `FX.frame(dt)` from `HD.render`, `FX.clear()` on a new world.

## UI tokens (for EDITOR, which draws its own DOM)
CSS variables on :root (the page's theme is always light): `--ground --ink --muted --glass --glass2 --line --accent --on-accent --chip --btn`,
fonts `--display` (Archivo) and `--mono` (IBM Plex Mono). Buttons in the page use classes `.tb` (tool button) and `.primary`.
Minimum hit target 32 px, visible focus ring `outline:2px solid var(--accent)`, everything keyboard reachable, works at 375 px wide.
