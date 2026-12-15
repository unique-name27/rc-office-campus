// Screenshots and GPU frame times of the baked-light page on the real graphics card, through a hidden Edge window.
// usage: node prototypes/baked-light/bench.mjs shots|perf|all|ui [WxH]
//   shots  before/after PNGs of every view -> shots/<view>-realtime.png, shots/<view>-baked.png
//   perf   frame times per view and setup at WxH (default 1920x1080) -> shots/perf.json
// Serves this folder itself (a tiny static server on 127.0.0.1), so no dev server is needed.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const what = process.argv[2] || 'all', [W, H] = (process.argv[3] || '1920x1080').split('x').map(Number);
const SHOTS = join(HERE, 'shots'); mkdirSync(SHOTS, { recursive: true });
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9351, HTTP = 9352, PROF = join(tmpdir(), 'baked-light-edge');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.exr': 'application/octet-stream' };
const server = createServer((req, res) => {
  const p = join(HERE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(HERE) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); res.end(); return }
  const body = readFileSync(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(HTTP, '127.0.0.1');

try { rmSync(PROF, { recursive: true, force: true }) } catch (_) {} mkdirSync(PROF, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, `--window-size=${W},${H}`, '--force-device-scale-factor=1',
  '--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl-draft-extensions', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const t = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); const p = t.find(x => x.type === 'page');
      if (p) {
        ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
        ws.onmessage = e => { const m = JSON.parse(e.data);
          if (m.method === 'Runtime.exceptionThrown') console.error('page error:', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
          if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) console.error('page ' + m.params.type + ':', m.params.args.map(a => a.value || a.description).join(' ').slice(0, 500));
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } };
        return;
      }
    } catch (_) {}
    await sleep(250);
  }
  throw new Error('Edge did not start');
}
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) });
const evalJS = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value };
const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SHOTS, name + '.png'), Buffer.from(s.result.data, 'base64')) };

try {
  await connect();
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${HTTP}/index.html${what === 'ui' ? '' : '?clean'}` });
  let ok = false; for (let i = 0; i < 160; i++) { await sleep(250); try { if (await evalJS('!!(window.__bl&&window.__bl.ready)')) { ok = true; break } } catch (_) {} }
  if (!ok) throw new Error('page never became ready: ' + await evalJS('document.getElementById("err").textContent||document.getElementById("loading").textContent'));
  const gpu = await evalJS(`(()=>{const gl=__bl.renderer.getContext(),e=gl.getExtension('WEBGL_debug_renderer_info');return e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)})()`);
  console.log('GPU:', gpu);
  const views = await evalJS('__bl.views');
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (what === 'ui') { await sleep(2500); await shot('ui'); console.log('shot ui') }
  if (what === 'shots' || what === 'all') {
    for (let v = 0; v < views.length; v++) for (const mode of ['realtime', 'baked']) {
      await evalJS(`__bl.setPost(true);__bl.setMode('${mode}');__bl.setView(${v})`); await sleep(1500);
      await shot(`${slug(views[v])}-${mode}`); console.log('shot', views[v], mode);
    }
    await evalJS(`__bl.setMode('baked');__bl.setLightOnly(true);__bl.setView(0)`); await sleep(1500); await shot('overview-light-only'); await evalJS('__bl.setLightOnly(false)');
    await evalJS(`__bl.setMode('baked');__bl.setPost(false);__bl.setView(0)`); await sleep(1500); await shot('overview-baked-nopost'); await evalJS('__bl.setPost(true)');
  }
  if (what === 'perf' || what === 'all') {
    const res = { gpu, size: `${W}x${H}`, dpr: 1, sizes: await evalJS('__bl.sizes'), runs: [] };
    const SETUPS = [['realtime', true, 'Realtime + post (game High: shadows, GTAO, bloom, MSAA 4)'], ['baked', true, 'Baked + post (bloom, MSAA 4)'],
      ['realtime', false, 'Realtime, no post (game Low)'], ['baked', false, 'Baked, no post']];
    for (const v of ['Overview', 'Morning sun', 'Car eye'].map(n => views.indexOf(n))) for (const [mode, post, label] of SETUPS) {
      await evalJS(`__bl.setMode('${mode}');__bl.setPost(${post});__bl.setView(${v})`); await sleep(1200);
      const r = await evalJS('__bl.measure(240)'); res.runs.push({ view: views[v], setup: label, ...r }); console.log(views[v].padEnd(13), label.padEnd(60), JSON.stringify(r));
    }
    writeFileSync(join(SHOTS, `perf-${W}x${H}.json`), JSON.stringify(res, null, 1));
  }
} catch (e) { console.error('failed:', e.message) }
finally { try { await send('Browser.close') } catch (_) {} await sleep(800); try { edge.kill() } catch (_) {} server.close() }
process.exit(0);
