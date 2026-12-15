// Campus HD test floor: the game's own floor layout (LAYOUT/CAMPUS) and people (PEOPLE), drawn with three.js r165,
// Kenney furniture models (CC0), image-based light, soft shadows, ambient occlusion (GTAO), a touch of bloom and MSAA.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const TOUCH = matchMedia('(pointer: coarse)').matches;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function fail(msg) { const e = $('err'); e.hidden = false; e.textContent = msg; $('loading').dataset.done = '1' }

/* ---------- data: the sample campus, built by the game's own layout code ---------- */
const DEMO = CAMPUS.demo(LAYOUT), TEAMS = DEMO.campus.teams;
const teamColor = t => { const x = TEAMS[t]; return x && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : CAMPUS.teamColor(t || '', 0) };
const FLOORS = []; for (const b of DEMO.campus.buildings) for (let f = 1; f <= b.floors; f++) FLOORS.push({ key: CAMPUS.key(b.id, f), name: `${b.name} · Floor ${f}` });

/* ---------- renderer, light, post ---------- */
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }) } catch (e) { fail("This browser can't show 3D graphics (WebGL)."); throw e }
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; // the floor is static: draw shadows once per build
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = .72; renderer.info.autoReset = false;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#DDE4EA');
const camera = new THREE.PerspectiveCamera(38, 1, .05, 500);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), .04).texture;
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = .08; controls.maxPolarAngle = Math.PI * .495; controls.minDistance = .6; controls.maxDistance = 120;
controls.screenSpacePanning = false;

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: .5, distanceExponent: 1.6, thickness: 1.2, scale: 1, samples: 12 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
// ambient occlusion at reduced resolution on high-density screens (it is soft anyway)
// ambient occlusion renders at a fraction of the screen (it is soft anyway); the quality level sets the fraction
let aoScale = .75;
{ const gs = gtao.setSize.bind(gtao); gtao.setSize = (w, h) => gs(Math.ceil(w * aoScale), Math.ceil(h * aoScale)) }
gtao.blendIntensity = 1;
{ const ov = gtao.overrideVisibility.bind(gtao); gtao.overrideVisibility = () => { ov(); scene.traverse(o => { if (o.isSprite) o.visible = false }) } }
composer.addPass(gtao);
// bloom only on true emissives (LEDs, scope traces, a faint window glow): the threshold sits above lit white
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .3, .35, 1.5);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let fxOn = true;

