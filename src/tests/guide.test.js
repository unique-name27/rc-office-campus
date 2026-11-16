// GUIDE tests: node src/tests/guide.test.js   (single process, < 2 s)
// Synthetic routes pin the wording rules (the left/right sign, smoothing, landmarks, hand-overs, arrivals);
// then every room and 30 desks on the demo campus, from both front doors, through NAV.plan the way the game does.
'use strict';
const T_START = performance.now();
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const load = require('./load');
const GUIDE = load('guide.js', 'GUIDE');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String((e && e.stack) || e).split('\n').slice(0, 5).join('\n     ')); }
}
const info = s => console.log('     ' + s);
const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ` expected ${b}, got ${a}`);
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));   // game-1-core.js
const yaw = (dx, dz) => Math.atan2(-dx, -dz);                              // SPEC yaw: forward = (-sin a, -cos a)
const DOT = ' · ';
const BAD = /undefined|NaN|null|\[object|\s\s|^\s|\s$/;
const EMPTY = { len: 0, mins: 0, rides: 0, legs: [], steps: [], summary: '' };

/* ---------- synthetic routes ---------- */
// a path from p0 heading b0 (map bearing in degrees, 0 = north = up), then moves = [len, turn (+ right), len, turn, ..., len]
function walk(p0, b0, moves) {
  const pts = [[p0[0], p0[1]]]; let b = b0 * Math.PI / 180, x = p0[0], z = p0[1];
  for (let i = 0; i < moves.length; i++) {
    if (i % 2) { b += moves[i] * Math.PI / 180; continue; }
    x += Math.sin(b) * moves[i]; z -= Math.cos(b) * moves[i]; pts.push([x, z]);
  }
  return pts;
}
const arc = pts => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const leg = (w, pts, end) => ({ w, pts, len: arc(pts), end });
const ARRIVE = { kind: 'dest', label: 'Arrive at destination' };
const one = (pts, w = 'B1-3') => ({ legs: [leg(w, pts, ARRIVE)], len: arc(pts) });
const floor = (key, o = {}) => Object.assign({ key, rooms: [], areas: [], desks: [], people: [], elevators: [], exit: null, dests: [] }, o);
const room = (id, type, name, x, z, w, d, door = null) => ({ id, type, name, x, z, w, d, door, solid: false });
const ctx = (models, to, a, label) => ({ model: k => models[k] || null, place: k => 'Place ' + k, short: k => 'Short ' + k, to: to || {}, from: { label: label || '', a: a === undefined ? null : a } });
const turns = g => g.steps.filter(s => s.k === 'turn');
const kinds = g => g.steps.map(s => s.k).join(',');
// every string is a clean sentence, every number finite, n runs 1..N, s ascends within each leg
function sane(g) {
  for (const k of ['len', 'mins', 'rides']) assert.ok(Number.isFinite(g[k]), k);
  assert.ok(typeof g.summary === 'string' && !(g.summary && BAD.test(g.summary)), 'summary ' + JSON.stringify(g.summary));
  assert.deepEqual(g.steps, g.legs.flatMap(l => l.steps), 'flat steps = the legs in order');
  g.steps.forEach((s, i) => {
    assert.equal(s.n, i + 1, 'n runs 1..N');
    assert.ok(s.text.length > 0 && !BAD.test(s.text), 'text ' + JSON.stringify(s.text));
    assert.ok(s.short.length > 0 && s.short.length <= GUIDE.K.short && !BAD.test(s.short), 'short ' + JSON.stringify(s.short));
    assert.ok(typeof s.sub === 'string' && !(s.sub && BAD.test(s.sub)), 'sub ' + JSON.stringify(s.sub));
    assert.ok(typeof s.distText === 'string' && !(s.distText && BAD.test(s.distText)), 'distText');
    for (const v of [s.s, s.dist, s.deg, s.at[0], s.at[1]]) assert.ok(Number.isFinite(v), 'finite ' + JSON.stringify(s));
    assert.ok(s.head === null || Number.isFinite(s.head));
    assert.ok(['left', 'right', 'ahead', 'behind', null].includes(s.side), 'side ' + s.side);
    assert.ok(['start', 'turn', 'pass', 'elev', 'exit', 'enter', 'arrive', 'here'].includes(s.k), 'k ' + s.k);
    assert.ok(s.lm === null || (typeof s.lm.name === 'string' && s.lm.name && !BAD.test(s.lm.name)), 'lm');
  });
  for (const l of g.legs) {
    assert.ok(typeof l.place === 'string' && typeof l.short === 'string' && typeof l.from === 'string' && Number.isFinite(l.len));
    assert.ok(!(l.place && BAD.test(l.place)) && !(l.from && BAD.test(l.from)), 'leg names');
    for (let i = 0; i < l.steps.length; i++) {
      const s = l.steps[i];
      assert.equal(s.li, l.li);
      assert.ok(s.s >= 0 && s.s <= l.len + 0.01, `s ${s.s} on a ${l.len} m leg`);
      if (i) assert.ok(s.s >= l.steps[i - 1].s, 's ascends within a leg');
    }
  }
  return g;
}

/* ================= the sign rule ================= */
test('sign rule: turn() > 0 is a RIGHT turn (+x east = right, +z south = down)', () => {
  near(GUIDE.turn([0, -1], [1, 0]), 90, 1e-9, 'north then east');
  near(GUIDE.turn([0, -1], [-1, 0]), -90, 1e-9, 'north then west');
  near(GUIDE.turn([1, 0], [0, 1]), 90, 1e-9, 'east then south');
  near(GUIDE.turn({ x: 0, z: -1 }, { x: 1, z: 0 }), 90, 1e-9, '{x,z} works too');
  for (const j of [[[0, 0], [1, 0]], [[NaN, 1], [1, 0]], [null, [1, 0]], ['x', 5]]) assert.equal(GUIDE.turn(...j), 0);
  const R = mulberry32(16);
  for (let i = 0; i < 16; i++) {
    const a = (R() * 2 - 1) * Math.PI, b = (R() * 2 - 1) * Math.PI;
    near(GUIDE.turn([-Math.sin(a), -Math.cos(a)], [-Math.sin(b), -Math.cos(b)]), -angDiff(a, b) * 180 / Math.PI, 1e-9, `pair ${i}`);
  }
});

test('L-shaped routes turn the right way round', () => {
  const cases = [[walk([0, 0], 0, [10, 90, 10]), 'Turn right', 'right'], [walk([0, 0], 0, [10, -90, 10]), 'Turn left', 'left'],
    [walk([0, 0], 90, [10, 90, 10]), 'Turn right', 'right']];
  near(cases[2][0][2][1], 10, 1e-9, 'east then south really ends south');
  for (const [pts, word, side] of cases) {
    const g = sane(GUIDE.build(one(pts), ctx({})));
    assert.equal(kinds(g), 'start,turn,arrive');
    const t = turns(g)[0];
    assert.equal(t.text, word);
    assert.equal(t.side, side);
    near(Math.abs(t.deg), 90, 0.5);
    near(t.s, 10, 1e-9, 'the turn sits at its vertex');
    near(t.dist, 10, 1e-9); assert.equal(t.distText, 'about 10 m');
  }
});

/* ================= smoothing ================= */
test('smoothing: the measured doorway jogs [11.6, .8, 11.1, .8, 1.9] give at most one maneuver', () => {
  const pts = walk([0, 0], 0, [11.6, -57, 0.8, 38, 11.1, -38, 0.8, 49, 1.9]);
  const C = GUIDE._t.clean(pts), G = GUIDE._t.groups(C);
  assert.equal(C.P.length, 6);
  assert.ok(G.length <= 2, 'jogs within 2.5 m group: ' + JSON.stringify(G));
  const g = sane(GUIDE.build(one(pts), ctx({})));
  assert.ok(turns(g).length <= 1, kinds(g) + ' ' + g.steps.map(s => s.text).join(' / '));
  assert.equal(g.steps[g.steps.length - 1].k, 'arrive');
});

test('smoothing: two 45 degree bends 1 m apart are one ~90 degree Turn', () => {
  const g = sane(GUIDE.build(one(walk([0, 0], 0, [10, 45, 1, 45, 10])), ctx({})));
  const t = turns(g);
  assert.equal(t.length, 1, kinds(g));
  near(t[0].deg, 90, 1);
  assert.equal(t[0].text, 'Turn right');
});

test('smoothing: a 1.3 m tail at 70 degrees folds into the arrival; bends under 25 degrees are dropped', () => {
  let g = sane(GUIDE.build(one(walk([0, 0], 0, [10, 70, 1.3])), ctx({})));
  assert.equal(kinds(g), 'start,arrive');
  g = sane(GUIDE.build(one(walk([0, 0], 0, [10, 20, 10])), ctx({})));
  assert.equal(kinds(g), 'start,arrive');
  g = sane(GUIDE.build(one(walk([0, 0], 0, [1, 80, 12])), ctx({})));
  assert.equal(kinds(g), 'start,arrive', 'a bend in the first 2 m folds into the start');
});

test('verbs by angle: Bear, Turn, Make a sharp, Turn around', () => {
  for (const [deg, word] of [[40, 'Bear right'], [-40, 'Bear left'], [-100, 'Turn left'], [140, 'Make a sharp right'], [-150, 'Make a sharp left'], [175, 'Turn around']]) {
    const g = sane(GUIDE.build(one(walk([0, 0], 0, [10, deg, 10])), ctx({})));
    assert.equal(turns(g).length, 1, deg + ': ' + kinds(g));
    assert.equal(turns(g)[0].text, word, String(deg));
  }
});

/* ================= hand-overs ================= */
const elevRoom = (name, id = 'e1') => room(id, 'elevator', name, 6, -3, 2.4, 2.4, 'w');
const elevAt = (id = 'e1') => ({ id, x: 6, z: -3, a: Math.PI / 2, pad: { x: 3.5, z: -3, r: 1 } });   // doors face west
function rideCase(fromKey, toKey, name, toPts) {
  const M = { [fromKey]: floor(fromKey, { rooms: name === undefined ? [] : [elevRoom(name)], elevators: [elevAt()] }),
    [toKey]: floor(toKey, { rooms: name === undefined ? [] : [elevRoom(name)], elevators: [elevAt()] }) };
  const plan = { legs: [leg(fromKey, [[3.5, -3], [3.5, -3]], { kind: 'elev', to: toKey, elev: 'e1', label: 'Take the elevator to Floor 3' }),
    leg(toKey, toPts || walk([3.5, -3], 270, [12]), ARRIVE)] };
  return sane(GUIDE.build(plan, ctx(M)));
}

test('a zero-length elevator leg is exactly one step: Take Elevator A up / down to Floor N', () => {
  let g = rideCase('B1-1', 'B1-3', 'Elevator A');
  assert.equal(g.legs[0].steps.length, 1);
  const e = g.legs[0].steps[0];
  assert.equal(e.k, 'elev'); assert.equal(e.text, 'Take Elevator A up to Floor 3');
  assert.equal(e.short, 'Elevator A up to Floor 3'); assert.equal(e.sub, 'Place B1-3');
  assert.deepEqual(e.lm, { kind: 'elevator', id: 'e1', name: 'Elevator A' });
  assert.equal(g.rides, 1);
  assert.match(g.summary, /via Elevator A to Floor 3$/);
  // the next leg starts at the pad facing out of the doors (west), and walks west
  assert.equal(g.legs[1].from, 'Elevator A'); near(g.legs[1].a, Math.PI / 2);
  assert.equal(g.legs[1].steps[0].text, 'Step out and go straight about 10 m');
  assert.equal(g.legs[1].steps[0].sub, 'From Elevator A');
  g = rideCase('B1-1', 'B1-3', 'Elevator A', walk([3.5, -3], 0, [12]));
  assert.equal(g.legs[1].steps[0].text, 'Step out, turn right and go about 10 m', 'facing west, north is on your right');
  g = rideCase('B1-4', 'B1-2', 'Elevator A');
  assert.equal(g.legs[0].steps[0].text, 'Take Elevator A down to Floor 2');
  assert.equal(g.legs[0].steps[0].short, 'Elevator A down to Floor 2');
});

test('elevator names: a missing room or a raw id is "the elevator"', () => {
  assert.equal(rideCase('B1-1', 'B1-3', undefined).steps[0].text, 'Take the elevator up to Floor 3');
  assert.equal(rideCase('B1-1', 'B1-3', 'e1').steps[0].text, 'Take the elevator up to Floor 3');
  assert.equal(rideCase('B1-1', 'B1-3', 'Elevator').steps[0].text, 'Take the elevator up to Floor 3', 'a blank floor names it just "Elevator"');
  assert.equal(rideCase('B1-1', 'B1-3', '').steps[0].text, 'Take the elevator up to Floor 3');
  const P = GUIDE._t.elevPhrase;
  assert.equal(P('Elevator B', 'e2'), 'Elevator B'); assert.equal(P('Lift 2', 'e2'), 'Lift 2');
  assert.equal(P('North', 'e2'), 'the North elevator'); assert.equal(P('E2', 'e2'), 'the elevator'); assert.equal(P('lifts', 'x'), 'the elevator');
  const g = rideCase('B1-1', 'B1-3', undefined);
  assert.equal(g.legs[1].from, 'the elevator');
  assert.equal(g.steps[0].short, 'Elevator up to Floor 3');
});

test('between buildings: out the front door through the Lobby, past the Flagpoles, into Building 2', () => {
  const campus = { key: 'campus', buildings: [
    { id: 'B1', name: 'Building 1', short: 'B1', x: -40, z: 0, w: 30, d: 20, floors: 4, door: { x: -40, z: 11.2, a: Math.PI, r: 1.2 } },
    { id: 'B2', name: 'Building 2', short: 'B2', x: 40, z: 0, w: 30, d: 20, floors: 4, door: { x: 40, z: 11.2, a: Math.PI, r: 1.2 } }],
    areas: [], dests: [{ id: 'bldg:B1', kind: 'amenity', name: 'Building 1 entrance', x: -40, z: 11.2, a: 0 }, { id: 'plaza', kind: 'amenity', name: 'Flagpoles', x: 0, z: 16, a: Math.PI }] };
  const exit = { x: 0, z: 8.8, a: Math.PI, r: 1.2 };
  const M = { campus, 'B1-1': floor('B1-1', { rooms: [room('lob', 'lobby', 'Lobby', 0, 6, 8, 6, 's')], exit }),
    'B2-1': floor('B2-1', { rooms: [room('c1', 'conf', 'Silicon', 3, -6, 4, 4, 'w')], exit }) };
  const plan = { legs: [
    leg('B1-1', [[0, -6], [0, 8.8]], { kind: 'exit', to: 'campus', label: 'Head outside' }),
    leg('campus', [[-40, 11.2], [-40, 14], [40, 14], [40, 11.2]], { kind: 'enter', to: 'B2-1', label: 'Go into Building 2' }),
    leg('B2-1', [[0, 8.8], [0, -6]], ARRIVE)] };
  const to = { w: 'B2-1', kind: 'room', id: 'room:c1', name: 'Silicon', sub: 'Conference', x: 0, z: -6, a: -Math.PI / 2 };
  const g = sane(GUIDE.build(plan, ctx(M, to, Math.PI)));
  assert.deepEqual(g.steps.map(s => s.k), ['start', 'exit', 'start', 'enter', 'start', 'arrive']);
  assert.equal(g.steps[0].text, 'Go straight about 15 m', 'facing south toward the door');
  assert.equal(g.steps[1].text, 'Go out the front door through the Lobby');
  assert.equal(g.steps[1].sub, 'Place campus');
  assert.equal(g.steps[2].text, 'Walk past the Flagpoles to Building 2, about 90 m');
  assert.equal(g.steps[2].short, 'Walk to Building 2');
  assert.equal(g.steps[3].text, 'Go into Building 2'); assert.deepEqual(g.steps[3].lm, { kind: 'building', id: 'bldg:B2', name: 'Building 2' });
  assert.equal(g.steps[4].text, 'Go straight about 15 m', 'inside the door you face in (exit.a + PI)');
  assert.equal(g.steps[5].text, 'Silicon is on your right'); assert.equal(g.steps[5].sub, 'Conference');
  assert.deepEqual(g.legs.map(l => l.from), ['', 'Building 1 front door', 'the front door']);
  near(g.legs[1].a, Math.PI); near(g.legs[2].a, 0);
  assert.equal(g.rides, 0);
  assert.match(g.summary, /^\d+ m, about 2 minutes, 6 steps, via Building 2$/);
  assert.equal(GUIDE.next(g, 1, 0), g.steps[2], 'outside, the walk to the next building shows first');
  assert.equal(GUIDE.next(g, 1, 2), g.steps[2], 'and stays up while you come out of the door (goOutside puts you 1.7 m out)');
  assert.equal(GUIDE.next(g, 1, GUIDE.K.hold + 0.1), g.steps[3]);
  // with no heading the start does not head toward the front door the next step goes out of
  const h = sane(GUIDE.build(plan, ctx(M, to)));
  assert.equal(h.steps[0].text, 'Head south (down the map) for about 15 m');
  assert.equal(h.steps[0].lm, null);
  // no lobby by the door: just the front door
  const M2 = Object.assign({}, M, { 'B1-1': floor('B1-1', { exit }) });
  assert.equal(GUIDE.build(plan, ctx(M2, to)).steps[1].text, 'Go out the front door');
});

/* ================= junk ================= */
test('junk never throws and never says undefined, NaN or null', () => {
  for (const p of [null, undefined, 5, 'x', [], {}, { legs: [] }, { legs: 'x' }]) assert.deepEqual(GUIDE.build(p, ctx({})), EMPTY);
  const good = one(walk([0, 0], 0, [10, 90, 10]));
  const M = { 'B1-3': floor('B1-3', { rooms: [room('k', 'kitchen', 'Kitchen', 2, -10, 2, 2, 's')] }) };
  const thrower = { model() { throw new Error('x'); }, place() { throw new Error('x'); }, short() { throw new Error('x'); }, to: {}, from: {} };
  const ctxs = [undefined, null, 'x', {}, { model: 5, place: null }, thrower, ctx({}), ctx(M),
    ctx(M, 'x'), ctx(M, { kind: 'desk', id: 5, di: 99 }), ctx(M, { kind: 'desk', id: 'desk:nope', name: '   ' }), ctx(M, { kind: 'room', id: 'room:nope', a: NaN }),
    ctx(M, null, 'x', null), ctx(M, { name: { a: 1 }, id: [] }, Infinity, { x: 1 }),
    { model: () => ({ rooms: 'x', areas: [null, 5], desks: [{ team: 'T', x: NaN }], elevators: 7, exit: 'x', buildings: null }), place: () => 7, short: () => ({}) }];
  const plans = [good,
    { legs: [null] }, { legs: [{}] }, { legs: [{ w: 5, pts: 'x', end: 7 }] },
    { legs: [leg('B1-3', [[1, 1]], ARRIVE)] },                                     // 1-point pts
    { legs: [{ w: 'B1-3', pts: [[NaN, 0], [0, NaN], [Infinity, 1], 'x', null], end: ARRIVE }] },  // nothing usable
    { legs: [{ w: 'B1-3', pts: [[0, 0], [NaN, 5], { x: 0, z: -10 }, [10, -10], [10, -10.01]], end: ARRIVE }] },  // NaN, {x,z}, a near-duplicate end
    { legs: [leg('B1-3', [[0, 0], [1e308, 1e308], [-1e308, 0]], ARRIVE)] },          // overflow
    { legs: [leg('B1-3', walk([0, 0], 0, [10]), { kind: 'elev', to: 7, elev: {} }), leg('zz', walk([0, 0], 0, [5]), { kind: 'dest' })] },
    { legs: [leg('B1-3', walk([0, 0], 0, [10]), { kind: 'warp', label: 'Jump in' }), leg('B1-4', walk([0, 0], 0, [5]), { kind: 'exit' })] },
    { legs: [leg('-3', walk([0, 0], 0, [10]), { kind: 'enter', to: '-1' }), leg('-1', [[0, 0]], { kind: 'dest' })] },
    { legs: [leg('B1-3', walk([0, 0], 0, [10]), { kind: 'dest' }), leg('B1-4', walk([0, 0], 0, [5]), ARRIVE)] }];
  let n = 0;
  for (const p of plans) for (const c of ctxs) { const g = GUIDE.build(p, c); if (g.steps.length) sane(g); else assert.deepEqual(g, EMPTY); n++; }
  assert.ok(n > 100);
  assert.equal(GUIDE.build({ legs: [leg('B1-3', [[1, 1]], ARRIVE)] }, ctx({})).steps[0].text, "You're already here", 'a one-point last leg is "here"');
  // legs with not one usable point are junk, not "You're already here" at [0, 0]
  for (const p of [{ legs: [null] }, { legs: [{}] }, { legs: [{ w: 5, pts: 'x', end: 7 }] }, { legs: [{ w: 'B1-3', pts: [[NaN, 0]], end: ARRIVE }] },
    { legs: [{ w: 'B1-3', pts: [], end: { kind: 'elev', to: 'B1-4', elev: 'e1' } }, { w: 'B1-4', pts: [[NaN, 1]], end: ARRIVE }] }])
    for (const c of [{}, ctx({}, { kind: 'room', id: 'room:x', name: 'Gallium', x: 1, z: 2 })]) assert.deepEqual(GUIDE.build(p, c), EMPTY, JSON.stringify(p));
  const g = GUIDE.build({ legs: [leg('B1-3', walk([0, 0], 0, [10]), { kind: 'warp', label: 'Jump in' }), leg('B1-4', walk([0, 0], 0, [5]), ARRIVE)] }, ctx({}));
  assert.equal(g.steps[1].text, 'Jump in', 'an unknown hand-over keeps its label');
  for (const j of [[null, 0, 0], [{}, 0, 0], [{ legs: 'x' }], [g, NaN, NaN], [g, -3, 'x'], [g, 99, 0]]) assert.doesNotThrow(() => GUIDE.next(...j));
  assert.equal(GUIDE.next(null, 0, 0), null);
  assert.equal(GUIDE.next(g, 99, 0), null);
  assert.equal(GUIDE.next(g, NaN, NaN), g.steps[0], 'junk li / along read as 0 (the start: head north)');
  assert.deepEqual(GUIDE.landmarks(null), []); assert.deepEqual(GUIDE.landmarks({ rooms: [null, { type: '__proto__', x: 0, z: 0, w: 1, d: 1 }, { type: 'constructor', name: 'x', x: 0, z: 0, w: 1, d: 1 }] }), []);
});

/* ================= arrivals ================= */
test('arrival heading north: right, left, straight ahead, just behind you', () => {
  const pts = walk([0, 0], 0, [10]);   // ends at (0, -10)
  for (const [tx, tz, side, words] of [[1, -10, 'right', 'is on your right'], [-1, -10, 'left', 'is on your left'], [0, -11, 'ahead', 'is straight ahead'], [0, -9, 'behind', 'is just behind you']]) {
    const M = { 'B1-3': floor('B1-3', { desks: [{ id: '3-114', x: tx, z: tz, a: 0, team: 'Digital Design', person: 0 }], people: [{ name: 'Sam Rivera', team: 'Digital Design', desk: 0 }] }) };
    const to = { w: 'B1-3', kind: 'desk', id: 'desk:3-114', di: 0, name: 'Sam Rivera', team: 'Digital Design', x: 0, z: -10, a: 0 };
    const a = sane(GUIDE.build(one(pts), ctx(M, to))).steps.pop();
    assert.equal(a.k, 'arrive'); assert.equal(a.side, side);
    assert.equal(a.text, "Sam Rivera's desk " + words);
    assert.equal(a.sub, 'Desk 3-114' + DOT + 'Digital Design');
  }
  const M = { 'B1-3': floor('B1-3', { desks: [{ id: '3-115', x: -1, z: -10, a: 0, team: 'Layout', person: 0 }] }) };
  let a = GUIDE.build(one(pts), ctx(M, { kind: 'desk', id: 'desk:3-115', di: 0, name: 'Chris', a: 0 })).steps.pop();
  assert.equal(a.text, "Chris' desk is on your left", 'names ending in s get a bare apostrophe');
  assert.equal(a.short, "Chris' desk on your left");
  a = GUIDE.build(one(pts), ctx(M, { kind: 'desk', id: 'desk:3-115', di: 7, name: 'Open desk' })).steps.pop();
  assert.equal(a.text, 'Desk 3-115 is on your left', 'the desk found by id when di is stale; an open desk goes by its number');
  // no model: the Find entry's facing (east here) is where the thing is
  a = GUIDE.build(one(pts), ctx({}, { kind: 'desk', id: 'desk:9', name: 'Ana Silva', a: -Math.PI / 2 })).steps.pop();
  assert.equal(a.text, "Ana Silva's desk is on your right");
  a = GUIDE.build(one(pts), ctx({}, { kind: 'room', id: 'room:x', name: 'Gallium' })).steps.pop();
  assert.equal(a.text, "You've arrived at Gallium", 'no side known');
});

test('arrival names: rooms by their doors, the Kitchen, the Restrooms are', () => {
  const pts = walk([0, 0], 0, [10]);
  const M = { 'B1-3': floor('B1-3', { rooms: [room('c11', 'conf', 'Silicon', 2.5, -10, 3, 4, 'w'), room('rr', 'restroom', 'Restrooms', -2.5, -10, 3, 4, 'e'),
    room('srv', 'server', 'IDF', 0, -13, 3, 2, 's'), room('cafe', 'kitchen', 'Fab Café', 0, -7, 3, 2, 'n')], dests: [{ id: 'room:c11', sub: 'Conference · 14 seats' }] }) };
  const at = to => GUIDE.build(one(pts), ctx(M, to)).steps.pop();
  let a = at({ kind: 'room', id: 'room:c11', name: 'Silicon', sub: 'ignored when the model has it' });
  assert.equal(a.text, 'Silicon is on your right'); assert.equal(a.sub, 'Conference · 14 seats');
  assert.equal(at({ kind: 'amenity', id: 'room:rr', name: 'Restrooms' }).text, 'The Restrooms are on your left');
  assert.equal(at({ kind: 'room', id: 'room:srv', name: 'IDF' }).text, 'The IDF room is straight ahead');
  assert.equal(at({ kind: 'room', id: 'room:cafe', name: 'Fab Café' }).text, 'Fab Café is just behind you');
  assert.equal(at({ w: 'campus', kind: 'amenity', id: 'plaza', name: 'Flagpoles', a: Math.PI / 2 }).text, 'The Flagpoles are on your left');
});

test('here: a zero-length last leg says where the thing is from where you stand', () => {
  const M = { 'B1-3': floor('B1-3', { desks: [{ id: '3-114', x: 4, z: 3, a: 0, person: 0 }] }) };
  const to = { kind: 'desk', id: 'desk:3-114', di: 0, name: 'Sam Rivera' };
  let g = sane(GUIDE.build(one([[3, 3], [3, 3]]), ctx(M, to, 0)));
  assert.equal(kinds(g), 'here');
  assert.equal(g.steps[0].text, "Sam Rivera's desk is right here, on your right");
  g = sane(GUIDE.build(one([[3, 3], [3, 3]]), ctx(M, to)));
  assert.equal(g.steps[0].text, "Sam Rivera's desk is right here", 'no heading, no side');
  assert.match(g.summary, /^0 m, about 1 minute, 1 step$/);
});

/* ================= landmarks and the start ================= */
const NE = walk([0, 0], 0, [10, 90, 10]);   // north to (0,-10), then east
test('landmarks: a team zone says "in the X area" (and "at" when you are beside it)', () => {
  let M = { 'B1-3': floor('B1-3', { areas: [{ kind: 'carpet', team: 'Digital Design', x: 0, z: -10, w: 8, d: 8, color: '#3E7CB1' }] }) };
  let t = turns(sane(GUIDE.build(one(NE), ctx(M, null, 0))))[0];
  assert.equal(t.text, 'Turn right in the Digital Design area');
  assert.deepEqual(t.lm, { kind: 'team', id: 'area:0', name: 'Digital Design' });
  assert.equal(t.short, 'Turn right');   // too long for a status line with the area
  M = { 'B1-3': floor('B1-3', { areas: [{ kind: 'carpet', team: 'Layout', x: -5, z: -10, w: 6, d: 6 }] }) };
  assert.equal(turns(GUIDE.build(one(NE), ctx(M, null, 0)))[0].text, 'Turn right at the Layout area');
  // with no heading the start heads toward the area, and the turn right after it does not name it again
  M = { 'B1-3': floor('B1-3', { areas: [{ kind: 'carpet', team: 'Digital Design', x: 0, z: -10, w: 8, d: 8 }] }) };
  assert.deepEqual(GUIDE.build(one(NE), ctx(M)).steps.map(s => s.text), ['Head toward the Digital Design area for about 10 m', 'Turn right', 'Arrive at destination']);
});

test('landmarks: zone-less floors name same-team desk clusters of 3 or more', () => {
  const desk = (id, x, z, team) => ({ id, x, z, a: 0, w: 1.6, dd: .8, team, person: -1 });
  const three = [desk('1', -2, -12, 'Verification'), desk('2', -2, -13.5, 'Verification'), desk('3', -2, -15, 'Verification')];
  let M = floor('B1-3', { desks: three.concat([desk('9', 20, 20, 'Verification')]) });
  const L = GUIDE.landmarks(M);
  assert.equal(L.length, 1); assert.equal(L[0].kind, 'desks'); assert.equal(L[0].the, 'the Verification desks');
  assert.equal(GUIDE.landmarks(M), L, 'cached per model');
  assert.equal(turns(GUIDE.build(one(NE), ctx({ 'B1-3': M }, null, 0)))[0].text, 'Turn right at the Verification desks');
  M = floor('B1-3', { desks: three.slice(0, 2) });
  assert.equal(GUIDE.landmarks(M).length, 0, 'two desks are not a cluster');
  assert.equal(turns(GUIDE.build(one(NE), ctx({ 'B1-3': M }, null, 0)))[0].text, 'Turn right');
  M = floor('B1-3', { desks: three, areas: [{ kind: 'carpet', team: 'verification', x: -2, z: -13.5, w: 4, d: 6 }] });
  assert.deepEqual(GUIDE.landmarks(M).map(l => l.kind), ['team'], 'a cluster inside its own team area is the area');
});

test('landmarks: never the destination, never the same one twice in a row', () => {
  const M = { 'B1-3': floor('B1-3', { rooms: [room('c11', 'conf', 'Silicon', 2.5, -12, 3, 3, 'w')] }) };
  assert.equal(turns(GUIDE.build(one(NE), ctx(M, null, 0)))[0].text, 'Turn right at the Silicon room');
  const g = sane(GUIDE.build(one(NE), ctx(M, { w: 'B1-3', kind: 'room', id: 'room:c11', name: 'Silicon' }, 0)));
  assert.ok(!g.steps.some(s => s.lm && s.lm.name === 'Silicon') && !/Silicon room/.test(turns(g)[0].text), 'not the destination');
  const o = GUIDE.build(one(NE), ctx(M, { w: 'B2-3', kind: 'room', id: 'room:c11', name: 'Silicon' }, 0));
  assert.equal(turns(o)[0].text, 'Turn right at the Silicon room', 'the same room id on another floor is just a room');
  // two turns 4 m apart, both beside the Kitchen: only the first names it
  const K2 = { 'B1-3': floor('B1-3', { rooms: [room('k', 'kitchen', 'Kitchen', 2, -12, 2, 2, 's')] }) };
  const z = sane(GUIDE.build(one(walk([0, 0], 0, [10, 90, 4, -90, 10])), ctx(K2, null, 0)));
  assert.deepEqual(turns(z).map(t => t.text), ['Turn right at the Kitchen', 'Turn left']);
});

test('the start: compass words with no heading, Turn around when facing away, a landmark to head toward', () => {
  const N = walk([0, 0], 0, [20]), E = walk([0, 0], 90, [20]);
  let s = sane(GUIDE.build(one(N), ctx({}))).steps[0];
  assert.equal(s.text, 'Head north (up the map) for about 20 m'); assert.equal(s.short, 'Head north'); assert.equal(s.deg, 0); assert.equal(s.head, 0);
  s = GUIDE.build(one(E), ctx({})).steps[0];
  assert.equal(s.text, 'Head east (right on the map) for about 20 m'); assert.equal(s.deg, 90);
  s = GUIDE.build(one(N), ctx({}, null, Math.PI)).steps[0];
  assert.equal(s.text, 'Turn around and go about 20 m'); assert.equal(s.side, 'behind');
  s = GUIDE.build(one(N), ctx({}, null, Math.PI / 2)).steps[0];
  assert.equal(s.text, 'Turn right and go about 20 m', 'facing west, north is on your right'); assert.equal(s.side, 'right'); near(s.deg, 90, 0.5);
  s = GUIDE.build(one(N), ctx({}, null, 0.2, 'My desk')).steps[0];
  assert.equal(s.text, 'Go straight about 20 m'); assert.equal(s.side, 'ahead'); assert.equal(s.sub, 'Start' + DOT + 'My desk');
  const M = { 'B1-3': floor('B1-3', { rooms: [room('k', 'kitchen', 'Kitchen', 1, -14, 3, 3, 's')] }) };
  s = GUIDE.build(one(walk([0, 0], 0, [8])), ctx(M)).steps[0];
  assert.equal(s.text, 'Head toward the Kitchen for 8 m'); assert.deepEqual(s.lm, { kind: 'kitchen', id: 'room:k', name: 'Kitchen' });
  s = GUIDE.build(one(walk([0, 0], 0, [8])), ctx(M, { kind: 'amenity', id: 'kitchen', name: 'Kitchen' })).steps[0];
  assert.equal(s.text, 'Head north (up the map) for 8 m', 'never toward the destination itself');
});

test('pass: one "Continue past X on your left" per long straight run', () => {
  const M = { 'B1-3': floor('B1-3', { rooms: [room('k', 'kitchen', 'Kitchen', -2.5, -15, 2, 4, 'e'), room('m', 'mail', 'Mail & print', -2.5, -20, 2, 2, 'e')] }) };
  const g = sane(GUIDE.build(one(walk([0, 0], 0, [30])), ctx(M, null, 0)));
  assert.equal(kinds(g), 'start,pass,arrive');
  const p = g.steps[1];
  assert.equal(p.text, 'Continue past the Kitchen on your left'); assert.equal(p.side, 'left');
  assert.ok(p.s >= 6 && p.s <= 24, 'between 20 % and 80 % of the run: ' + p.s);
  assert.equal(p.short, 'Past the Kitchen on your left');
  assert.equal(kinds(GUIDE.build(one(walk([0, 0], 0, [12])), ctx(M, null, 0))), 'start,arrive', 'short runs get none');
  assert.equal(GUIDE.build(one(walk([0, 0], 0, [30])), ctx(M)).steps[1].text, 'Continue past the Mail & print area on your left',
    'after "Head toward the Kitchen" the pass names something else');
  const Z = { 'B1-3': floor('B1-3', { areas: [{ kind: 'carpet', team: 'Layout', x: 0, z: -15, w: 6, d: 8 }] }) };
  assert.equal(GUIDE.build(one(walk([0, 0], 0, [30])), ctx(Z, null, 0)).steps[1].text, 'Continue through the Layout area');
});

/* ================= utilities ================= */
test('compass: 8 ways, north = -z = up the map', () => {
  const want = { '0,-1': 'north', '1,-1': 'north-east', '1,0': 'east', '1,1': 'south-east', '0,1': 'south', '-1,1': 'south-west', '-1,0': 'west', '-1,-1': 'north-west' };
  for (const [k, v] of Object.entries(want)) { const [dx, dz] = k.split(',').map(Number); assert.equal(GUIDE.compass(dx, dz), v, k); assert.equal(GUIDE.compass(dx * 7.5, dz * 7.5), v); }
  assert.equal(GUIDE.compass(0.2, -1), 'north'); assert.equal(GUIDE.compass(1, -0.3), 'east');
  assert.equal(GUIDE.compass(0, 0), ''); assert.equal(GUIDE.compass(NaN, 1), ''); assert.equal(GUIDE.compass('1', 0), '');
});

test('distText bands: nothing under 2 m, metres under 10, then about 5 / 10 / 50', () => {
  const want = [[0, ''], [1.99, ''], [2, '2 m'], [7.4, '7 m'], [9.6, '10 m'], [10.4, 'about 10 m'], [13, 'about 15 m'], [48, 'about 50 m'],
    [52, 'about 50 m'], [61, 'about 60 m'], [196, 'about 200 m'], [260, 'about 250 m'], [280, 'about 300 m'], [NaN, ''], [-5, ''], [Infinity, ''], ['12', '']];
  for (const [m, t] of want) assert.equal(GUIDE.distText(m), t, String(m));
});

test('next(): a start that asks for a turn, else the first step more than 1 m ahead; a hand-over stays up to the end of the leg', () => {
  const g = rideCase('B1-1', 'B1-3', 'Elevator A', walk([3.5, -3], 270, [12, 90, 10]));
  const [e] = g.legs[0].steps, [st, t, ar] = g.legs[1].steps;
  assert.deepEqual([st.k, t.k, ar.k], ['start', 'turn', 'arrive']);
  assert.equal(GUIDE.next(g, 0, 0), e, 'on the elevator pad: take the elevator');
  assert.equal(GUIDE.next(g, 0, 5), g.legs[1].steps[0], 'past the hand-over (an along NAV.track never gives): the next leg');
  assert.equal(st.side, 'ahead');
  assert.equal(GUIDE.next(g, 1, 0), t, 'a plain "Step out and go straight" says less than the turn after it');
  assert.equal(GUIDE.next(g, 1, 10.9), t);
  assert.equal(GUIDE.next(g, 1, 11.1), ar, 'within 1 m of the turn it is done');
  assert.equal(GUIDE.next(g, 1, 22), ar, 'the arrival stays up at the end');
  assert.equal(GUIDE.next(g, 1, 23.5), null, 'nothing after the last');
  assert.equal(GUIDE.next(g, 2, 0), null);
  for (const l of g.legs) for (let i = 1; i < l.steps.length; i++) assert.ok(l.steps[i].s >= l.steps[i - 1].s);
  // stepping out facing west to walk north: the turn comes first, for the first K.hold metres, then the next step
  const r = rideCase('B1-1', 'B1-3', 'Elevator A', walk([3.5, -3], 0, [12]));
  const [rs, ra] = r.legs[1].steps;
  assert.equal(rs.text, 'Step out, turn right and go about 10 m');
  assert.equal(GUIDE.K.hold, 2.5);
  for (const a of [0, 1, 1.1, 1.9, 2.5]) assert.equal(GUIDE.next(r, 1, a), rs, 'still the start at ' + a);
  assert.equal(GUIDE.next(r, 1, 2.6), ra);
  // no heading: the compass start comes first too; turning around comes first
  const n = sane(GUIDE.build(one(walk([0, 0], 0, [20])), ctx({})));
  assert.equal(GUIDE.next(n, 0, 0).text, 'Head north (up the map) for about 20 m');
  const b = sane(GUIDE.build(one(walk([0, 0], 0, [20])), ctx({}, null, Math.PI)));
  assert.equal(GUIDE.next(b, 0, 0.5).short, 'Turn around'); assert.equal(GUIDE.next(b, 0, 1.5).short, 'Turn around');
  assert.equal(GUIDE.next(b, 0, 2.6).k, 'arrive');
  // the hold never hides the step after the start: a turn 2.6 m in gets its turn, as before
  const q = sane(GUIDE.build(one(walk([0, 0], 0, [2.6, 90, 12])), ctx({}, null, Math.PI / 2)));
  assert.deepEqual(q.steps.map(s => s.k), ['start', 'turn', 'arrive']);
  assert.equal(q.steps[0].side, 'right');
  assert.equal(GUIDE.next(q, 0, 1), q.steps[0]);
  assert.equal(GUIDE.next(q, 0, 1.2), q.steps[1]);
  assert.equal(GUIDE.next(q, 0, 2), q.steps[2], 'within 1 m of the turn: on to the arrival, never back to the start');
});

test('ribbon(): left and right edges a width apart, finite, Uint16 indices, guarded', () => {
  const rb = GUIDE.ribbon([[0, 0], [0, -5], [0, -10]], 0.8);
  assert.ok(rb.pos instanceof Float32Array && rb.idx instanceof Uint16Array);
  assert.equal(rb.pos.length, 12); assert.equal(rb.idx.length, 12);
  for (let i = 0; i < 3; i++) {
    near(Math.hypot(rb.pos[4 * i + 2] - rb.pos[4 * i], rb.pos[4 * i + 3] - rb.pos[4 * i + 1]), 0.8, 1e-6, 'pair ' + i);
    assert.ok(rb.pos[4 * i] < rb.pos[4 * i + 2], 'heading north the left edge is west');
  }
  assert.deepEqual([...rb.idx.slice(0, 6)], [0, 1, 2, 1, 3, 2]);
  // triangles face up (+y) once x,z go to 3D: (b-a) x (c-a) has y = u.z*v.x - u.x*v.z > 0
  const tri = (R, t) => [0, 1, 2].map(k => [R.pos[2 * R.idx[t + k]], R.pos[2 * R.idx[t + k] + 1]]);
  const cross = (a, b, c) => (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
  const faceUp = (R, msg) => { for (let t = 0; t < R.idx.length; t += 3) assert.ok(cross(...tri(R, t)) > 0, msg + ' triangle ' + t / 3); };
  const covered = (R, p) => { for (let t = 0; t < R.idx.length; t += 3) { const [a, b, c] = tri(R, t); if (cross(a, b, p) >= -1e-9 && cross(b, c, p) >= -1e-9 && cross(c, a, p) >= -1e-9) return true; } return false; };
  faceUp(rb, 'straight');
  const path = walk([0, 0], 0, [10, 90, 10, 150, 10, 179, 10]), bent = GUIDE.ribbon(path, 1), nv = bent.pos.length / 2;
  const V = i => [bent.pos[2 * i], bent.pos[2 * i + 1]], gap = (i, j) => Math.hypot(V(j)[0] - V(i)[0], V(j)[1] - V(i)[1]);
  for (let i = 0; i < bent.pos.length; i++) assert.ok(Number.isFinite(bent.pos[i]));
  near(gap(0, 1), 1, 1e-6, 'ends are square'); near(gap(nv - 2, nv - 1), 1, 1e-6);
  near(gap(2, 3), Math.SQRT2, 1e-5, 'a 90 degree corner gets a full miter');
  for (let i = 0; i < nv; i++) assert.ok(Math.min(...path.map(p => Math.hypot(V(i)[0] - p[0], V(i)[1] - p[1]))) <= 1 + 1e-5, 'miters reach at most 2x the width across');
  faceUp(bent, 'bent');
  // up to 120 degrees a miter, past it a bevel: either way the ribbon keeps its whole width right round the corner
  for (const deg of [60, 90, -120, 120, 121, -150, 150, 170, 179]) {
    const pts = walk([0, 0], 0, [10, deg, 10]), R = GUIDE.ribbon(pts, 1);
    faceUp(R, deg + ' degrees:');
    for (const [k, s] of [[0, 9.6], [0, 9.95], [1, 0.05], [1, 0.4]]) for (const u of [-0.48, -0.25, 0, 0.25, 0.48]) {
      const a = pts[k], b = pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const p = [a[0] + d[0] * s - d[1] * u, a[1] + d[1] * s + d[0] * u];
      assert.ok(covered(R, p), `${deg} degrees: ${s} m along segment ${k}, ${u} across is not covered`);
    }
  }
  assert.equal(GUIDE.ribbon([[0, 0]], 1), null); assert.equal(GUIDE.ribbon([[0, 0], [0, 0], [NaN, 1]], 1), null);
  assert.equal(GUIDE.ribbon(null, 1), null); assert.equal(GUIDE.ribbon([[0, 0], [1e39, 0]], 1), null, 'no Infinity in a Float32Array');
  assert.ok(GUIDE.ribbon([[0, 0], { x: 1, z: 0 }], NaN), 'junk width still draws');
  const big = Array.from({ length: 32501 }, (_, i) => [i, 0]);
  assert.equal(GUIDE.ribbon(big, 1), null, 'over 65000 vertices');
  assert.ok(GUIDE.ribbon(big.slice(0, 32500), 1), '65000 vertices fit');
});

test('bounds(): padded, at least minSize about the centre, null when empty', () => {
  assert.deepEqual(GUIDE.bounds([[0, 0], [10, 4]], 1, 0), { x0: -1, z0: -1, x1: 11, z1: 5 });
  assert.deepEqual(GUIDE.bounds([[0, 0], { x: 10, z: 4 }, [NaN, 99]], 1, 14), { x0: -2, z0: -5, x1: 12, z1: 9 });
  assert.deepEqual(GUIDE.bounds([[2, 2]], 'x', 4), { x0: 0, z0: 0, x1: 4, z1: 4 });
  for (const j of [[], null, [[NaN, 0]], 'x']) assert.equal(GUIDE.bounds(j, 3, 14), null);
});

/* ================= the demo campus, end to end ================= */
const LAYOUT = load('layout.js', 'LAYOUT'), CAMPUS = load('campus.js', 'CAMPUS'), NAV = load('nav.js', 'NAV');
const D = CAMPUS.demo(LAYOUT);
const KEYS = Object.keys(D.floors);
const MODELS = {};
for (const k of KEYS) MODELS[k] = LAYOUT.build(D.floors[k], D.rosters[k], D.campus.teams);
const EXT = CAMPUS.exterior(D.campus, D.floors);
const GRIDS = new Map();
const gridOf = k => { if (!GRIDS.has(k)) { const m = k === 'campus' ? EXT : MODELS[k]; GRIDS.set(k, m ? NAV.grid(m) : null); } return GRIDS.get(k); };
const WORLD = { campus: EXT, floors: MODELS, grid: gridOf };   // same shape as the game's navWorld()
const modelOf = w => w === 'campus' ? EXT : MODELS[w] || null;
const bldg = id => D.campus.buildings.find(b => b.id === id);
const floorName = k => { if (k === 'campus') return D.campus.name; const p = CAMPUS.parseKey(k), b = p && bldg(p.b); return b ? `${b.name}${DOT}Floor ${p.f}` : k; };   // game-2-world.js
const floorShort = k => { if (k === 'campus') return 'Outside'; const p = CAMPUS.parseKey(k), b = p && bldg(p.b); return b ? `${b.short || b.id}${DOT}${p.f}F` : k; };
// the Find index entries, as buildIndex() makes them (game-4-ui.js)
const INDEX = [];
for (const k of KEYS) {
  const m = MODELS[k], byId = new Map();
  m.desks.forEach((d, i) => byId.set('desk:' + d.id, i));
  for (const d of m.dests) {
    if (d.kind === 'desk') { const di = byId.get(d.id), desk = m.desks[di]; if (!desk || desk.person < 0) continue; const p = m.people[desk.person];
      INDEX.push({ w: k, kind: 'desk', id: d.id, di, name: p.name, team: p.team, sub: `${p.title ? p.title + DOT : ''}${p.team || 'No team'}${DOT}${floorShort(k)}${DOT}Desk ${desk.id}`, x: d.x, z: d.z, a: d.a || 0 }); }
    else if (!/^elev:/.test(d.id) && d.id !== 'exit') INDEX.push({ w: k, kind: d.kind, id: d.id, name: d.name, sub: (d.sub ? d.sub + DOT : '') + floorShort(k), x: d.x, z: d.z, a: d.a || 0 });
  }
}
for (const d of EXT.dests) INDEX.push({ w: 'campus', kind: 'amenity', id: d.id, name: d.name, sub: d.sub || 'Outside', x: d.x, z: d.z, a: d.a || 0 });
const RND = mulberry32(20261115), PEOPLE = INDEX.filter(x => x.kind === 'desk'), TARGETS = INDEX.filter(x => x.kind !== 'desk');
for (let i = 0; i < 30; i++) TARGETS.push(PEOPLE[Math.floor(RND() * PEOPLE.length)]);
const RUNS = [];
for (const b of D.campus.buildings) {
  const k = b.id + '-1', sp = MODELS[k].spawn;
  for (const to of TARGETS) {
    const plan = NAV.plan(WORLD, { w: k, x: sp.x, z: sp.z }, { w: to.w, x: to.x, z: to.z, name: to.name });
    const c = { model: modelOf, place: floorName, short: floorShort, to, from: { label: b.name + ' entrance', a: sp.a } };
    RUNS.push({ k, to, plan, ctx: c, g: plan && GUIDE.build(plan, c) });
  }
}
// starts as the map makes them (game-3c-map.js mapFromObj): a building entrance 1.9 m inside its front door, where goInside
// puts you, facing in; your desk (the Find entry's spot) with no heading
const entrance = b => { const k = b + '-1', ex = MODELS[k].exit, a = (ex.a || 0) + Math.PI;
  return { w: k, x: ex.x - Math.sin(a) * 1.9, z: ex.z - Math.cos(a) * 1.9, a, label: 'the ' + bldg(b).name + ' entrance' }; };
const findTo = (w, id) => { const e = INDEX.find(x => x.w === w && x.id === id); assert.ok(e, 'no Find entry ' + w + ' ' + id); return e; };
const atDesk = (w, id, a = null) => { const d = findTo(w, 'desk:' + id); return { w, x: d.x, z: d.z, a, label: 'your desk' }; };
function demoRoute(from, to) {
  const plan = NAV.plan(WORLD, { w: from.w, x: from.x, z: from.z }, { w: to.w, x: to.x, z: to.z, name: to.name });
  assert.ok(plan, `plans: ${from.w} -> ${to.w} ${to.id}`);
  const c = { model: modelOf, place: floorName, short: floorShort, to, from: { label: from.label, a: from.a } };
  return { plan, ctx: c, g: sane(GUIDE.build(plan, c)) };
}
const legText = l => l.steps.map(s => s.text).join(' / ');
// one place however it is said (the test's own version): 'the Characterization Lab' = 'the Characterization area'
const placeOf = n => String(n).toLowerCase().replace(/^the\s+/, '').replace(/\s+(lab|area|room|desks)$/, '');

test('demo campus: every room and 30 desks from both front doors end in an arrival, numbered 1..N', () => {
  assert.ok(RUNS.length > 200, RUNS.length + ' routes');
  assert.deepEqual(RUNS.filter(r => !r.plan).map(r => r.k + ' -> ' + r.to.id), [], 'every route plans');
  let multi = 0, words = new Set();
  for (const r of RUNS) {
    const g = sane(r.g), last = g.steps[g.steps.length - 1];
    assert.ok(last.k === 'arrive' || last.k === 'here', `${r.k} -> ${r.to.w} ${r.to.id}: ends with ${last.k}`);
    assert.deepEqual(g.legs.map(l => l.w), r.plan.legs.map(l => l.w));
    assert.deepEqual(g.legs.map(l => l.li), r.plan.legs.map((_, i) => i));
    near(g.len, r.plan.len, 1e-6, 'length');
    assert.equal(g.rides, r.plan.legs.filter(l => l.end.kind === 'elev').length);
    for (let i = 0; i + 1 < g.legs.length; i++) {
      const s = g.legs[i].steps[g.legs[i].steps.length - 1];
      assert.equal(s.k, r.plan.legs[i].end.kind, 'each leg closes with its hand-over');
      if (s.k !== 'elev') continue;
      const a = CAMPUS.parseKey(g.legs[i].w), b = CAMPUS.parseKey(g.legs[i + 1].w);
      assert.ok(s.text.endsWith(' to Floor ' + b.f), s.text + ' -> ' + g.legs[i + 1].w);
      assert.ok(s.text.includes(b.f > a.f ? ' up ' : ' down '), s.text);
      assert.ok(/^Take Elevator [AB] /.test(s.text), 'the demo elevators have names: ' + s.text);
    }
    if (g.legs.length > 1) multi++;
    if (r.plan.legs.some(l => l.w === 'campus') && r.to.w !== 'campus' && CAMPUS.parseKey(r.to.w).b !== r.k.slice(0, 2)) {
      assert.ok(g.steps.some(s => s.text.startsWith('Go out the front door')) && g.steps.some(s => /^Go into Building \d$/.test(s.text)), 'between buildings');
    }
    g.steps.forEach(s => words.add(s.text.split(' ')[0]));
  }
  info(`${RUNS.length} routes, ${multi} across floors or buildings; ${RUNS.reduce((n, r) => n + r.g.steps.length, 0)} steps; openers: ${[...words].filter(w => /^[A-Z][a-z]+$/.test(w)).slice(0, 12).join(' ')}`);
});

test('demo campus: the arrival side agrees with the Find entry facing (-angDiff of the approach yaw and dest.a)', () => {
  let checked = 0;
  for (const r of RUNS) {
    const g = r.g, last = g.steps[g.steps.length - 1];
    if (last.k !== 'arrive') continue;
    const L = r.plan.legs[r.plan.legs.length - 1], C = GUIDE._t.clean(L.pts), e = C.P[C.P.length - 1], b = GUIDE._t.pointAt(C, C.L - 3);
    if (Math.hypot(e[0] - r.to.x, e[1] - r.to.z) > 0.05) continue;   // a snapped end: dest.a was measured from elsewhere
    const rm = /^room:/.test(r.to.id) && modelOf(r.to.w).rooms.find(x => 'room:' + x.id === r.to.id);
    if (rm && (rm.type === 'open' || rm.type === 'lobby')) { assert.equal(last.side, null, 'you stand in the middle of an open room'); continue; }
    if (/^lot:/.test(r.to.id)) { assert.equal(last.side, null, 'you stand in a parking lot: ' + last.text); continue; }
    const rel = -angDiff(yaw(e[0] - b[0], e[1] - b[1]), r.to.a) * 180 / Math.PI, ab = Math.abs(rel);
    if (ab >= 35 && ab <= 145) { assert.equal(last.side, rel > 0 ? 'right' : 'left', `${r.to.id} rel ${rel.toFixed(1)}: ${last.text}`); checked++; }
    else if (ab < 25) { assert.equal(last.side, 'ahead', `${r.to.id} rel ${rel.toFixed(1)}`); checked++; }
    else if (ab > 155) { assert.equal(last.side, 'behind', `${r.to.id} rel ${rel.toFixed(1)}`); checked++; }
  }
  assert.ok(checked > RUNS.length * 0.6, `checked ${checked} of ${RUNS.length}`);
  info(`${checked} arrivals checked against dest.a`);
});

test('demo campus: landmarks never repeat in a row and are never the destination', () => {
  for (const r of RUNS) {
    const st = r.g.steps;
    for (let i = 0; i < st.length; i++) {
      const l = st[i].lm;
      if (!l) continue;
      if (st[i].w === r.to.w) assert.ok(l.id !== r.to.id && (r.to.kind === 'desk' || l.name !== r.to.name), `${r.to.id}: step ${st[i].n} names the destination (${st[i].text})`);
      const p = i ? st[i - 1].lm : null;
      assert.ok(!p || p.kind !== l.kind || p.name !== l.name, `${r.to.id}: steps ${i} and ${i + 1} both name ${l.name}`);
    }
    // the words too: the way out names the front door once ('Head toward the front door' then 'Go out the front door')
    for (let i = 1; i < st.length; i++) assert.ok(!(/front door/.test(st[i - 1].text) && /front door/.test(st[i].text)), `${r.to.id}: ${st[i - 1].text} / ${st[i].text}`);
  }
  // with no start heading (My desk) the start looks for a landmark to head toward: still not the front door it goes out of
  let n = 0;
  for (const r of RUNS.slice(0, 120)) {
    const st = GUIDE.build(r.plan, Object.assign({}, r.ctx, { from: { label: 'My desk', a: null } })).steps;
    for (let i = 1; i < st.length; i++) if (st[i].k === 'exit') { n++; assert.ok(!/front door/.test(st[i - 1].text), st[i - 1].text + ' / ' + st[i].text); }
  }
  assert.ok(n > 20, n + ' ways out checked');
});

test('demo campus: a desk arrival is about the desk, even cut short for the status line', () => {
  let n = 0, cut = 0;
  for (const r of RUNS) {
    const a = r.g.steps[r.g.steps.length - 1];
    if (r.to.kind !== 'desk' || a.k !== 'arrive') continue;
    n++;
    assert.match(a.text, /\bdesk\b/);
    assert.match(a.short, /\bdesk\b/i, `"${a.text}" -> "${a.short}"`);
    if (!a.short.startsWith(r.to.name)) cut++;
  }
  assert.ok(n >= 30, n + ' desk arrivals');
  info(`${n} desk arrivals, ${cut} with a shorter status line`);
  // a long name: the first name's desk, then the desk number, then just the desk
  const pts = walk([0, 0], 0, [10]), M = { 'B1-3': floor('B1-3', { desks: [{ id: '3-114', x: 1, z: -10, a: 0, team: 'Layout', person: 0 }] }) };
  const at = name => GUIDE.build(one(pts), ctx(M, { kind: 'desk', id: 'desk:3-114', di: 0, name })).steps.pop();
  assert.equal(at('Taeyang Zhou').text, "Taeyang Zhou's desk is on your right");
  assert.equal(at('Taeyang Zhou').short, "Taeyang's desk on your right");
  assert.equal(at('Bartholomew-James Ostrowski').short, 'Desk 3-114 on your right');
  const L = { 'B1-3': floor('B1-3', { desks: [{ id: 'B1-3-NORTH-WING-114', x: 1, z: -10, a: 0, person: 0 }] }) };
  assert.equal(GUIDE.build(one(pts), ctx(L, { kind: 'desk', id: 'desk:B1-3-NORTH-WING-114', di: 0, name: 'Bartholomew-James Ostrowski' })).steps.pop().short, 'The desk on your right');
  const H = { 'B1-3': floor('B1-3', { desks: [{ id: '3-114', x: 4, z: 3, a: 0, person: 0 }] }) };
  assert.equal(GUIDE.build(one([[3, 3], [3, 3]]), ctx(H, { kind: 'desk', id: 'desk:3-114', di: 0, name: 'Taeyang Zhou' }, 0)).steps[0].short, "Taeyang's desk is right here");
});

test('demo campus: next() along every leg is never empty, never goes back, and shows a start that asks for a turn', () => {
  let starts = 0, walks = 0;
  for (const r of RUNS) {
    const g = r.g;
    for (const l of g.legs) {
      let prev = 0;
      for (let a = 0; a <= l.len + 1e-9; a += 0.5) {
        const st = GUIDE.next(g, l.li, a);
        assert.ok(st && st.li === l.li, `${r.to.id} leg ${l.li} at ${a} m: ${st && st.text}`);
        assert.ok(st.n >= prev, 'the step number never goes back'); prev = st.n;
      }
      const f = l.steps[0], at0 = GUIDE.next(g, l.li, 0);
      if (f.k === 'start' && f.side !== 'ahead') { assert.equal(at0, f); starts++; }
      if (l.w === 'campus' && r.plan.legs[l.li].end.kind === 'enter') { assert.match(at0.text, /^Walk /); walks++; }
    }
    assert.ok(['arrive', 'here'].includes(GUIDE.next(g, g.legs.length - 1, g.legs[g.legs.length - 1].len).k), 'the arrival is up at the end');
  }
  assert.ok(starts > 50 && walks > 20, `${starts} starts, ${walks} walks between buildings`);
});

/* ================= review fixes (regressions) ================= */
test('fix 1: a parking lot is a place you stand in: "You\'ve arrived at the East parking lot", never a side', () => {
  const r = demoRoute(entrance('B1'), findTo('campus', 'lot:E'));
  const a = r.g.steps[r.g.steps.length - 1], l = r.g.legs[r.g.legs.length - 1];
  assert.equal(l.w, 'campus');
  assert.equal(a.k, 'arrive'); assert.equal(a.text, "You've arrived at the East parking lot"); assert.equal(a.side, null); assert.equal(a.deg, 0);
  assert.equal(a.short, 'Arrive at East parking lot');
  // next() shows that arrival for most of the drive: it must not say the lot is beside or behind you
  for (let s = 0; s <= l.len; s += 0.5) assert.ok(!/behind you|on your (left|right)|straight ahead/.test(GUIDE.next(r.g, l.li, s).text), 'at ' + s);
  const w = demoRoute(entrance('B2'), findTo('campus', 'lot:W')).g.steps.pop();
  assert.equal(w.text, "You've arrived at the West parking lot"); assert.equal(w.side, null);
  // here (a zero-length last leg): no side either
  const h = GUIDE.build(one([[3, 3], [3, 3]], 'campus'), ctx({ campus: EXT }, findTo('campus', 'lot:E'), 0));
  assert.equal(h.steps[0].text, 'The East parking lot is right here');
});

test('fix 1: no side when the route ends inside the place\'s own area or an open room; things in front keep theirs', () => {
  const pts = walk([0, 0], 0, [10]);   // ends at (0, -10), heading north
  const campus = { key: 'campus', buildings: [], dests: [],
    areas: [{ kind: 'lawn', x: 0, z: -10, w: 12, d: 8 }, { kind: 'plaza', x: 0, z: -10, w: 12, d: 8 }] };
  const at = (M, to) => sane(GUIDE.build(one(pts, to.w), ctx(M, to))).steps.pop();
  // a place named for an outdoor area, the route's end in that area's box: you stand in it
  assert.equal(at({ campus }, { w: 'campus', kind: 'amenity', id: 'lawn', name: 'North lawn', x: 1, z: -11, a: Math.PI / 2 }).text, "You've arrived at the North lawn");
  // ... but not when the end is outside that box (the Find entry faces it from outside)
  const far = { key: 'campus', buildings: [], dests: [], areas: [{ kind: 'lawn', x: 0, z: -20, w: 12, d: 6 }] };
  assert.equal(at({ campus: far }, { w: 'campus', kind: 'amenity', id: 'lawn', name: 'North lawn', x: 0, z: -20, a: Math.PI / 2 }).text, 'The North lawn is on your left');
  // a lot by its id alone, with no areas in the model
  assert.equal(at({}, { w: 'campus', kind: 'amenity', id: 'lot:N', name: 'Silicon', a: Math.PI / 2 }).text, "You've arrived at the Silicon");
  // the Flagpoles stand in the plaza but are a thing you face: the side stays
  assert.equal(at({ campus }, { w: 'campus', kind: 'amenity', id: 'plaza', name: 'Flagpoles', x: 0, z: -10, a: Math.PI / 2 }).text, 'The Flagpoles are on your left');
  // an open room, the route ending inside it 1 m off its middle (was "The Open area is just behind you")
  const M = { 'B1-3': floor('B1-3', { rooms: [room('o', 'open', 'Open area', 0, -9, 8, 6)] }) };
  assert.equal(at(M, { w: 'B1-3', kind: 'amenity', id: 'room:o', name: 'Open area' }).text, "You've arrived at the Open area");
  // a desk, a door, a kiosk-like thing in front of you keep the facing
  assert.equal(at({ campus }, { w: 'campus', kind: 'amenity', id: 'sign', name: 'Campus sign', x: 0, z: -10, a: -Math.PI / 2 }).text, 'The Campus sign is on your right');
});

test('fix 2: next() keeps the start that asks for a turn up while you come in the front door (1.9 m past the pad)', () => {
  // the Building 1 entrance -> the Building 2 Kitchen: on the B2-1 leg goInside puts you 1.9 m in; NAV.track gives ~1.2-1.5
  const r = demoRoute(entrance('B1'), findTo('B2-1', 'kitchen'));
  const li = r.plan.legs.findIndex(l => l.w === 'B2-1'), l = r.g.legs[li], f = l.steps[0];
  assert.equal(f.k, 'start'); assert.equal(f.text, 'Turn right and go about 10 m');
  for (const a of [0, 1, 1.2, 1.5, 1.9, 2.5]) assert.equal(GUIDE.next(r.g, li, a), f, 'at ' + a + ' m: ' + GUIDE.next(r.g, li, a).text);
  assert.equal(GUIDE.next(r.g, li, 3), l.steps[1]);
  assert.match(l.steps[1].text, /^Bear right/);
  // going out: the campus leg starts 1.7 m out of the door (goOutside); the walk to the next building stays up there too
  const c = r.plan.legs.findIndex(x => x.w === 'campus');
  for (const a of [0, 1.2, 1.7, 2.4]) assert.match(GUIDE.next(r.g, c, a).text, /^Walk /);
});

test('fix 3: a jog across the 2 m mark folds into the start, so it points down the long run', () => {
  // 1.64 m SSW, 1.2 m west, then 32 m due south: the jog's bends (1.64 m and 2.84 m) group, anchored past 2 m
  const pts = walk([0, 0], 200, [1.64, 70, 1.2, -90, 32]);
  const G = GUIDE._t.groups(GUIDE._t.clean(pts));
  assert.ok(G.length === 1 && G[0].s0 < 2 && G[0].s >= 2 && Math.abs(G[0].deg) < 25, JSON.stringify(G));
  let g = sane(GUIDE.build(one(pts), ctx({})));
  assert.equal(kinds(g), 'start,arrive');
  assert.equal(g.steps[0].text, 'Head south (down the map) for about 35 m', 'was: Head south-west');
  g = sane(GUIDE.build(one(pts), ctx({}, null, Math.PI)));   // facing south
  assert.equal(g.steps[0].text, 'Go straight about 35 m', 'was: Turn right');
  assert.equal(GUIDE.build(one(pts), ctx({}, null, 0)).steps[0].text, 'Turn around and go about 35 m');   // facing north
  // a real turn that begins with a small bend before 2 m and peaks after it stays a turn of its own
  const q = sane(GUIDE.build(one(walk([0, 0], 0, [1.7, 40, 1.6, 80, 10])), ctx({}, null, 0)));
  assert.equal(kinds(q), 'start,turn,arrive'); assert.equal(turns(q)[0].text, 'Turn right'); near(turns(q)[0].s, 3.3, 1e-6);
  // the demo: B2 floor 4, from desk 4-A19 (its Find entry spot) to desk 4-C31: the 32 m run is due south
  const to = findTo('B2-4', 'desk:4-C31');
  const nul = demoRoute(atDesk('B2-4', '4-A19'), to).g.steps[0];
  assert.ok(!/south-west/.test(nul.text) && Math.abs(nul.head - 180) <= 25, nul.text + ' head ' + nul.head);
  assert.equal(demoRoute(atDesk('B2-4', '4-A19', Math.PI), to).g.steps[0].text, 'Go straight about 40 m');
  assert.equal(demoRoute(atDesk('B2-4', '4-A19', 0), to).g.steps[0].text, 'Turn around and go about 40 m');
});

test('fix 4: a lab and its team area are one place, and no place is named again within two steps', () => {
  // turn 1 beside the Characterization Lab, turn 2 inside its team area (by the Kitchen), turn 3 inside both again
  const path = walk([0, 0], 0, [10, 90, 4, -90, 3, 90, 10]);
  const rooms = name => [room('lab', 'lab', name, 4, -10, 6, 8), room('k', 'kitchen', 'Kitchen', 7.5, -10, 2, 2)];
  const area = team => [{ kind: 'carpet', team, x: 4, z: -10, w: 4, d: 6 }];
  let M = { 'B1-3': floor('B1-3', { rooms: rooms('Characterization Lab'), areas: area('Characterization') }) };
  let g = sane(GUIDE.build(one(path), ctx(M, null, 0)));
  assert.deepEqual(turns(g).map(t => t.text), ['Turn right at the Characterization Lab', 'Turn left at the Kitchen', 'Turn right'],
    'was: ... / Turn left in the Characterization area / Turn right at the Characterization Lab');
  // a team zone inside a room of another name is in that room
  M = { 'B1-3': floor('B1-3', { rooms: rooms('Germanium'), areas: area('Validation') }) };
  const L = GUIDE.landmarks(M['B1-3']);
  assert.equal(L.find(l => l.kind === 'team').within, L.find(l => l.kind === 'lab').pk);
  g = sane(GUIDE.build(one(path), ctx(M, null, 0)));
  assert.deepEqual(turns(g).map(t => t.text), ['Turn right at the Germanium lab', 'Turn left at the Kitchen', 'Turn right']);
  // the demo: the Building 2 entrance to desk 3-A23 on B2 floor 3 names the Characterization Lab once
  const r = demoRoute(entrance('B2'), findTo('B2-3', 'desk:3-A23'));
  const l = r.g.legs.find(x => x.w === 'B2-3');
  assert.equal(l.steps.filter(s => /Characterization/.test(s.text)).length, 1, legText(l));
  assert.ok(l.steps.some(s => s.text === 'Turn left at the Characterization Lab'), legText(l));
});

test('fix 5: on the way to an elevator ride no elevator is named, nor anything right by the one you take', () => {
  const M = { 'B1-3': floor('B1-3', { rooms: [room('e1', 'elevator', 'Elevator A', 6, -8, 2.4, 2.4, 'w'), room('e2', 'elevator', 'Elevator B', 0, -14, 2.4, 2.4, 's'),
    room('m', 'mail', 'Mail & print', 1.5, -10.5, 2, 1)], elevators: [elevAt('e1'), elevAt('e2')] }), 'B1-1': floor('B1-1') };
  const plan = { legs: [leg('B1-3', walk([0, 0], 0, [8, 90, 4]), { kind: 'elev', to: 'B1-1', elev: 'e1' }), leg('B1-1', walk([0, 0], 0, [6]), ARRIVE)] };
  const g = sane(GUIDE.build(plan, ctx(M)));
  assert.deepEqual(g.legs[0].steps.map(s => s.text), ['Head north (up the map) for 8 m', 'Turn right', 'Take Elevator A down to Floor 1'],
    'was: Head toward Elevator B for 8 m / Turn right at the Mail & print area / ...');
  // the same floor, walking on past the elevators to a desk: they are landmarks again
  const d = sane(GUIDE.build(one(walk([0, 0], 0, [8])), ctx(M)));
  assert.equal(d.steps[0].text, 'Head toward Elevator B for 8 m');
  // the demo: B2 floor 4 desk 4-A10 (no heading) to the Building 1 Stairs
  const r = demoRoute(atDesk('B2-4', '4-A10'), findTo('B1-1', 'room:st1'));
  const l0 = r.g.legs[0];
  assert.equal(r.plan.legs[0].end.kind, 'elev');
  assert.ok(!l0.steps.slice(0, -1).some(s => /elevator/i.test(s.text) || (s.lm && s.lm.kind === 'elevator')), legText(l0));
  assert.match(l0.steps[l0.steps.length - 1].text, /^Take Elevator A down to Floor 1$/);
});

test('demo campus sweep: clean words, steps numbered 1..N, the summary carries the step count, no place twice in three steps', () => {
  const R = mulberry32(5150), starts = [], runs = [];
  for (let i = 0; i < PEOPLE.length; i += 37) starts.push(atDesk(PEOPLE[i].w, PEOPLE[i].id.slice(5), i % 2 ? null : (R() * 2 - 1) * Math.PI));
  for (const b of D.campus.buildings) starts.push(entrance(b.id));
  const targets = INDEX.filter((x, i) => x.kind !== 'desk' || i % 29 === 0);
  for (const f of starts) for (let j = 0; j < 6; j++) {
    const to = targets[Math.floor(R() * targets.length)];
    if (to.w === f.w && Math.hypot(to.x - f.x, to.z - f.z) < 0.01) continue;
    runs.push({ f, to, r: demoRoute(f, to) });
  }
  for (const r of RUNS) runs.push({ f: null, to: r.to, r: { plan: r.plan, g: sane(r.g) } });
  assert.ok(runs.length > 350, runs.length + ' routes');
  let named = 0, elevLegs = 0;
  for (const { to, r } of runs) {
    const g = r.g, N = g.steps.length;
    assert.ok(N > 0);
    g.steps.forEach((s, i) => {
      assert.equal(s.n, i + 1, 'numbering');
      for (const t of [s.text, s.short, s.sub]) assert.ok(!/undefined|NaN|null|\s\s/.test(t), JSON.stringify(t));
    });
    const m = /^\d+ m, about \d+ minutes?, (\d+) steps?(, via .+)?$/.exec(g.summary);
    assert.ok(m && +m[1] === N, `summary "${g.summary}" for ${N} steps`);
    // no place named again within the next two steps (the hand-overs say theirs, and only theirs)
    const keys = g.steps.map(s => s.lm ? placeOf(s.lm.name) : '');
    for (let i = 0; i < N; i++) if (keys[i]) { named++; for (let j = Math.max(0, i - 2); j < i; j++) assert.ok(keys[j] !== keys[i], `${to.id}: steps ${j + 1} and ${i + 1}: ${g.steps[j].text} / ${g.steps[i].text}`); }
    // on a leg that ends in an elevator ride, only the ride names an elevator
    for (const l of g.legs) if (r.plan.legs[l.li].end.kind === 'elev') {
      elevLegs++;
      assert.ok(!l.steps.slice(0, -1).some(s => /elevator/i.test(s.text) || (s.lm && s.lm.kind === 'elevator')), `${to.id}: ${legText(l)}`);
    }
  }
  assert.ok(named > 500 && elevLegs > 100, `${named} named steps, ${elevLegs} elevator legs`);
  info(`${runs.length} routes swept, ${named} steps name a place, ${elevLegs} legs end in an elevator ride`);
});

test('demo campus: deterministic, and 50 guides in < 300 ms', () => {
  for (const r of RUNS) assert.deepEqual(GUIDE.build(r.plan, r.ctx), r.g);
  const fresh = RUNS.slice(0, 50).map(r => ({ plan: JSON.parse(JSON.stringify(r.plan)), ctx: r.ctx }));   // new pts arrays: no warm caches
  const t0 = performance.now();
  for (const x of fresh) GUIDE.build(x.plan, x.ctx);
  const ms = performance.now() - t0;
  info(`50 guides in ${ms.toFixed(1)} ms`);
  assert.ok(ms < 300, ms + ' ms');
});

test('module shape: one top-level const GUIDE, no randomness, no imports, no DOM', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'guide.js'), 'utf8');
  assert.ok(/^(?:\/\*[\s\S]*?\*\/\s*)?const GUIDE=\(\(\)=>\{/.test(src) && /\}\)\(\);\s*$/.test(src), 'one top-level const');
  assert.equal((src.match(/^const /gm) || []).length, 1);
  assert.ok(!/Math\.random|Date\.now|performance\.now|\brequire\(|\bimport\b|\bexport\b|document\.|window\./.test(src), 'no randomness, clocks, imports or DOM');
  assert.ok(!/\bDIRS\b/.test(src));
});

test('the whole file runs in < 2 s', () => {
  const ms = performance.now() - T_START;
  info(`${ms.toFixed(0)} ms`);
  assert.ok(ms < 2000, ms + ' ms');
});

console.log(`guide: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
