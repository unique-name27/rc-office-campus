// The 2.5D drive camera: runs the game's own isoYaw / isoLift / isoPose / isoD / isoSpan / isoFit (game-3-play.js, with the
// camOccList obstacles it shares with the 3rd-person camera) on small stub worlds. Checks the quarter-turn rule, that a tall
// wall behind you tips the view up just enough (and a low partition, a glass wall or a tall item you nose into do not), the
// campus buildings, and the camera's distance on a desktop, an upright phone and a phone on its side.
// usage: node src/tests/iso.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'game-3-play.js'), 'utf8');
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); assert(i >= 0 && j > i, 'cannot find ' + from); return src.slice(i, j) };
const code = cut('/* ---------- 3rd person', 'function drivePose') + cut('/* ---------- 2.5D', 'function fovFor');
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// one copy of the camera code per screen (it reads innerWidth / innerHeight and camera.aspect when called)
function load(w = 1920, h = 1080, reduced = false) {
  return new Function('H', 'FLOOR_H', 'angDiff', 'camera', 'BODY_H', 'innerWidth', 'innerHeight', 'REDUCED',
    '"use strict";let WM=null,WKIND="floor",me=null,mode="drive",fly=null,camMode="iso",camYawOff=0;\n' + code +
    '\n;return{set:(m,k)=>{WM=m;WKIND=k},camOccList,isoYaw,isoLift,isoPose,isoSpan,isoD,isoFit,isoNeed,isoTurn,ISO,QTR,get isoS(){return isoS},set isoS(v){isoS=v}}')(
    3, 4.2, angDiff, { aspect: w / h }, { car: .2, dog: .52, cat: .45 }, w, h, reduced);
}
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++ } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message) } }
const near = (a, b, what, eps = .01) => assert(Math.abs(a - b) <= eps, `${what}: ${a.toFixed(4)} not within ${eps} of ${b}`);
const deg = d => d * Math.PI / 180;
const C = load();
const floor = m => C.set(Object.assign({ walls: [], rooms: [], items: [] }, m), 'floor');
const campus = m => C.set(Object.assign({ buildings: [], items: [] }, m), 'campus');
// a car at the origin facing north (-z), the view facing north too (a = 0): the camera is behind it, on the +z side.
// The target point is the car's upper body (.75 of its .2 m height), the look point .64 m ahead.
const D = C.isoD(), E0 = C.ISO.e, step = k => C.ISO.e + (C.ISO.eMax - C.ISO.e) * k / 6;
const lift = () => C.isoLift(C.camOccList(), 0, .15, 0, 0, 0, -.64, 0, D);
const wallAt = (z, extra) => floor({ walls: [Object.assign({ x1: -6, z1: z, x2: 6, z2: z, h: 3 }, extra || {})] });

