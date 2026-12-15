// Export one floor of the PUBLIC SAMPLE campus (CAMPUS.demo) as plain JSON for the Blender bake and the viewer.
// usage: node prototypes/baked-light/export_layout.cjs [B1-1] [out.json]
// Uses the game's own modules (src/js/layout.js, campus.js) exactly the way src/tests/load.js does. People are left
// out entirely: only geometry, finishes and team colors (no names, no roster rows).
const fs = require('fs'), path = require('path');
const load = require('../../src/tests/load');
const LAYOUT = load('layout.js', 'LAYOUT');
const CAMPUS = load('campus.js', 'CAMPUS', { LAYOUT });

const key = process.argv[2] || 'B1-1';
const out = process.argv[3] || path.join(__dirname, 'out', `layout-${key}.json`);
const D = CAMPUS.demo(LAYOUT);
const spec = D.floors[key];
if (!spec) { console.error('no floor ' + key + ' in the sample campus'); process.exit(1); }
const teams = (D.campus && D.campus.teams) || {};
const M = LAYOUT.build(spec, D.rosters[key] || [], teams);

// same rules as the game (game-2-world.js teamColorOf, IDEF; game-1-core.js Studio palette)
const HEX = /^#[0-9a-fA-F]{6}$/;
const teamColor = t => { const v = teams[t]; return v && HEX.test(v.color) ? v.color.toUpperCase() : CAMPUS.teamColor(t || '', 0) };
const IDEF = { panel: [4.74, .03, .42], table: [1.2, 1.2, .74], rtable: [1.8, .9, .74], bench: [3, .9, .9], shelf: [3, .3, .5], rack: [.6, 1, 2], scope: [.4, .35, .22], chamber: [1, 1, 1.8], probe: [1.2, 1, 1.4],
  cabinet: [1.2, .5, 1], locker: [1, .5, 1.8], plant: [.5, .5, 1.2], counter: [3, .7, 1], coffee: [.45, .4, .55], fridge: [.8, .75, 1.8], screen: [1.6, .05, .9], sofa: [2, .9, .8], reception: [3, 1, 1.1],
  printer: [.9, .7, 1.1], whiteboard: [2, .04, 1.2], elevdoor: [1.6, .1, 2.2], booth: [1.4, 1.4, 2.3] };
const hx = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mixh = (a, b, t) => '#' + hx(a).map((v, i) => Math.round(v + (hx(b)[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
const r3 = v => Math.round(v * 1000) / 1000;
const CHAIR = '#4A525C', TC = .5;   // Studio: pal.chair, S.tc
const chairColor = c => {
  const d = c.desk >= 0 ? M.desks[c.desk] : null;
  if (d) return d.person >= 0 ? mixh(CHAIR, teamColor(d.team), TC) : mixh(CHAIR, '#9A978F', Math.min(1, TC * .8 + .2));
  return mixh(CHAIR, '#8A8F96', TC * .5);
};

const J = {
  source: 'CAMPUS.demo(LAYOUT) public sample campus, floor ' + key + ' (no people)',
  key: M.key, w: M.w, d: M.d, H: 3,
  sunDir: [.62, .72, -.34],          // Studio's sun direction (game-2-world.js lights())
  walls: M.walls.map(w => ({ x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2, t: w.t, h: w.h, kind: w.kind })),
  rooms: M.rooms.map(r => ({ type: r.type, x: r.x, z: r.z, w: r.w, d: r.d, solid: !!r.solid, door: r.door || null })),
  areas: M.areas.map(a => ({ kind: a.kind, x: a.x, z: a.z, w: a.w, d: a.d, team: a.team ? teamColor(a.team) : null })),
  desks: M.desks.map(d => ({ x: d.x, z: d.z, a: d.a || 0, w: d.w > 0 ? d.w : 1.56, dd: d.dd > 0 ? d.dd : .78, arr: d.arr, mon: !!d.mon, sit: d.person >= 0, team: d.person >= 0 ? teamColor(d.team) : null })),
  chairs: M.chairs.map(c => ({ x: c.x, z: c.z, a: c.a || 0, kind: c.kind || 'task', color: chairColor(c) })),
  items: M.items.filter(it => IDEF[it.t]).map(it => { const df = IDEF[it.t]; const o = { t: it.t, x: it.x, z: it.z, y: isFinite(it.y) ? it.y : 0, a: it.a || 0,
    w: it.w > 0 ? it.w : df[0], d: it.d > 0 ? it.d : df[1], h: it.h > 0 ? it.h : df[2] }; if (it.c && HEX.test(it.c)) o.c = it.c; return o }),
  elevators: M.elevators.map(e => ({ x: e.x, z: e.z, a: e.a })),
};
for (const k of ['walls', 'rooms', 'areas', 'desks', 'chairs', 'items']) J[k] = J[k].map(o => { for (const f in o) if (typeof o[f] === 'number') o[f] = r3(o[f]); return o });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(J));
const types = {}; J.items.forEach(i => types[i.t] = (types[i.t] || 0) + 1);
console.log(`wrote ${path.relative(process.cwd(), out)}: ${J.w} x ${J.d} m, ${J.walls.length} walls, ${J.rooms.length} rooms, ${J.areas.length} areas, ${J.desks.length} desks, ${J.chairs.length} chairs, items ${JSON.stringify(types)}`);