/* ---------- quality levels; Auto measures the GPU and steps down (or back up) to hold a smooth frame rate ---------- */
const LEVELS = [
  { n: 'High', msaa: 4, ao: .75, post: true, cap: 2 },
  { n: 'Balanced', msaa: 0, ao: .5, post: true, cap: 1.5 },
  { n: 'Low', msaa: 0, ao: .5, post: false, cap: 1.25 },
  { n: 'Lowest', msaa: 0, ao: .5, post: false, cap: .8 },   // Auto only: fewer pixels than the screen has
];
let qMode = 'auto', qLevel = TOUCH ? 2 : 0, qChanged = 0;
function applyQuality(i) {
  qLevel = Math.max(0, Math.min(LEVELS.length - 1, i)); const L = LEVELS[qLevel];
  const dpr = Math.min(devicePixelRatio || 1, L.cap), pr = L.msaa && dpr >= 1.75 ? 0 : L.msaa; // at very high density MSAA buys little
  renderer.setPixelRatio(dpr); composer.setPixelRatio(dpr);
  for (const t of [composer.renderTarget1, composer.renderTarget2]) if (t.samples !== pr) { t.samples = pr; t.dispose() }
  aoScale = dpr >= 1.5 ? L.ao * .67 : L.ao; fxOn = L.post; gtao.enabled = L.post; bloom.enabled = L.post;
  qChanged = performance.now(); resize(); qUI();
}
let bootGrace = 0; // the first seconds after a floor is built are slow (shaders compile, shadows draw): don't judge them
// GPU time per frame, from the browser's GPU timer when it offers one (Chrome and Edge on most PCs and Macs do)
const gl = renderer.getContext(), TQ = gl.getExtension('EXT_disjoint_timer_query_webgl2'), qPend = [];
let gpuMs = -1, dtMs = 16.7, slowFor = 0, fastFor = 0;
function gpuPoll() {
  while (qPend.length && gl.getQueryParameter(qPend[0], gl.QUERY_RESULT_AVAILABLE)) {
    const q = qPend.shift(); if (!gl.getParameter(TQ.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gpuMs = gpuMs < 0 ? ms : gpuMs * .92 + ms * .08 } gl.deleteQuery(q);
  }
}
// called about once a second: below roughly 45 fps step down; with lots of GPU headroom for a while, step back up
function autoQuality(dt) {
  if (qMode !== 'auto' || performance.now() - qChanged < 2500 || performance.now() < bootGrace) { slowFor = fastFor = 0; return }
  const slow = gpuMs >= 0 ? gpuMs > 11 : dtMs > 22, fast = gpuMs >= 0 && gpuMs < 4.5;
  slowFor = slow ? slowFor + dt : 0; fastFor = fast ? fastFor + dt : 0;
  if (slowFor > 3 && qLevel < LEVELS.length - 1) { applyQuality(qLevel + 1); slowFor = 0 }
  else if (fastFor > 8 && qLevel > 0) { applyQuality(qLevel - 1); fastFor = 0 }
}
function qUI() {
  $('quality').querySelectorAll('.chip').forEach(b => b.setAttribute('aria-checked', String(b.dataset.q === (qMode === 'auto' ? 'auto' : String(qLevel)))));
  $('qnote').textContent = qMode === 'auto' ? `Auto is using ${LEVELS[qLevel].n}${LEVELS[qLevel].n === 'Lowest' ? ' (reduced resolution)' : ''}` : `${LEVELS[qLevel].n}, fixed`;
}

/* ---------- procedural textures (no image downloads) ---------- */
function canvasTex(w, h, draw, repeat, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
}
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 };
const noiseInto = (g, w, h, base, amp, n, sizeMax) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { const v = (rnd() - .5) * amp, a = Math.abs(v); g.fillStyle = v > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; const s = 1 + rnd() * sizeMax; g.fillRect(rnd() * w, rnd() * h, s, s) } };
// polished concrete: soft mottling + fine grit + faint saw cuts every 3 m
function concreteTex(w, d) {
  return canvasTex(512, 512, (g, W, H) => {
    noiseInto(g, W, H, '#CFCBC4', .05, 9000, 2);
    for (let i = 0; i < 70; i++) { const r = 30 + rnd() * 90, x = rnd() * W, y = rnd() * H, gr = g.createRadialGradient(x, y, 0, x, y, r); const dark = rnd() < .5; gr.addColorStop(0, dark ? 'rgba(80,72,60,.06)' : 'rgba(255,255,255,.07)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r) }
    g.fillStyle = 'rgba(60,55,50,.18)'; g.fillRect(0, 0, W, 1.5); g.fillRect(0, 0, 1.5, H);
  }, [w / 3, d / 3]);
}
const carpetTex = canvasTex(256, 256, (g, W, H) => { noiseInto(g, W, H, '#FFFFFF', .09, 26000, 1.4); for (let y = 0; y < H; y += 4) { g.fillStyle = 'rgba(0,0,0,.015)'; g.fillRect(0, y, W, 1) } }, [1, 1]);
// lobby terrazzo: pale base with stone and a few copper chips
const terrazzoTex = canvasTex(512, 512, (g, W, H) => { g.fillStyle = '#DCD8D1'; g.fillRect(0, 0, W, H); const cols = ['#B9B4AC', '#8D8A86', '#F3F1EC', '#A9A49C']; for (let i = 0; i < 5200; i++) { g.fillStyle = rnd() < .03 ? '#B87333' : cols[Math.floor(rnd() * cols.length)]; const r = 1 + rnd() * 2.6; g.beginPath(); g.ellipse(rnd() * W, rnd() * H, r, r * (.6 + rnd() * .5), rnd() * 3, 0, 7); g.fill() } }, [1, 1]);
// what the screens show: a document, code, a chip layout; scopes show waveforms
const screenTex = kind => canvasTex(256, 160, (g, W, H) => {
  if (kind === 'doc') { g.fillStyle = '#E9EEF3'; g.fillRect(0, 0, W, H); g.fillStyle = '#C8D0D8'; g.fillRect(0, 0, W, 14); for (let y = 26; y < H - 8; y += 9) { g.fillStyle = '#9AA3AD'; g.fillRect(14, y, 40 + rnd() * 180, 4) } }
  else if (kind === 'code') { g.fillStyle = '#1B2230'; g.fillRect(0, 0, W, H); const cs = ['#7FB3FF', '#B5D98A', '#F2C14E', '#C9A0F0', '#8C96A3']; for (let y = 10; y < H - 6; y += 8) { let x = 12 + Math.floor(rnd() * 4) * 10; for (let k = 0; k < 1 + rnd() * 4; k++) { const w = 10 + rnd() * 40; g.fillStyle = cs[Math.floor(rnd() * cs.length)]; g.fillRect(x, y, w, 3); x += w + 6 } } }
  else if (kind === 'chip') { g.fillStyle = '#0D1014'; g.fillRect(0, 0, W, H); const cs = ['rgba(232,72,72,.32)', 'rgba(72,200,120,.3)', 'rgba(80,140,255,.34)', 'rgba(240,200,60,.28)']; for (let i = 0; i < 34; i++) { g.fillStyle = cs[i % 4]; const w = 10 + rnd() * 60, h = 4 + rnd() * 30; g.fillRect(rnd() * (W - w), rnd() * (H - h), w, h) } g.strokeStyle = 'rgba(255,255,255,.35)'; g.strokeRect(6, 6, W - 12, H - 12) }
  else { g.fillStyle = '#0B1410'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(120,160,140,.18)'; for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(i * W / 10, 0); g.lineTo(i * W / 10, H); g.stroke() } for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(0, i * H / 8); g.lineTo(W, i * H / 8); g.stroke() }
    [['#F5D433', 30, 0], ['#33D1F0', 70, 1], ['#E04BC8', 108, 2], ['#4BD07A', 140, 3]].forEach(([c, y0, k]) => { g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= W; x += 2) { const t = x / W * Math.PI * (4 + k * 3); const y = k === 1 ? y0 + (Math.sin(t) > 0 ? -10 : 10) : y0 + Math.sin(t + k) * (10 - k) + (k === 3 ? Math.sin(t * 7) * 3 : 0); x ? g.lineTo(x, y) : g.moveTo(x, y) } g.stroke() }) }
}, null);
const SCREEN = {};
const screenMat = kind => SCREEN[kind] || (SCREEN[kind] = new THREE.MeshStandardMaterial({ color: '#05070A', roughness: .18, emissive: '#FFFFFF', emissiveMap: screenTex(kind), emissiveIntensity: kind === 'wave' ? 1.8 : .75, envMapIntensity: .5 }));
const UNITPLANE = new THREE.PlaneGeometry(1, 1);
const woodTex = canvasTex(512, 512, (g, W, H) => {
  g.fillStyle = '#A88A6C'; g.fillRect(0, 0, W, H); const ph = H / 8;
  for (let r = 0; r < 8; r++) { const off = rnd() * W; g.fillStyle = `hsl(${30 + rnd() * 5},${22 + rnd() * 8}%,${50 + rnd() * 9}%)`; g.fillRect(0, r * ph, W, ph - 2); for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(70,40,15,${.05 + rnd() * .07})`; g.beginPath(); const y = r * ph + rnd() * ph; g.moveTo(0, y); g.bezierCurveTo(W * .3, y + (rnd() - .5) * 6, W * .7, y + (rnd() - .5) * 6, W, y); g.stroke() } g.fillStyle = 'rgba(40,25,10,.35)'; g.fillRect((off) % W, r * ph, 2, ph) }
}, [1, 1]);
const tileTex = canvasTex(256, 256, (g, W, H) => { g.fillStyle = '#ECEAE5'; g.fillRect(0, 0, W, H); const n = 4, s = W / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = `rgba(0,0,0,${rnd() * .035})`; g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4) } g.strokeStyle = 'rgba(120,115,105,.55)'; g.lineWidth = 2; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, H); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(W, i * s); g.stroke() } }, [1, 1]);

/* ---------- materials ---------- */
const MAT = {};
const std = (key, color, rough, metal = 0, extra = {}) => MAT[key] || (MAT[key] = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal, envMapIntensity: .4 }, extra)));
const M = {
  wallWhite: () => std('wallWhite', '#E9E6E0', .92),
  baseboard: () => std('baseboard', '#5F6266', .6),
  spandrel: () => std('spandrel', '#D9D6D0', .8),
  alu: () => std('alu', '#B9BEC4', .3, .9),
  aluDark: () => std('aluDark', '#43474D', .35, .7),
  glass: () => std('glass', '#CFE3EC', .04, 0, { transparent: true, opacity: .16, depthWrite: false, envMapIntensity: 1.6 }),
  sky: () => MAT.sky || (MAT.sky = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 1.8) })),
  felt: () => std('felt', '#AEB4AC', .97),
  core: () => std('core', '#D8D4CC', .85),
  coreTop: () => std('coreTop', '#9E9A93', .8),
  steel: () => std('steel', '#AEB3B8', .28, .95),
  white: () => std('white', '#E8E6E0', .55),
  offwhite: () => std('offwhite', '#E6E3DC', .6),
  epoxy: () => std('epoxy', '#1E2124', .28, .05, { envMapIntensity: 1 }),
  darkMetal: () => std('darkMetal', '#2A2D31', .45, .6),
  rackFace: () => std('rackFace', '#16181B', .5, .4),
  led: () => MAT.led || (MAT.led = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5) })),
  screen: () => std('screen', '#20262E', .2, 0, { emissive: '#B9C8D6', emissiveIntensity: .45 }),
  casework: () => std('casework', '#AEB7BF', .5, .1),
  instr: () => std('instr', '#7E868E', .45, .25),
  esdMat: () => std('esdMat', '#55707E', .85),
  birch: () => std('birch', '#D9C6A5', .5),
  graphite: () => std('graphite', '#3A3E44', .45, .6),
  team: () => std('teamFelt', '#FFFFFF', .97),
  screenOff: () => std('screenOff', '#101215', .25, .2),
  board: () => std('board', '#FAFAF8', .2),
  oak: () => std('oak', '#D8C3A8', .5, 0, { map: woodTex }),
  laminate: () => std('laminate', '#E9E6DF', .45),
  yellow: () => std('yellow', '#F2C14E', .5),
};
// Kenney's palette names -> this scene's materials
const KMAT = {
  wood: () => M.laminate(), woodDark: () => std('k.woodDark', '#8A6A4F', .6), metal: () => std('k.metal', '#C3C8CD', .3, .85),
  metalMedium: () => std('k.metalMed', '#7D858C', .38, .8), metalDark: () => std('k.metalDark', '#24272B', .42, .35), metalLight: () => std('k.metalLight', '#EEF0F1', .26, .2),
  carpet: () => std('k.fabric', '#4E5866', .93), carpetBlue: () => std('k.fabricBlue', '#3C6B8F', .9), carpetWhite: () => std('k.fabricWhite', '#ECEBE6', .9),
  carpetDarker: () => std('k.fabricDark', '#6E5452', .9), plant: () => std('k.plant', '#3D7B47', .7), lamp: () => std('k.lamp', '#FFF3D6', .4, 0, { emissive: '#FFE7B0', emissiveIntensity: 1.2 }),
  glass: () => M.glass(), _defaultMat: () => std('k.white', '#F4F4F2', .6),
};
const tintMats = {};
function tintMat(name, base) { // white base so per-instance colors show true
  if (tintMats[name]) return tintMats[name];
  const m = (base || KMAT[name] || KMAT._defaultMat)().clone(); m.color.set('#FFFFFF'); return tintMats[name] = m;
}

/* ---------- Kenney models: one merged geometry per material, placed with instancing ---------- */
const KIT_NAMES = ['chairDesk', 'chairModernFrameCushion', 'stoolBar', 'computerScreen', 'computerKeyboard', 'computerMouse', 'laptop', 'pottedPlant', 'plantSmall1', 'plantSmall2', 'plantSmall3',
  'kitchenCabinet', 'kitchenSink', 'kitchenCoffeeMachine', 'kitchenFridgeLarge', 'televisionModern', 'loungeDesignSofa'];
// lab props made in Blender from code (prototypes/hd-floor/blender/props.py): baked AO in vertex colors, screens with UVs
const BL_NAMES = ['oscilloscope', 'powerSupply', 'testChamber', 'probeStation', 'serverRack', 'waferPod'].filter(n => typeof KIT_DATA !== 'undefined' && KIT_DATA[n]);
const BL = new Set(BL_NAMES);
const KIT = {};
// every part merged per material needs the same attributes: float position/normal/uv/color(rgba)
function evenAttrs(geo, keep) {
  for (const k of Object.keys(geo.attributes)) if (!keep.includes(k)) geo.deleteAttribute(k);
  const n = geo.attributes.position.count;
  if (keep.includes('uv') && !geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (keep.includes('color')) { const c = geo.attributes.color, out = new Float32Array(n * 4); for (let i = 0; i < n; i++) { out[i * 4] = c ? c.getX(i) : 1; out[i * 4 + 1] = c ? c.getY(i) : 1; out[i * 4 + 2] = c ? c.getZ(i) : 1; out[i * 4 + 3] = 1 } geo.setAttribute('color', new THREE.Float32BufferAttribute(out, 4)) }
  return geo;
}
async function loadKit(onProgress) {
  const loader = new GLTFLoader(); let done = 0;
  // the models travel inside the page (KIT_DATA: base64 GLB, written by build.py), so nothing is fetched
  const buf = n => { const b = atob(KIT_DATA[n]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer };
  const ALL = KIT_NAMES.concat(BL_NAMES);
  await Promise.all(ALL.map(n => loader.parseAsync(buf(n), '').then(g => {
    g.scene.updateMatrixWorld(true); const by = new Map(), gmats = new Map(), keep = BL.has(n) ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal'];
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      let geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
      if (geo.index) geo = geo.toNonIndexed(); evenAttrs(geo, keep);
      const mn = (o.material && o.material.name) || '_defaultMat'; if (!by.has(mn)) by.set(mn, []); by.get(mn).push(geo); if (!gmats.has(mn)) gmats.set(mn, o.material);
    });
    const box = new THREE.Box3(), parts = [];
    for (const [mat, gs] of by) { const geo = gs.length > 1 ? mergeGeometries(gs) : gs[0]; geo.computeBoundingBox(); box.union(geo.boundingBox); parts.push({ mat, geo, gm: gmats.get(mat) }) }
    KIT[n] = { parts, box, size: box.getSize(new THREE.Vector3()), bl: BL.has(n) };
    onProgress(++done, ALL.length);
  })));
  // a lower office-chair back, so shoulders and shirts show over it from behind (and from the RC car)
  const ch = KIT.chairDesk, ys = seatHeight('chairDesk'); ch.seatY = ys;
  for (const p of ch.parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) - ch.box.min.y; if (y > ys + .02) pos.setY(i, ch.box.min.y + ys + .02 + (y - ys - .02) * .45) } pos.needsUpdate = true; p.geo.computeBoundingBox(); p.geo.computeVertexNormals() }
  ch.box = new THREE.Box3(); for (const p of ch.parts) ch.box.union(p.geo.boundingBox); ch.size = ch.box.getSize(new THREE.Vector3());
}
let root = null;
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), YAX = new THREE.Vector3(0, 1, 0);
// list items: {x, y, z, a, w?, h?, d? (target size in the model's own axes) | s? (uniform scale), tint?}
// o: {yaw: model's facing correction, tint: [material names colored per instance], mats: {name: material}, cast}
const BLM = {};
function blMat(name, p) {
  const key = name + '/' + p.mat; if (BLM[key]) return BLM[key]; const g = p.gm || {};
  if (p.mat === 'screen') return BLM[key] = screenMat({ oscilloscope: 'wave', serverRack: 'wave', probeStation: 'chip', testChamber: 'doc' }[name] || 'code');
  if (/^led/.test(p.mat)) { const c = (g.emissive && g.emissive.getHex() ? g.emissive : g.color || new THREE.Color('#62F0A8')).clone().multiplyScalar(4); return BLM[key] = new THREE.MeshBasicMaterial({ color: c }) }
  const m = new THREE.MeshStandardMaterial({ color: g.color ? g.color.clone() : new THREE.Color('#cccccc'), roughness: g.roughness ?? .6, metalness: g.metalness ?? 0, vertexColors: true, envMapIntensity: .45 });
  if (g.transparent || (g.opacity ?? 1) < 1) { m.transparent = true; m.opacity = Math.max(.25, g.opacity ?? .4); m.depthWrite = false }
  return BLM[key] = m;
}
function placeKit(name, list, o = {}) {
  const k = KIT[name]; if (!k || !list.length) return;
  const b = k.box, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, sz = k.size;
  for (const p of k.parts) {
    const tint = !!(o.tint && o.tint.includes(p.mat));
    const mat = (o.mats && o.mats[p.mat]) || (k.bl ? blMat(name, p) : tint ? tintMat(p.mat) : (KMAT[p.mat] || KMAT._defaultMat)());
    const im = new THREE.InstancedMesh(p.geo, mat, list.length); im.castShadow = o.cast !== false && !mat.transparent; im.receiveShadow = true;
    list.forEach((q, i) => {
      const u = q.s || 1;
      _s.set(q.w ? q.w / sz.x : u, q.h ? q.h / sz.y : u, q.d ? q.d / sz.z : u);
      _q.setFromAxisAngle(YAX, (q.a || 0) + (o.yaw || 0));
      _m.compose(_v.set(q.x, q.y || 0, q.z), _q, _s).multiply(_t.makeTranslation(-cx, -b.min.y, -cz));
      im.setMatrixAt(i, _m); if (tint) im.setColorAt(i, _c.set(q.tint || '#5A6470'));
    });
    root.add(im);
  }
}
// height of a model's seat: the highest upward-facing "carpet" surface in its lower 70%
function seatHeight(name) {
  if (KIT[name].seatY) return KIT[name].seatY;
  const k = KIT[name], p = k.parts.find(x => /carpet/.test(x.mat)); if (!p) return k.size.y * .5;
  const pos = p.geo.attributes.position, nor = p.geo.attributes.normal; let best = 0;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) - k.box.min.y; if (nor.getY(i) > .9 && y < k.size.y * .7 && y > best) best = y } return best || k.size.y * .5;
}

/* ---------- instanced procedural boxes and cylinders ---------- */
const UNITBOX = new THREE.BoxGeometry(1, 1, 1), UNITCYL = new THREE.CylinderGeometry(.5, .5, 1, 24);
function batch(geo, mat, o = {}) {
  const L = [];
  return {
    add(x, y, z, w, h, d, a = 0, col) { L.push([x, y, z, w, h, d, a, col]) },
    done() {
      if (!L.length) return; const m = col => col && !mat.isMeshBasicMaterial ? tintMat('b.' + mat.uuid, () => mat) : mat;
      const colored = L.some(l => l[7]); const im = new THREE.InstancedMesh(geo, colored ? m(true) : mat, L.length);
      im.castShadow = o.cast !== false && !mat.transparent; im.receiveShadow = o.receive !== false;
      L.forEach((l, i) => { _q.setFromAxisAngle(YAX, l[6]); _m.compose(_v.set(l[0], l[1], l[2]), _q, _s.set(l[3], l[4], l[5])); im.setMatrixAt(i, _m); if (colored) im.setColorAt(i, _c.set(l[7] || '#FFFFFF')) });
      root.add(im);
    }
  };
}
// shadow camera fitted to the floor as the sun sees it (a square frustum would waste most of the map)
function fitShadow(sun, W, D) {
  const sc = sun.shadow.camera; sc.position.copy(sun.position); sc.lookAt(0, 0, 0); sc.updateMatrixWorld(true);
  const inv = sc.matrixWorld.clone().invert(), bb = new THREE.Box3(), p = new THREE.Vector3();
  for (const x of [-1, 1]) for (const y of [0, H + .3]) for (const z of [-1, 1]) bb.expandByPoint(p.set(x * (W / 2 + 1), y, z * (D / 2 + 1)).applyMatrix4(inv));
  Object.assign(sc, { left: bb.min.x, right: bb.max.x, bottom: bb.min.y, top: bb.max.y, near: Math.max(.5, -bb.max.z - 1), far: -bb.min.z + 1 }); sc.updateProjectionMatrix();
  const S = TOUCH ? 2048 : 4096, ar = (bb.max.y - bb.min.y) / (bb.max.x - bb.min.x); sun.shadow.mapSize.set(S, Math.max(512, Math.round(S * Math.min(1, ar))));
  sun.shadow.bias = -.0002; sun.shadow.normalBias = .018;
}
// a point in an item's local frame -> world (rotation a about y)
const loc = (it, lx, lz) => { const c = Math.cos(it.a || 0), s = Math.sin(it.a || 0); return [it.x + lx * c + lz * s, it.z - lx * s + lz * c] };

/* ---------- the floor ---------- */
const IDEF = { panel: [4.74, .03, .42], table: [1.2, 1.2, .74], rtable: [1.8, .9, .74], bench: [3, .9, .9], shelf: [3, .3, .5], rack: [.6, 1, 2], scope: [.4, .35, .22], chamber: [1, 1, 1.8], probe: [1.2, 1, 1.4], cabinet: [1.2, .5, 1], locker: [1, .5, 1.8], plant: [.5, .5, 1.2], counter: [3, .7, 1], coffee: [.45, .4, .55], fridge: [.8, .75, 1.8], screen: [1.6, .05, .9], sofa: [2, .9, .8], reception: [3, 1, 1.1], printer: [.9, .7, 1.1], whiteboard: [2, .04, 1.2], elevdoor: [1.6, .1, 2.2], booth: [1.4, 1.4, 2.3] };
const dims = it => { const d = IDEF[it.t] || [1, 1, 1]; return { w: it.w > 0 ? it.w : d[0], d: it.d > 0 ? it.d : d[1], h: it.h > 0 ? it.h : d[2], y: isFinite(it.y) ? it.y : 0 } };
const H = 3, TASK_SEAT = .42, STOOL_SEAT = .62;
let model = null, floorKey = '';
const mix = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

function buildFloor(key) {
  if (root) { scene.remove(root); root.traverse(o => { if (o.isInstancedMesh || o.isMesh) { if (o.geometry !== UNITBOX && o.geometry !== UNITCYL && !Object.values(KIT).some(k => k.parts.some(p => p.geo === o.geometry))) o.geometry.dispose() } }) }
  root = new THREE.Group(); scene.add(root); seed = 7;
  floorKey = key; const m = model = LAYOUT.build(DEMO.floors[key], DEMO.rosters[key] || [], TEAMS);
  const W = m.w, D = m.d;
  // light: daylight through the long side, soft shadows across the whole plate
  const sun = new THREE.DirectionalLight('#FFF0DC', 2.8); sun.position.set(W * .5, 30, -D * .4); sun.target.position.set(0, 0, 0);
  sun.castShadow = true; fitShadow(sun, W, D);
  root.add(sun, sun.target, new THREE.HemisphereLight('#EEF3FA', '#9A8E80', .42));
  const fill = new THREE.DirectionalLight('#D6E4FF', .3); fill.position.set(-W * .4, 12, D * .5); root.add(fill);

  // ground: polished concrete, then floor finishes on top
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(W + 6, D + 6), std('concrete', '#E9E3D9', .55, 0, { map: concreteTex(W + 6, D + 6), envMapIntensity: .3 })); gm.rotation.x = -Math.PI / 2; gm.receiveShadow = true; root.add(gm);
  (m.areas || []).forEach((a, i) => {
    if (!(a.w > 0 && a.d > 0)) return; const y = .004 + Math.min(i, 30) * .0004, tc = a.team ? teamColor(a.team) : null;
    let mat;
    if (a.kind === 'esd') mat = std('esd', '#6F8597', .55, 0, { map: carpetTex });
    else if (a.kind === 'tile') { const t = tileTex.clone(); t.repeat.set(a.w / 1.2, a.d / 1.2); t.needsUpdate = true; mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: t, roughness: .45, envMapIntensity: .5 }) }
    else if (a.kind === 'lobby') { const t = terrazzoTex.clone(); t.repeat.set(a.w / 3, a.d / 3); t.needsUpdate = true; mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: t, roughness: .35, envMapIntensity: .7 }) }
    else if (a.kind === 'wood') { const t = woodTex.clone(); t.repeat.set(a.w / 4, a.d / 4); t.needsUpdate = true; mat = new THREE.MeshStandardMaterial({ color: '#E2D8CC', map: t, roughness: .5, envMapIntensity: .6 }) }
    else { const t = carpetTex.clone(); t.repeat.set(a.w / 1.5, a.d / 1.5); t.needsUpdate = true; mat = new THREE.MeshStandardMaterial({ color: tc ? mix('#A29E97', tc, .32) : '#A29E97', map: t, roughness: .97, envMapIntensity: .25 }) }
    const p = new THREE.Mesh(new THREE.PlaneGeometry(a.w, a.d), mat); p.rotation.x = -Math.PI / 2; p.position.set(a.x, y, a.z); p.receiveShadow = true; root.add(p);
    if (tc && a.kind !== 'esd') { const tb = batch(UNITBOX, M.team(), { cast: false }), tw = .18, col = mix('#9A958D', tc, .7); tb.add(a.x, y + .002, a.z - a.d / 2 + tw / 2, a.w, .002, tw, 0, col); tb.add(a.x, y + .002, a.z + a.d / 2 - tw / 2, a.w, .002, tw, 0, col); tb.add(a.x - a.w / 2 + tw / 2, y + .002, a.z, tw, .002, a.d - 2 * tw, 0, col); tb.add(a.x + a.w / 2 - tw / 2, y + .002, a.z, tw, .002, a.d - 2 * tw, 0, col); tb.done() }
    if (a.kind === 'esd') { const tb = batch(UNITBOX, M.yellow(), { cast: false }); const tw = .06; tb.add(a.x, y + .002, a.z - a.d / 2 + tw / 2, a.w, .002, tw); tb.add(a.x, y + .002, a.z + a.d / 2 - tw / 2, a.w, .002, tw); tb.add(a.x - a.w / 2 + tw / 2, y + .002, a.z, tw, .002, a.d); tb.add(a.x + a.w / 2 - tw / 2, y + .002, a.z, tw, .002, a.d); tb.done() }
  });

  buildWalls(m.walls || []);
  // solid rooms (elevators, stairs, restrooms, phone booths)
  const core = batch(UNITBOX, M.core()), coreTop = batch(UNITBOX, M.coreTop(), { cast: false });
  for (const r of m.rooms || []) if (r.solid && r.w > 0 && r.d > 0 && r.type !== 'open') { core.add(r.x, H / 2, r.z, r.w, H, r.d, 0, r.type === 'elevator' ? '#B9BEC3' : null); coreTop.add(r.x, H + .01, r.z, r.w + .04, .02, r.d + .04) }
  core.done(); coreTop.done();

  buildItems(m.items || []);
  buildDesks(m);
  buildPeople(m);
  buildSigns(m.signs || []);
  // stats + views
  const st = m.stats || {}; $('stats').textContent = `${(st.occupied || 0).toLocaleString('en-US')} people · ${(st.desks || 0).toLocaleString('en-US')} desks · ${W} × ${D} m`;
  $('floorH').textContent = (FLOORS.find(f => f.key === key) || {}).name || key;
  makeViews(m);
  renderer.shadowMap.needsUpdate = true; bootGrace = performance.now() + 5000; gpuMs = -1;
}

function buildWalls(walls) {
  const wb = batch(UNITBOX, M.wallWhite()), base = batch(UNITBOX, M.baseboard(), { cast: false }), span = batch(UNITBOX, M.spandrel()), sky = batch(UNITBOX, M.sky(), { cast: false, receive: false }),
    alu = batch(UNITBOX, M.alu()), aluD = batch(UNITBOX, M.aluDark()), glass = batch(UNITBOX, M.glass(), { cast: false }), felt = batch(UNITBOX, M.felt());
  for (const w of walls) {
    if (![w.x1, w.z1, w.x2, w.z2].every(isFinite)) continue; const L = Math.hypot(w.x2 - w.x1, w.z2 - w.z1); if (L < .02) continue;
    const a = Math.atan2(-(w.z2 - w.z1), w.x2 - w.x1), mx = (w.x1 + w.x2) / 2, mz = (w.z1 + w.z2) / 2, k = w.kind || 'int';
    const t = w.t > 0 ? w.t : (k === 'ext' ? .3 : k === 'part' ? .06 : k === 'glass' ? .05 : .15), h = w.h > 0 ? w.h : (k === 'part' ? 1.3 : k === 'glass' ? 2.7 : H);
    const along = (u, y, z, ww, hh, dd, b, col) => { const c = Math.cos(a), s = Math.sin(a); b.add(mx + u * c + z * s, y, mz - u * s + z * c, ww, hh, dd, a, col) };
    if (k === 'ext') {
      // curtain wall: spandrel, a tall daylight band split by mullions, a head band
      along(0, .45, 0, L + t, .9, t, span); along(0, (H + 2.75) / 2, 0, L + t, H - 2.75, t, span);
      along(0, 1.825, 0, L, 1.85, t * .35, sky);
      const n = Math.max(1, Math.round(L / 1.5)); for (let i = 0; i <= n; i++) along(-L / 2 + L * i / n, 1.825, 0, .06, 1.85, t * .9, aluD);
      along(0, .91, 0, L, .04, t + .06, alu);
    } else if (k === 'glass') {
      along(0, h / 2, 0, L, h, .02, glass); along(0, .03, 0, L, .06, .07, alu); along(0, h - .03, 0, L, .06, .07, alu);
      const n = Math.max(1, Math.round(L / 1.2)); for (let i = 0; i <= n; i++) along(-L / 2 + L * i / n, h / 2, 0, .045, h, .06, alu);
    } else if (k === 'part') {
      along(0, h / 2, 0, L, h, t, felt); along(0, h + .01, 0, L, .02, t + .02, alu);
    } else {
      along(0, h / 2, 0, L + t * .98, h, t, wb); along(0, .04, 0, L + t, .08, t + .02, base);
    }
  }
  [wb, base, span, sky, alu, aluD, glass, felt].forEach(b => b.done());
}

// a silicon wafer: a die grid on a mirror-like disc
let _wafer = null;
function waferMat() {
  if (_wafer) return _wafer;
  const t = canvasTex(512, 512, (g, W, H) => { g.fillStyle = '#9AA6B8'; g.fillRect(0, 0, W, H); const n = 22, s = W / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const cx = (i + .5) * s - W / 2, cy = (j + .5) * s - H / 2; if (Math.hypot(cx, cy) > W * .47) continue; g.fillStyle = `hsl(${200 + (i * 7 + j * 13) % 60},${30 + rnd() * 20}%,${45 + rnd() * 15}%)`; g.fillRect(i * s + 1, j * s + 1, s - 2, s - 2) } }, null);
  return _wafer = new THREE.MeshStandardMaterial({ map: t, metalness: 1, roughness: .15, envMapIntensity: 1.2 });
}
function buildItems(items) {
  const waferAt = [];
  const by = {}; for (const it of items) { if (!isFinite(it.x) || !isFinite(it.z)) continue; (by[it.t] || (by[it.t] = [])).push(it) }
  const white = batch(UNITBOX, M.white()), cw = batch(UNITBOX, M.casework()), ins = batch(UNITBOX, M.instr()), esdm = batch(UNITBOX, M.esdMat(), { cast: false }), aluD = batch(UNITBOX, M.aluDark()), wave = batch(UNITPLANE, screenMat('wave'), { cast: false }), offw = batch(UNITBOX, M.offwhite()), epoxy = batch(UNITBOX, M.epoxy()), dm = batch(UNITBOX, M.darkMetal()), steel = batch(UNITBOX, M.steel()),
    rackF = batch(UNITBOX, M.rackFace()), led = batch(UNITBOX, M.led(), { cast: false }), scr = batch(UNITBOX, M.screen(), { cast: false }), felt = batch(UNITBOX, M.felt()), oak = batch(UNITBOX, M.oak()),
    board = batch(UNITBOX, M.board()), alu = batch(UNITBOX, M.alu()), glass = batch(UNITBOX, M.glass(), { cast: false }), cyl = batch(UNITCYL, M.white()), cylMetal = batch(UNITCYL, M.steel()), lam = batch(UNITBOX, M.laminate());
  const put = (b, it, lx, y, lz, w, h, d, col) => { const [x, z] = loc(it, lx, lz); b.add(x, y, z, w, h, d, it.a || 0, col) };
  // lab gear: the Blender props when present, the code-built pieces otherwise
  const blp = n => !!KIT[n], blList = { oscilloscope: [], testChamber: [], probeStation: [], serverRack: [], powerSupply: [], waferPod: [] };
  for (const it of by.panel || []) { const q = dims(it); put(felt, it, 0, q.h / 2, 0, q.w, q.h, Math.max(.03, q.d), it.c ? mix('#AEB4AC', it.c, .25) : null); put(alu, it, 0, q.h + .008, 0, q.w, .016, .05) }
  for (const it of by.table || []) { const q = dims(it); put(cyl, it, 0, q.h - .02, 0, q.w, .04, q.w); put(cylMetal, it, 0, (q.h - .04) / 2, 0, .1, q.h - .04, .1); put(cylMetal, it, 0, .012, 0, Math.min(.6, q.w * .5), .024, Math.min(.6, q.w * .5)) }
  for (const it of by.rtable || []) { const q = dims(it); put(lam, it, 0, q.h - .02, 0, q.w, .04, q.d); for (const sx of [-1, 1]) { put(steel, it, sx * (q.w / 2 - .3), (q.h - .04) / 2, 0, .06, q.h - .04, Math.max(.1, q.d * .7)); put(steel, it, sx * (q.w / 2 - .3), .02, 0, .08, .04, Math.max(.1, q.d * .8)) } }
  // lab benches: white cabinets, black epoxy top, an instrument shelf on posts
  for (const it of by.bench || []) { const q = dims(it); put(cw, it, 0, (q.h - .04) / 2, 0, q.w - .04, q.h - .04, q.d - .06); put(dm, it, 0, .05, 0, q.w - .06, .1, q.d - .1); put(epoxy, it, 0, q.h - .015, 0, q.w, .03, q.d); put(esdm, it, 0, q.h + .002, .04, q.w - .12, .004, q.d - .2); for (let i = 1; i < 4; i++) for (const sz of [-1, 1]) put(aluD, it, -q.w / 2 + q.w * i / 4, (q.h - .02) / 2, sz * (q.d / 2 - .02), .012, q.h - .2, .006) }
  for (const it of by.shelf || []) { const q = dims(it); const y0 = q.y || .9; for (const sx of [-1, 1]) put(steel, it, sx * (q.w / 2 - .03), y0 + q.h / 2, 0, .04, q.h, .04); put(lam, it, 0, y0 + q.h, 0, q.w, .025, q.d);
    if (blp('powerSupply')) { const n = 2 + Math.floor(rnd() * 2); for (let k = 0; k < n; k++) { const lx = -q.w / 2 + q.w * (k + .5) / n + (rnd() - .5) * .2, [x, z] = loc(it, lx, 0), pod = blp('waferPod') && rnd() < .18; blList[pod ? 'waferPod' : 'powerSupply'].push({ x, y: y0 + q.h + .0125, z, a: it.a || 0, s: pod ? .85 : 1 }) } continue }
    const n = 2 + Math.floor(rnd() * 2); for (let k = 0; k < n; k++) { const lx = -q.w / 2 + q.w * (k + .5) / n + (rnd() - .5) * .2, hh = .12 + rnd() * .06; put(rnd() < .5 ? ins : dm, it, lx, y0 + q.h + .0125 + hh / 2, 0, .26, hh, Math.min(.26, q.d - .02)); put(led, it, lx - .05, y0 + q.h + .0125 + hh * .65, Math.min(.13, q.d / 2 - .01) + .003, .08, .022, .004, rnd() < .5 ? '#FF5A4E' : '#62F0A8') } }
  for (const it of by.rack || []) { if (blp('serverRack')) { const q = dims(it); blList.serverRack.push({ x: it.x, z: it.z, a: (it.a || 0) + Math.PI, w: q.w, h: q.h, d: q.d }); continue } const q = dims(it); put(rackF, it, 0, q.h / 2, 0, q.w, q.h, q.d); for (let r = 0; r < 7; r++) { put(dm, it, 0, .25 + r * .24, -(q.d / 2 + .004), q.w * .86, .2, .006); put(led, it, -q.w * .3 + (r % 3) * .05, .3 + r * .24, -(q.d / 2 + .009), .024, .024, .004, r % 4 === 0 ? '#FFB547' : '#62F0A8') } }
  for (const it of by.scope || []) { if (blp('oscilloscope')) { const q = dims(it); blList.oscilloscope.push({ x: it.x, y: q.y || 0, z: it.z, a: it.a || 0, w: q.w, h: q.h, d: q.d }); continue } const q = dims(it); const y0 = q.y || 0; put(ins, it, 0, y0 + q.h / 2, 0, q.w, q.h, q.d); put(dm, it, -q.w * .15, y0 + q.h * .55, q.d / 2 + .002, q.w * .56, q.h * .68, .004); { const [x, z] = loc(it, -q.w * .15, q.d / 2 + .0045); wave.add(x, y0 + q.h * .55, z, q.w * .5, q.h * .6, 1, it.a || 0) } for (let k = 0; k < 3; k++) put(dm, it, q.w * .22 + (k % 2) * .06, y0 + q.h * (.35 + k * .2), q.d / 2 + .006, .03, .03, .012) }
  for (const it of by.chamber || []) { if (blp('testChamber')) { const q = dims(it); blList.testChamber.push({ x: it.x, z: it.z, a: (it.a || 0) + Math.PI, w: q.w, h: q.h, d: q.d }); continue } const q = dims(it); put(white, it, 0, q.h / 2, 0, q.w, q.h, q.d); put(glass, it, 0, q.h * .55, -(q.d / 2 + .01), q.w * .45, q.h * .3, .02); put(dm, it, 0, q.h * .55, -(q.d / 2 + .004), q.w * .52, q.h * .37, .006); put(scr, it, q.w * .32, q.h * .8, -(q.d / 2 + .01), q.w * .18, q.h * .08, .01) }
  for (const it of by.probe || []) { if (blp('probeStation')) { const q = dims(it); blList.probeStation.push({ x: it.x, z: it.z, a: (it.a || 0) + Math.PI, w: q.w, d: q.d, s: q.w / KIT.probeStation.size.x }); continue } const q = dims(it); put(dm, it, 0, .4, 0, q.w, .8, q.d); put(steel, it, 0, .82, 0, q.w * .7, .04, q.d * .7); put(steel, it, 0, 1.05, q.d * .1, .1, .5, .1); put(dm, it, 0, 1.32, q.d * .1, .25, .14, .25) }
  for (const it of by.cabinet || []) { const q = dims(it); put(offw, it, 0, q.h / 2, 0, q.w, q.h, q.d); for (let r = 1; r < 3; r++) put(dm, it, 0, q.h * r / 3, -(q.d / 2 + .003), q.w * .96, .006, .004); put(lam, it, 0, q.h + .01, 0, q.w + .02, .02, q.d + .02) }
  for (const it of by.locker || []) { const q = dims(it); put(steel, it, 0, q.h / 2, 0, q.w, q.h, q.d) }
  for (const it of by.reception || []) { const q = dims(it); put(white, it, 0, q.h / 2, 0, q.w, q.h, q.d); put(oak, it, 0, q.h + .02, 0, q.w + .06, .04, q.d + .06);
    // a wafer on a plinth beside the desk
    { const [x, z] = loc(it, q.w / 2 + 1.1, 0); cyl.add(x, .5, z, .42, 1, .42); waferAt.push([x, 1.012, z]) } }
  for (const it of by.printer || []) { const q = dims(it); put(offw, it, 0, q.h / 2, 0, q.w, q.h, q.d); put(dm, it, 0, q.h + .02, 0, q.w * .8, .04, q.d * .6); put(scr, it, q.w * .3, q.h * .9, -(q.d / 2 + .003), .12, .07, .005) }
  for (const it of by.whiteboard || []) { const q = dims(it); const y0 = q.y || .9; put(board, it, 0, y0 + q.h / 2, 0, q.w, q.h, .03); put(alu, it, 0, y0 - .01, 0, q.w + .04, .03, .06) }
  for (const it of by.elevdoor || []) { const q = dims(it); for (const sx of [-1, 1]) put(steel, it, sx * q.w / 4, q.h / 2, 0, q.w / 2 - .02, q.h, .06); put(dm, it, 0, q.h + .08, 0, q.w + .24, .16, .1) }
  for (const it of by.booth || []) { const q = dims(it); put(glass, it, 0, q.h / 2, 0, q.w, q.h, q.d); put(alu, it, 0, q.h, 0, q.w + .04, .06, q.d + .04); put(felt, it, 0, .02, 0, q.w - .1, .04, q.d - .1, '#5C6E7A') }
  [white, cw, ins, esdm, aluD, wave, offw, epoxy, dm, steel, rackF, led, scr, felt, oak, board, alu, glass, cyl, cylMetal, lam].forEach(b => b.done());
  for (const n in blList) placeKit(n, blList[n]);
  for (const [x, y, z] of waferAt) { const w = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, .004, 64), waferMat()); w.position.set(x, y, z); w.rotation.z = .5; w.castShadow = true; root.add(w) }

  // Kenney models for the things a kit does well
  const kp = (name, list, o) => placeKit(name, list, o);
  kp('pottedPlant', (by.plant || []).map(it => { const q = dims(it); return { x: it.x, z: it.z, a: it.a, s: q.h / KIT.pottedPlant.size.y * (.9 + rnd() * .2) } }));
  // kitchen counters: a run of base cabinets (one with the sink); upper cabinets on the wall side
  const cab = [], sink = [], upper = [];
  for (const it of by.counter || []) { const q = dims(it), n = Math.max(1, Math.round(q.w / .6)), cw = q.w / n; for (let i = 0; i < n; i++) { const [x, z] = loc(it, -q.w / 2 + cw * (i + .5), 0); (i === Math.floor(n / 2) ? sink : cab).push({ x, z, a: (it.a || 0) + Math.PI, w: cw, h: q.h, d: q.d }) } }
  kp('kitchenCabinet', cab); kp('kitchenSink', sink);
  kp('kitchenCoffeeMachine', (by.coffee || []).map(it => { const q = dims(it); return { x: it.x, y: q.y, z: it.z, a: (it.a || 0) + Math.PI, s: q.w / KIT.kitchenCoffeeMachine.size.x } }));
  kp('kitchenFridgeLarge', (by.fridge || []).map(it => { const q = dims(it); return { x: it.x, z: it.z, a: (it.a || 0) + Math.PI, w: q.w, h: q.h, d: q.d } }));
  // in Kenney's TV and laptop the screen is the 'metal' part and the body is 'metalDark'
  kp('televisionModern', (by.screen || []).map(it => { const q = dims(it); return { x: it.x, y: q.y, z: it.z, a: (it.a || 0) + Math.PI, s: q.w / KIT.televisionModern.size.x } }), { mats: { metal: M.screen(), metalDark: std('tvBody', '#1C1E21', .4, .3) } });
  kp('loungeDesignSofa', (by.sofa || []).map(it => { const q = dims(it); return { x: it.x, z: it.z, a: (it.a || 0) + Math.PI, w: q.w, h: q.h, d: q.d } }), { mats: { carpetBlue: std('sofa', '#5A6470', .9) } });
}

// desks: Kenney desks scaled to each desk, with a monitor, keyboard and mouse at occupied ones; laptops at shared tables
function buildDesks(m) {
  const desks = m.desks || [], mon = [], kb = [], mouse = [], lap = [], plants = [], mugs = [];
  const topB = batch(UNITBOX, M.birch()), legB = batch(UNITBOX, M.graphite()), scrB = batch(UNITBOX, M.team()), mugB = batch(UNITCYL, std('mug', '#FFFFFF', .3), { cast: false });
  desks.forEach((d, i) => {
    if (!isFinite(d.x) || !isFinite(d.z)) return; const w = d.w > 0 ? d.w : 1.56, dd = d.dd > 0 ? d.dd : .78, it = { x: d.x, z: d.z, a: d.a || 0 }, sit = d.person >= 0;
    if (d.arr !== 'hot' && d.arr !== 'lab') {
      // open bench desking: a birch top on two graphite end frames (the RC car drives underneath)
      const put = (b, lx, y, lz, ww, hh, ddd, col) => { const [x, z] = loc(it, lx, lz); b.add(x, y, z, ww, hh, ddd, d.a || 0, col) };
      put(topB, 0, .76, 0, w, .03, dd); for (const sx of [-1, 1]) { put(legB, sx * (w / 2 - .04), .37, 0, .05, .74, dd - .1); put(legB, sx * (w / 2 - .04), .015, 0, .07, .03, dd - .04) }
      if (d.arr === 'bench') put(scrB, 0, .775 + .19, -(dd / 2 - .0125), w - .02, .38, .025, sit ? mix('#B4B8B2', teamColor(d.team), .5) : '#B4B8B2');
    }
    const top = d.arr === 'lab' ? .9 : d.arr === 'hot' ? .74 : .775;
    if (!sit) return;
    if (d.arr === 'hot') { const [x, z] = loc(it, 0, -.02); lap.push({ x, y: top, z, a: (d.a || 0) + Math.PI, s: 1.25 }); return }
    if (d.mon) { const [x, z] = loc(it, 0, -(dd / 2 - .2)); mon.push({ x, y: top, z, a: d.a || 0, s: 1.45 }) }
    { const [x, z] = loc(it, -.02, dd / 2 - .24); kb.push({ x, y: top, z, a: (d.a || 0) + Math.PI, s: 1.5 }) }
    { const [x, z] = loc(it, .32, dd / 2 - .22); mouse.push({ x, y: top, z, a: (d.a || 0) + Math.PI, s: 1.4 }) }
    if (d.arr !== 'lab' && rnd() < .35) { const [x, z] = loc(it, -(w / 2 - .14), -(dd / 2 - .16)); plants.push({ x, y: top, z, a: rnd() * 6, s: 1.5 + rnd() * .5, k: 1 + Math.floor(rnd() * 3) }) }
    { const look = PEOPLE.defaultLook(floorKey + '|' + d.id, d.arr); if (look.mug && d.arr !== 'lab') { const [x, z] = loc(it, -.42, dd / 2 - .2); mugB.add(x, top + .045, z, .07, .09, .07, 0, look.mugColor) } }
  });
  topB.done(); legB.done(); scrB.done(); mugB.done();
  // screens: a document, code or a chip layout, picked per desk
  { const kinds = ['doc', 'code', 'code', 'chip', 'chip'], sb = {}; for (const k of new Set(kinds)) sb[k] = batch(UNITPLANE, screenMat(k), { cast: false });
    for (const q of mon) { const c = Math.cos(q.a), s = Math.sin(q.a); sb[kinds[Math.floor(rnd() * kinds.length)]].add(q.x + .084 * s, q.y + .27, q.z + .084 * c, .5, .29, 1, q.a) } for (const k in sb) sb[k].done() }
  placeKit('computerScreen', mon, { mats: { metalDark: std('monBezel', '#1C1E21', .4, .3), metal: std('monBack', '#2E3135', .4, .5) } });
  placeKit('computerKeyboard', kb); placeKit('computerMouse', mouse); placeKit('laptop', lap, { mats: { metal: M.screen(), metalDark: std('lapBody', '#3A3E44', .45, .5) } });
  for (const k of [1, 2, 3]) placeKit('plantSmall' + k, plants.filter(p => p.k === k));
  // chairs: office chairs at desks (seat in the team color), stools at lab benches, guest and meeting chairs
  const task = [], stool = [], guest = [];
  for (const c of m.chairs || []) {
    if (!isFinite(c.x) || !isFinite(c.z)) continue; const d = c.desk >= 0 ? desks[c.desk] : null, col = d && d.person >= 0 ? teamColor(d.team) : '#59606A';
    const e = { x: c.x, z: c.z, a: (c.a || 0) + Math.PI, tint: mix('#4A525C', col, c.kind === 'stool' ? .8 : .5) };
    (c.kind === 'stool' ? stool : c.kind === 'task' ? task : guest).push(e);
  }
  const sTask = TASK_SEAT / seatHeight('chairDesk'), sStool = STOOL_SEAT / KIT.stoolBar.size.y, sGuest = .46 / seatHeight('chairModernFrameCushion');
  placeKit('chairDesk', task.map(e => Object.assign(e, { s: 1.3, h: KIT.chairDesk.size.y * sTask })), { tint: ['carpet'] });
  placeKit('stoolBar', stool.map(e => Object.assign(e, { s: sStool })), { tint: ['carpet'], mats: { wood: M.steel() } });
  placeKit('chairModernFrameCushion', guest.map(e => Object.assign(e, { s: sGuest })), { tint: ['carpetBlue'] });
}

/* ---------- people: the game's neutral seated figure, same looks (PEOPLE.defaultLook per desk) ---------- */
function buildPeople(m) {
  const desks = m.desks || [], people = m.people || [], figs = [];
  for (const c of m.chairs || []) { if (c.desk < 0) continue; const d = desks[c.desk]; if (!d || d.person < 0 || !people[d.person]) continue; figs.push({ c, d, look: PEOPLE.defaultLook(floorKey + '|' + d.id, d.arr) }) }
  if (!figs.length) return;
  const T = (g, x, y, z) => { g.translate(x, y, z); return g }, cylG = (rt, rb, h, n) => new THREE.CylinderGeometry(rt, rb, h, n);
  const torso = new THREE.LatheGeometry([[0, .06], [.125, .065], [.15, .1], [.158, .14], [.155, .26], [.152, .36], [.14, .42], [.1, .455], [.04, .47], [0, .472]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
  torso.scale(1, 1, .8); torso.rotateX(-.08); torso.translate(0, .555, .045);
  const pants = mergeGeometries([T(new THREE.BoxGeometry(.3, .13, .36), 0, .585, -.08), T(cylG(.052, .046, .5, 8), -.085, .3, -.255), T(cylG(.052, .046, .5, 8), .085, .3, -.255)].map(g => g.toNonIndexed()));
  const shoes = mergeGeometries([T(new THREE.BoxGeometry(.1, .07, .19), -.085, .035, -.3), T(new THREE.BoxGeometry(.1, .07, .19), .085, .035, -.3)].map(g => g.toNonIndexed()));
  const arm = new THREE.CylinderGeometry(.05, .046, 1, 8, 1, true); arm.translate(0, -.5, 0);
  const joint = new THREE.SphereGeometry(.05, 8, 6), hand = new THREE.SphereGeometry(.042, 8, 6), head = new THREE.SphereGeometry(.135, 16, 12);
  const eyes = mergeGeometries([T(new THREE.SphereGeometry(.017, 6, 4), -.047, .012, -.122), T(new THREE.SphereGeometry(.017, 6, 4), .047, .012, -.122)].map(g => g.toNonIndexed()));
  const glasses = mergeGeometries([T(new THREE.TorusGeometry(.029, .0055, 4, 12), -.047, .012, -.143), T(new THREE.TorusGeometry(.029, .0055, 4, 12), .047, .012, -.143), T(new THREE.BoxGeometry(.036, .006, .006), 0, .016, -.145)].map(g => g.toNonIndexed()));
  const badge = new THREE.BoxGeometry(.048, .064, .012); badge.rotateX(-.08); badge.translate(-.072, .87, -.095);
  const hemi = (r, y) => T(new THREE.SphereGeometry(r, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, y, 0);
  const cup = x => { const g = cylG(.05, .05, .045, 16); g.rotateZ(Math.PI / 2); g.translate(x, 0, 0); return g };
  const hats = {
    phones: mergeGeometries([new THREE.TorusGeometry(.146, .014, 8, 24, Math.PI), cup(-.142), cup(.142)].map(g => g.toNonIndexed())),
    beanie: mergeGeometries([hemi(.146, .035), T(cylG(.149, .149, .045, 20), 0, .055, 0), T(new THREE.SphereGeometry(.03, 10, 8), 0, .2, 0)].map(g => g.toNonIndexed())),
    cap: mergeGeometries([hemi(.143, .04), T(new THREE.BoxGeometry(.17, .014, .12), 0, .045, -.165), T(new THREE.SphereGeometry(.014, 8, 6), 0, .185, 0)].map(g => g.toNonIndexed())),
  };
  const fabric = c => new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: .9, envMapIntensity: .4 }), skin = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: .65, envMapIntensity: .45 });
  const n = figs.length, IM = (geo, mat, count, cast = true) => { const im = new THREE.InstancedMesh(geo, mat, count); im.castShadow = cast; im.receiveShadow = true; root.add(im); return im };
  const G = { torso: IM(torso, fabric(), n), pants: IM(pants, fabric(), n), shoes: IM(shoes, std('shoe', '#FFFFFF', .6), n, false), arm: IM(arm, fabric(), n * 4), joint: IM(joint, fabric(), n * 4, false), hand: IM(hand, skin, n * 2, false), head: IM(head, skin, n),
    eyes: IM(eyes, std('eye', '#24272B', .25), n, false), badge: IM(badge, std('badge', '#FFFFFF', .45), n, false) };
  const withGl = figs.filter(f => f.look.glasses), hatList = { phones: [], beanie: [], cap: [] }; figs.forEach(f => { if (f.look.hat !== 'none') hatList[f.look.hat].push(f) });
  G.glasses = IM(glasses, std('frames', '#24272B', .3, .4), Math.max(1, withGl.length), false);
  for (const k in hatList) G[k] = IM(hats[k], std('hat.' + k, '#FFFFFF', .85), Math.max(1, hatList[k].length));
  const B = new THREE.Matrix4(), B0 = new THREE.Matrix4(), A = new THREE.Matrix4(), HM = new THREE.Matrix4(), J = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], DIR = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  const headAt = new Map();
  figs.forEach((f, i) => {
    const { c, d, look } = f, surf = d.arr === 'lab' ? .9 : d.arr === 'hot' ? .74 : .775, team = teamColor(d.team);
    const dy = (d.arr === 'lab' ? STOOL_SEAT : TASK_SEAT) - .52; B0.makeRotationY(c.a || 0); B0.setPosition(c.x, 0, c.z); B.copy(B0); B.setPosition(c.x, dy, c.z);
    const shirt = look.labCoat ? mix('#EEEEEA', team, .42) : look.shirt === 'team' ? team : look.shirt; // lab smocks carry the team color too
    for (const k of ['torso', 'pants', 'badge']) G[k].setMatrixAt(i, B); G.shoes.setMatrixAt(i, d.arr === 'lab' ? B : B0);
    G.torso.setColorAt(i, _c.set(shirt)); G.pants.setColorAt(i, _c.set(look.pants)); G.shoes.setColorAt(i, _c.set(look.shoes)); G.badge.setColorAt(i, _c.set(team));
    for (let s = 0; s < 2; s++) {
      const sx = s ? 1 : -1; J[0].set(sx * .165, .955, .035);
      const lift = Math.max(-.05, Math.min(.12, (surf - .775) * .9)); J[1].set(sx * .205, .8 + lift - Math.max(0, dy) * .5, -.07); J[2].set(sx * .13, surf + .05 - dy, -.4);
      for (let k = 0; k < 2; k++) { DIR.subVectors(J[k + 1], J[k]); const len = DIR.length(); DIR.divideScalar(len); Q.setFromUnitVectors(DOWN, DIR); A.compose(J[k], Q, S.set(1, len, 1)); G.arm.setMatrixAt(4 * i + 2 * s + k, _m.multiplyMatrices(B, A)); A.makeTranslation(J[k].x, J[k].y, J[k].z); G.joint.setMatrixAt(4 * i + 2 * s + k, _m.multiplyMatrices(B, A)); G.arm.setColorAt(4 * i + 2 * s + k, _c.set(shirt)); G.joint.setColorAt(4 * i + 2 * s + k, _c.set(shirt)) }
      A.makeTranslation(J[2].x, J[2].y, J[2].z); G.hand.setMatrixAt(2 * i + s, _m.multiplyMatrices(B, A)); G.hand.setColorAt(2 * i + s, _c.set(look.tone));
    }
    HM.makeTranslation(0, 1.152, .035); const hm = new THREE.Matrix4().multiplyMatrices(B, HM); headAt.set(f, hm);
    G.head.setMatrixAt(i, hm); G.head.setColorAt(i, _c.set(look.tone)); G.eyes.setMatrixAt(i, hm);
  });
  withGl.forEach((f, j) => G.glasses.setMatrixAt(j, headAt.get(f)));
  for (const k in hatList) { hatList[k].forEach((f, j) => { G[k].setMatrixAt(j, headAt.get(f)); G[k].setColorAt(j, _c.set(f.look.hatColor)) }); if (!hatList[k].length) G[k].count = 0 }
  if (!withGl.length) G.glasses.count = 0;
}

// zone and room signs hanging from the ceiling line
let signs = [];
function buildSigns(list) {
  signs = [];
  for (const s of list) {
    if (!s || !s.lines || !isFinite(s.x)) continue;
    const c = document.createElement('canvas'), g = c.getContext('2d'), lines = s.lines.slice(0, 2).map(String);
    g.font = '600 64px Inter, system-ui, sans-serif'; const w1 = g.measureText(lines[0]).width; g.font = '500 40px Inter, system-ui, sans-serif'; const w2 = lines[1] ? g.measureText(lines[1]).width : 0;
    c.width = Math.ceil(Math.max(w1, w2) + 80); c.height = lines[1] ? 150 : 104; g.fillStyle = 'rgba(250,249,246,.94)'; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 18); g.fill();
    g.fillStyle = s.stripe || '#E4572E'; g.fillRect(0, 14, 22, c.height - 28);
    g.fillStyle = '#1D2023'; g.font = '600 64px Inter, system-ui, sans-serif'; g.textBaseline = 'top'; g.fillText(lines[0], 44, 18); if (lines[1]) { g.fillStyle = '#5D636A'; g.font = '500 40px Inter, system-ui, sans-serif'; g.fillText(lines[1], 44, 92) }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false })); const h = (s.h > 0 ? s.h : .6) * .9; sp.scale.set(h * c.width / c.height, h, 1); sp.position.set(s.x, isFinite(s.y) ? s.y : 2.9, s.z); sp.userData.base = sp.scale.clone(); sp.userData.y = sp.position.y; root.add(sp); signs.push(sp);
  }
}

/* ---------- camera views ---------- */
let tween = null;
function goView(v, instant) {
  const from = { p: camera.position.clone(), t: controls.target.clone() };
  if (instant || REDUCED) { camera.position.copy(v.p); controls.target.copy(v.t); controls.update(); return }
  tween = { from, to: v, t: 0 };
}
function makeViews(m) {
  const box = $('views'); box.innerHTML = ''; const W = m.w, D = m.d, V = [];
  const far = Math.max(1, Math.pow(1.4 / Math.max(.3, camera.aspect), .75));
  V.push({ n: 'Overview', p: new THREE.Vector3(W * .42 * far, Math.max(W, D) * .62 * far, D * .78 * far), t: new THREE.Vector3(0, 0, 0) });
  const occ = (m.desks || []).filter(d => d.person >= 0 && d.arr !== 'lab' && d.arr !== 'hot');
  if (occ.length) { const mx = occ.reduce((s, d) => s + d.x, 0) / occ.length, mz = occ.reduce((s, d) => s + d.z, 0) / occ.length; const d = occ.reduce((b, x) => Math.hypot(x.x - mx, x.z - mz) < Math.hypot(b.x - mx, b.z - mz) ? x : b);
    const c = Math.cos(d.a || 0), s = Math.sin(d.a || 0), ox = 2.6, oz = 3.1; V.push({ n: 'Desks', p: new THREE.Vector3(d.x + ox * c + oz * s, 1.7, d.z - ox * s + oz * c), t: new THREE.Vector3(d.x, .8, d.z) });
    const dd = d.dd > 0 ? d.dd : .78, it = { x: d.x, z: d.z, a: d.a || 0 }, [ax, az] = loc(it, -3.2, dd / 2 + 1.2), [bx, bz] = loc(it, 2.5, dd / 2 + 1.0);
    V.push({ n: 'RC car', p: new THREE.Vector3(ax, .45, az), t: new THREE.Vector3(bx, .38, bz) }) }
  const benches = (m.items || []).filter(i => i.t === 'bench');
  if (benches.length) { const mx = benches.reduce((s, b) => s + b.x, 0) / benches.length, mz = benches.reduce((s, b) => s + b.z, 0) / benches.length, b = benches.reduce((p, x) => Math.hypot(x.x - mx, x.z - mz) < Math.hypot(p.x - mx, p.z - mz) ? x : p);
    const [x, z] = loc(b, 2.4, 2.2); const [tx, tz] = loc(b, -.4, .2); V.push({ n: 'Lab', p: new THREE.Vector3(x, 1.75, z), t: new THREE.Vector3(tx, .95, tz) }) }
  const counter = (m.items || []).find(i => i.t === 'counter'); if (counter) { const [x, z] = loc(counter, 1.2, -4.2); V.push({ n: 'Kitchen', p: new THREE.Vector3(x, 1.7, z), t: new THREE.Vector3(counter.x, .9, counter.z) }) }
  const recep = (m.items || []).find(i => i.t === 'reception' || i.t === 'sofa'); if (recep) V.push({ n: 'Lobby', p: new THREE.Vector3(recep.x - 4, 2.4, recep.z - 5), t: new THREE.Vector3(recep.x, .7, recep.z) });
  V.forEach((v, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = v.n; b.setAttribute('aria-pressed', String(i === 0)); b.onclick = () => { box.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); goView(v) }; box.appendChild(b) });
  views = V; goView(V[0], true);
}
let views = [];

/* ---------- UI ---------- */
const sel = $('floorSel'); FLOORS.forEach(f => { const o = document.createElement('option'); o.value = f.key; o.textContent = f.name; sel.appendChild(o) });
sel.onchange = () => { buildFloor(sel.value); try { localStorage.setItem('hd-floor', sel.value) } catch (_) {} };
[['auto', 'Auto'], ['0', 'High'], ['1', 'Balanced'], ['2', 'Low']].forEach(([q, n]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.q = q; b.textContent = n; b.setAttribute('role', 'radio'); b.onclick = () => { qMode = q === 'auto' ? 'auto' : 'fixed'; applyQuality(q === 'auto' ? qLevel : +q); try { localStorage.setItem('hd-quality', q) } catch (_) {} }; $('quality').appendChild(b) });
$('quality').addEventListener('keydown', e => { if (!/Arrow(Left|Right)/.test(e.key)) return; e.preventDefault(); const bs = [...$('quality').querySelectorAll('.chip')], i = bs.findIndex(b => b.getAttribute('aria-checked') === 'true'), n = bs[(i + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length]; n.focus(); n.click() });
$('fold').onclick = () => { const m = $('more'), open = m.hidden; m.hidden = !open; $('fold').textContent = open ? 'Hide' : 'Show'; $('fold').setAttribute('aria-expanded', String(open)) };
controls.addEventListener('start', () => { tween = null; $('views').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', 'false')) });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); gtao.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); camera.aspect = w / h; camera.updateProjectionMatrix() }
addEventListener('resize', resize);

let last = performance.now(), acc = 0, frames = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (tween) { tween.t = Math.min(1, tween.t + dt / 1.1); const k = tween.t < .5 ? 4 * tween.t ** 3 : 1 - (-2 * tween.t + 2) ** 3 / 2; camera.position.lerpVectors(tween.from.p, tween.to.p, k); controls.target.lerpVectors(tween.from.t, tween.to.t, k); if (tween.t >= 1) tween = null }
  controls.update();
  for (const sp of signs) { const k = Math.min(2.2, Math.max(1, camera.position.distanceTo(sp.position) / 22)); sp.scale.copy(sp.userData.base).multiplyScalar(k); sp.position.y = sp.userData.y + .35 * (k - 1); sp.visible = camera.position.y > 1.1 }
  let tq = null; if (TQ && qPend.length < 6) { tq = gl.createQuery(); gl.beginQuery(TQ.TIME_ELAPSED_EXT, tq) }
  renderer.info.reset(); if (fxOn) composer.render(dt); else renderer.render(scene, camera); const info = renderer.info.render;
  if (tq) { gl.endQuery(TQ.TIME_ELAPSED_EXT); qPend.push(tq) } if (TQ) gpuPoll(); dtMs = dtMs * .95 + dt * 1000 * .05;
  acc += dt; frames++; if (acc > 1) { $('readout').textContent = `${Math.round(frames / acc)} fps${gpuMs >= 0 ? ' · GPU ' + gpuMs.toFixed(1) + ' ms' : ''} · ${(info.triangles / 1000).toFixed(0)}k tris · ${info.calls} draws`; autoQuality(acc); acc = 0; frames = 0 }
}

(async () => {
  try {
    await loadKit((d, n) => { $('loading').textContent = `Loading furniture… ${d} of ${n}` });
    let start = 'B2-1'; try { const s = localStorage.getItem('hd-floor'); if (s && FLOORS.some(f => f.key === s)) start = s } catch (_) {}
    try { const q = localStorage.getItem('hd-quality'); if (q && q !== 'auto' && LEVELS[+q]) { qMode = 'fixed'; qLevel = +q } } catch (_) {}
    sel.value = start; applyQuality(qLevel); buildFloor(start); $('loading').dataset.done = '1'; requestAnimationFrame(frame);
    window.__hd = { THREE, scene, camera, controls, renderer, composer, gtao, bloom, goView, get signs() { return signs }, get views() { return views }, buildFloor, KIT, seatHeight, setFx: v => { fxOn = v }, applyQuality, get quality() { return { mode: qMode, level: LEVELS[qLevel].n, gpuMs, timer: !!TQ } }, setMode: m => { qMode = m } };
  } catch (e) { console.error(e); fail("The furniture models didn't load, so the test floor can't be shown. Reload the page to try again.") }
})();