test('the quarter the view faces: it holds until you are more than 60 degrees off it, then takes the nearest one', () => {
  assert.strictEqual(C.isoYaw(0, deg(50), C.ISO.turn), 0, '50 degrees off: stays');
  near(C.isoYaw(0, deg(70), C.ISO.turn), Math.PI / 2, '70 degrees off: turns a quarter');
  near(C.isoYaw(Math.PI / 2, deg(40), C.ISO.turn), Math.PI / 2, '50 degrees off the east quarter: stays');
  near(C.isoYaw(0, Math.PI, C.ISO.turn), Math.PI, 'turned right round: faces the other way');
  near(C.isoYaw(2 * Math.PI, 2 * Math.PI + .2, C.ISO.turn), 2 * Math.PI, 'past a full turn (headings are not wrapped)');
  near(C.isoYaw(-.1, -deg(80), C.ISO.turn), -Math.PI / 2, 'turning the other way');
  const R = load(1920, 1080, true);
  assert.strictEqual(R.isoYaw(0, Math.PI, R.isoTurn()), 0, 'reduced motion: the view never turns by itself');
});
test('the camera distance: 8 m of floor across the short side, more on an upright phone, wider outside', () => {
  near(D, 17.33, '16:9 desktop');
  near(load(375, 812).isoD(), 24.76, 'upright phone (the .7 floor on the aspect)');
  const L = load(812, 375);
  near(L.isoSpan(), 6.4, 'a phone on its side shows a little less');
  campus({}); near(C.isoD(), 25.99, 'outside: 1.5 times the floor'); floor({});
  near(C.isoFit(), 8.53, 'the shadow fit at the default zoom (under 10: the sharp 16 m shadow band)');
  C.isoS = C.ISO.sMin; near(C.isoD(), 9.75, 'zoomed in all the way'); C.isoS = C.ISO.s;
});
test('the pose: D from the look point, up at e, behind along the view yaw', () => {
  const P = { set(x, y, z) { this.x = x; this.y = y; this.z = z } }, L = { set(x, y, z) { this.x = x; this.y = y; this.z = z } };
  for (const a of [0, Math.PI / 2, -Math.PI / 2, Math.PI, .7]) {
    C.isoPose({ x: 2, y: 0, z: -1 }, a, E0, D, .64, P, L);
    near(Math.hypot(P.x - L.x, P.y - L.y, P.z - L.z), D, 'distance at yaw ' + a);
    near(angDiff(Math.atan2(-(L.x - P.x), -(L.z - P.z)), a), 0, 'it looks along the yaw ' + a);
    near(Math.atan2(P.y - L.y, Math.hypot(P.x - L.x, P.z - L.z)), E0, 'elevation at yaw ' + a);
  }
  // straight up at eMax would flip lookAt: the camera stays at least .5 m behind the look point in plan at every zoom and screen
  for (const [w, h] of [[1920, 1080], [375, 812], [812, 375], [1080, 1920]]) {
    const Z = load(w, h); Z.isoS = Z.ISO.sMin;
    const d = Z.isoD(); Z.isoPose({ x: 0, y: 0, z: 0 }, 0, Z.ISO.eMax, d, .36, P, L);
    assert(Math.hypot(P.x - L.x, P.z - L.z) > .5, `plan offset at eMax on ${w}x${h}`);
  }
});
test('nothing behind you: the view stays at 55 degrees', () => {
  floor({}); near(lift(), E0, 'empty floor');
  wallAt(-1); near(lift(), E0, 'a wall in front of you does not count');
});
test('a 3 m wall 1 m behind you tips the view up just enough to see over it', () => {
  wallAt(1); const e = lift();
  near(e, step(4), 'the lowest of the 7 steps that clears it (75 degrees)');
  wallAt(1); assert(C.isoLift(C.camOccList(), 0, .15, 0, 0, 0, -.64, Math.PI, D) === E0, 'facing the other way, the wall is in front: no lift');
});
test('the same wall 2.2 m behind: already seen over at 55 degrees', () => { wallAt(2.2); near(lift(), E0, '2.2 m') });
test('as the wall moves away the view never tips up more', () => {
  let last = Infinity;
  for (let z = .3; z <= 4; z += .1) { wallAt(z); const e = lift(); assert(e <= last + 1e-9, `at ${z.toFixed(1)} m: ${e} after ${last}`); last = e }
  assert.strictEqual(last, E0, 'far enough away: no lift');
});
test('looked through or left to the hatch: a glass wall, a 1.3 m partition, a 1.8 m cabinet', () => {
  wallAt(1, { kind: 'glass' }); near(lift(), E0, 'glass');
  wallAt(.5, { kind: 'part', h: 1.3 }); near(lift(), E0, 'cubicle partition');
  floor({ items: [{ t: 'cabinet', x: 0, z: .8, w: 1.2, d: .5, h: 1.8 }] }); near(lift(), E0, 'cabinet under 2 m');
});
test('a 2.2 m rack right behind you tips the view up; nosing into its box does not snap it straight down', () => {
  floor({ items: [{ t: 'rack', x: 0, z: .8, w: .6, d: .8, h: 2.2 }] });
  const e = lift(); assert(e > E0 && e < C.ISO.eMax, 'lifted, not to the top: ' + e);
  floor({ items: [{ t: 'rack', x: 0, z: 0, w: .6, d: 1, h: 2.2 }] }); near(lift(), E0, 'inside its footprint (like camGuard: only a building door recess counts)');
  floor({ rooms: [{ x: 0, z: 2, w: 3, d: 2, type: 'stairs', solid: true }] }); assert(lift() > E0, 'a solid room behind you counts');
});
test('outside: a 4-storey building behind you, its door recess, trees, poles and canopies', () => {
  const Dc = (campus({}), C.isoD()), L = () => C.isoLift(C.camOccList(), 0, .15, 0, 0, 0, -.96, 0, Dc);
  campus({ buildings: [{ x: 0, z: 14, w: 20, d: 20, h: 16.8, floors: 4 }] });
  const e = L(); assert(e > E0 && e < C.ISO.eMax, '4 m in front of the facade: lifted, not to the top: ' + e);
  const camY = Dc * Math.sin(e), camZ = -.96 + Dc * Math.cos(e);
  assert(camZ < 4 || camY > 16.8, `the camera is in front of the facade or over the roof (z ${camZ.toFixed(2)}, y ${camY.toFixed(2)})`);
  campus({ buildings: [{ x: 0, z: 0, w: 20, d: 20, h: 16.8, floors: 4 }] }); near(L(), C.ISO.eMax, 'in a door recess: as high as it goes');
  campus({ items: [{ t: 'tree', x: 0, z: 3, h: 6 }, { t: 'lamp', x: 0, z: 1.5, h: 4 }, { t: 'flag', x: 0, z: 2, h: 7 }] });
  near(L(), E0, 'a tree, a lamp post and a flag pole');
  campus({ buildings: [{ x: 0, z: 30, w: 20, d: 20, h: 16.8, floors: 4, door: { x: 0, z: 1.5, a: 0 } }] });
  near(L(), E0, 'a building far behind you, and its door canopy over the path');
});
test('isoNeed reads the avatar\'s height: a cat looks over what the low RC car cannot', () => {
  wallAt(1.4);
  const car = C.isoNeed({ kind: 'car', x: 0, y: 0, z: 0 }, 0, D, .64), cat = C.isoNeed({ kind: 'cat', x: 0, y: 0, z: 0 }, 0, D, .64);
  assert(cat <= car, `cat ${cat} vs car ${car}`);
  const up = C.isoNeed({ kind: 'cat', x: 0, y: 1, z: 0 }, 0, D, .64); assert(up <= cat, 'up on a desk it sees over more');
});
console.log(`iso: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
