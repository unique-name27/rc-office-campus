// 3rd-person camera collision: runs the game's own camOccList / camGuard (game-3-play.js) on small stub worlds. Checks that a
// wall or a tree trunk behind you pulls the camera in front of it, that the camera rises again but never into a door canopy,
// and that a crown over your head leaves a clear camera alone.
// usage: node src/tests/camera.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'game-3-play.js'), 'utf8');
const i = src.indexOf('/* ---------- 3rd person'), j = src.indexOf('function drivePose', i);
assert(i >= 0 && j > i, 'cannot find the camera code');
// H: interior wall height, FLOOR_H: storey height outside (game-2-world.js)
const C = new Function('H', 'FLOOR_H', '"use strict";let WM=null,WKIND="floor";\n' + src.slice(i, j) + '\n;return{set:(m,k)=>{WM=m;WKIND=k},camGuard,camOccList}')(3, 4.2);

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++ } catch (e) { fail++; console.log('FAIL', name, '\n ', e.message) } }
const near = (a, b, what) => assert(Math.abs(a - b) <= .01, `${what}: ${a.toFixed(3)} not within .01 of ${b}`);
// a car at the origin facing north (-z): drivePose puts the camera 3.6 m behind (+z) and 3.4 m up (indoors under the ceiling, H - .15)
const pose = y => ({ x: 0, y, z: 3.6 });
// camOccList caches by WM: every case gets a fresh model object
const floor = m => C.set(Object.assign({ walls: [], rooms: [], items: [] }, m), 'floor');
const campus = m => C.set(Object.assign({ buildings: [], items: [] }, m), 'campus');

test('a wall 1 m behind: the camera comes in to .22 m before it, then rises to .55 of its height', () => {
  floor({ walls: [{ x1: -5, z1: 1, x2: 5, z2: 1 }] });   // no t: .1 m thick
  const P = pose(2.85); C.camGuard(0, .3, 0, P);
  near(P.z, .73, 'z'); near(P.y, 1.70, 'y'); assert.strictEqual(P.x, 0, 'x');
  const Q = pose(2.85); C.camGuard(0, .3, 0, Q, 2.85);
  near(Q.z, .73, 'z with liftY'); near(Q.y, 2.85, 'y with liftY');
});
test('a tree 2.5 m behind: in front of the trunk and under the crown', () => {
  campus({ items: [{ t: 'tree', x: 0, z: 2.5, h: 6 }] });
  const P = pose(3.4); C.camGuard(0, .3, 0, P);
  near(P.z, 1.95, 'z'); near(P.y, 2.005, 'y');
  assert(P.z < 2.5 - 6 * .055, 'in front of the trunk'); assert(P.y < 6 * .41 - .15, 'under the crown');
});
test('pulled in under a front-door canopy: the camera rises to just under it, not into it', () => {
  campus({ buildings: [{ x: 0, z: 13, w: 20, d: 20, h: 12, floors: 3, door: { x: 0, z: 1.2, a: 0 } }] });
  const P = pose(3.4); C.camGuard(0, .3, 0, P, 3.4);
  near(P.z, 2.78, 'z (before the facade)'); near(P.y, 3.06, 'y (canopy underside less .15)');
  campus({ buildings: [{ x: 0, z: 13, w: 20, d: 20, h: 12, floors: 3, door: { x: 0, z: 1.2, a: 0 } }] });
  const Q = pose(3.4); C.camGuard(0, .3, 0, Q);
  near(Q.z, 2.78, 'z'); near(Q.y, 2.694, 'y (where the line meets the facade)');
});
test('a car under a crown with the camera outside it: the camera stays where it is', () => {
  campus({ items: [{ t: 'tree', x: 1.2, z: 0, h: 6 }] });
  const P = pose(3.4); C.camGuard(0, .3, 0, P);
  assert.deepStrictEqual(P, pose(3.4));
});
test('obstacles on a floor: walls, solid rooms and tall furniture; not shelves or low furniture', () => {
  floor({ walls: [{ x1: 0, z1: 0, x2: 4, z2: 0, h: 3 }], rooms: [{ x: 5, z: 5, w: 2, d: 2, type: 'stairs', solid: true }, { x: 9, z: 9, w: 2, d: 2, type: 'open', solid: true }],
    items: [{ t: 'rack', x: 1, z: 1, w: .6, d: .8, h: 2 }, { t: 'shelf', x: 2, z: 2, w: 1, d: .4, h: 2 }, { t: 'cabinet', x: 3, z: 3, w: 1, d: .5, h: 1.1 }] });
  const O = C.camOccList();
  assert.strictEqual(O.length, 3, 'the wall, the stairs and the rack');
  assert.strictEqual(C.camOccList(), O, 'cached for the same model');
});
console.log(`camera: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
