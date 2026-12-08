// Usage: node run.mjs <zip> <blob|bytes> [arch=64] [maxSwapGB=15]
// Serves ./web, drives headless Chrome over CDP, samples Chrome process RSS and system swap.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
const [file, mode = 'blob', arch = '64', maxSwap = '15'] = process.argv.slice(2);
const WEB = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'web');
const TY = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(WEB, p);
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TY[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.on('listening', r));
const url = `http://127.0.0.1:${server.address().port}/?mode=${mode}&arch=${arch}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gz-cdp-'));
const t0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--user-data-dir=' + dir, '--js-flags=--max-old-space-size=16384', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
let peakRss = 0, peakSwap = 0, result = null;
const swapGB = () => parseFloat(execSync('sysctl -n vm.swapusage').toString().match(/used = ([\d.]+)M/)[1]) / 1024;
const swap0 = swapGB();
const finish = (code) => {
  try { process.kill(-ch.pid, 'SIGKILL'); } catch {}
  const summary = { file: path.basename(file), mode, arch, ok: result?.ok ?? false, ms: result?.ms, wasm_memory: result?.wasm_memory,
    peak_chrome_process_rss_mb: Math.round(peakRss / 1024), swap_start_gb: +swap0.toFixed(2), swap_peak_gb: +peakSwap.toFixed(2), error: result?.error, entries: result?.entries };
  console.log('SUMMARY ' + JSON.stringify(summary));
  setTimeout(() => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(code); }, 1500);
};
setInterval(() => {
  try {
    const out = execSync(`ps -o rss= -g ${ch.pid}`).toString().trim().split(/\s+/).map(Number);
    peakRss = Math.max(peakRss, ...out);
  } catch {}
  const s = swapGB(); peakSwap = Math.max(peakSwap, s);
  if (s > +maxSwap) { log('WATCHDOG swap', s.toFixed(1)); result = { ok: false, error: 'swap watchdog' }; finish(5); }
  if (Date.now() - t0 > 40 * 60e3) { result = { ok: false, error: 'timeout' }; finish(6); }
}, 500);
const ws = await new Promise((r, j) => { let b = ''; ch.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) r(m[0]); }); setTimeout(() => j('no ws'), 20000); });
const s = new WebSocket(ws); await new Promise((r) => (s.onopen = r));
let id = 0; const P = new Map();
const send = (method, params = {}, sessionId) => new Promise((r) => { P.set(++id, r); s.send(JSON.stringify({ id, method, params, sessionId })); });
s.onmessage = async (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { P.get(m.id)?.(m.result ?? m.error); P.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled') {
    const x = m.params.args.map((a) => a.value ?? a.description).join(' ');
    if (x.startsWith('PROBE ')) { const d = JSON.parse(x.slice(6)); if ('ok' in d) { result = d; finish(d.ok ? 0 : 1); } else log(x); }
  }
  if (m.method === 'Inspector.targetCrashed') { result = { ok: false, error: 'renderer crashed' }; finish(3); }
};
const { targetInfos } = await send('Target.getTargets'); const pg = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: pg.targetId, flatten: true });
for (const d of ['Runtime', 'DOM', 'Page', 'Inspector']) await send(`${d}.enable`, {}, sessionId);
await send('Page.navigate', { url }, sessionId); await new Promise((r) => setTimeout(r, 2000));
const { root } = await send('DOM.getDocument', {}, sessionId);
const n = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' }, sessionId);
log('start', mode, arch, url);
await send('DOM.setFileInputFiles', { files: [path.resolve(file)], nodeId: n.nodeId }, sessionId);
