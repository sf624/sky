// Finds and starts headless Chrome, talks to it over the DevTools protocol (Node's own WebSocket), and serves page
// directories over HTTP. The one place that knows Chrome's flags.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const which = (name) => {
  for (const dir of (process.env.PATH || '').split(':')) {
    const f = path.join(dir, name);
    try { fs.accessSync(f, fs.constants.X_OK); return f; } catch {}
  }
  return null;
};

// SKY_CHROME, else the newest Chromium of Playwright's cache, else a Chrome on PATH.
export function findChrome() {
  if (process.env.SKY_CHROME) return process.env.SKY_CHROME;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  let dirs = [];
  try { dirs = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)); } catch {}
  dirs.sort((a, b) => +b.split('-')[1] - +a.split('-')[1]);
  for (const d of dirs) {
    for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const f = path.join(cache, d, sub);
      if (fs.existsSync(f)) return f;
    }
  }
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const f = which(n);
    if (f) return f;
  }
  throw new Error('No Chrome found: set SKY_CHROME, or install one (npx playwright install chromium).');
}

// The renderers. SwiftShader (the default) runs on the CPU anywhere and gives the same pixels on every run.
// SKY_GPU=1 asks for the GPU. On WSL2 (found by /dev/dxg), Mesa reaches the GPU through D3D12 only with
// GALLIUM_DRIVER=d3d12 (else it falls back to llvmpipe, on the CPU); the adapter is picked by name
// (SKY_GPU_ADAPTER, default NVIDIA). These flags were found on the owner's machine (WSL2, RTX 3090) in November 2026.
export function renderer() {
  const want = process.env.SKY_GPU && process.env.SKY_GPU !== '0';
  if (!want) return { name: 'swiftshader', flags: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-gl=angle'], env: {} };
  const wsl = fs.existsSync('/dev/dxg');
  return {
    name: wsl ? 'gpu-wsl' : 'gpu',
    flags: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'],
    env: wsl ? { GALLIUM_DRIVER: 'd3d12', MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.SKY_GPU_ADAPTER || 'NVIDIA' } : {},
  };
}

// A static server for page directories: one port, each directory under its own prefix (/0/, /1/, ...), so that a
// page and its base can be served together. Caching is off, so every load reads the files on disk.
// `handle(req, res, url)`, if given, answers a request first when it returns true (see d3d.mjs).
// The content types by extension (also d3d.mjs's): a module script loads only with a JavaScript type.
export const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.glsl': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};
// The land's tiles of a level fetched from elsewhere (a `base` in land/tiles.json: colour 2 and height 4) are
// served from the folder LAND_TILES (K/IX_IY.webp), so that no run needs the network: the index served with a page
// (landIndex) names /land-tiles/ as that level's base, and lists in `only` the tiles of land the folder holds (the
// page leaves the others to the coarser level). The folder is SKY_LAND_TILES (a whole level, for example the data
// site's), else tools/land (the few tiles the look entries name, see landMissing). SKY_LAND_TILES=net serves the
// index as it is: the tiles come from the data site.
const fixtures = path.join(import.meta.dirname, '..', 'land');
export const LAND_TILES = process.env.SKY_LAND_TILES || fixtures;
const LAND_NET = LAND_TILES === 'net';
export function landIndex(m, has) {
  const local = offset => (L, i) => {
    if (!L.base) return L;
    const k = offset + i;
    const there = L.land.filter((t) => has(`${k}/${t}`));
    return { ...L, base: '/land-tiles/', ...(there.length < L.land.length ? { only: there } : {}) };
  };
  return { ...m, levels: m.levels.map(local(0)), ...(m.relief && { relief: m.relief.map(local(m.levels.length)) }),
    ...(m.cover && { cover: local(5)(m.cover, 0) }) };
}
// An existing copy of v1 contains only 2/. Fall back to the fixtures
// for a missing level. Never fill gaps in a supplied level.
const heightTiles = !LAND_NET && fs.existsSync(path.join(LAND_TILES, '4')) ? LAND_TILES : fixtures;
const coverTiles = !LAND_NET && fs.existsSync(path.join(LAND_TILES, '5')) ? LAND_TILES : fixtures;
const landFile = t => path.join(t.startsWith('4/') ? heightTiles : t.startsWith('5/') ? coverTiles : LAND_TILES, `${t}.webp`);
const landHas = t => fs.existsSync(landFile(t));
// The tiles (K/IX_IY) of the list that the folder lacks (none with SKY_LAND_TILES=net).
export const landMissing = (tiles = []) => (LAND_NET ? [] : tiles.filter((t) => !landHas(t)));
// Answers a request for a page's land/tiles.json (file: the index on disk) with landIndex's; true when it did.
export function serveLandIndex(file, res) {
  if (LAND_NET || !file || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(landIndex(JSON.parse(fs.readFileSync(file, 'utf8')), landHas)));
  return true;
}
// The server's delay(pathname) gives the ms to hold back the answer to a request (a slow network for some files), or 0.
export async function startServer({ handle } = {}) {
  const roots = [];
  const server = http.createServer((req, res) => {
    const ms = api.delay ? api.delay(new URL(req.url, 'http://x').pathname) : 0;
    if (ms > 0) setTimeout(() => answer(req, res), ms);
    else answer(req, res);
  });
  const answer = (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (handle && handle(req, res, url)) return;
    const pathname = decodeURIComponent(url.pathname);
    const tile = !LAND_NET && /^\/land-tiles\/(\d\/\d+_\d+)\.webp$/.exec(pathname);
    const m = tile ? null : /^\/(\d+)(\/.*)$/.exec(pathname);
    const root = m && roots[+m[1]];
    let file = tile ? landFile(tile[1]) : root && path.join(root, m[2]);
    if (root && m[2] === '/land/tiles.json' && serveLandIndex(file, res)) return;
    if (root && file && !(file + path.sep).startsWith(root + path.sep) && file !== root) file = null;
    if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file || !fs.existsSync(file)) {
      res.writeHead(404, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  };
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const api = {
    delay: null,
    // The URL of a directory's index.html.
    url(root) {
      root = path.resolve(root);
      let i = roots.indexOf(root);
      if (i < 0) i = roots.push(root) - 1;
      return `http://127.0.0.1:${port}/${i}/index.html`;
    },
    close: () => server.close(),
  };
  return api;
}

// Starts Chrome with a fresh profile in a short temporary directory (Chrome puts sockets there; a long path makes
// it fail at start). Chrome dies with this process: it gets SIGKILL from the kernel when its parent dies
// (setpriv --pdeathsig), and close() kills its whole process group on exit, on a signal or on an error.
// The short temporary directory for profiles and base copies.
export const shortTmp = () => (os.tmpdir().length <= 24 ? os.tmpdir() : '/tmp');

// Removes profiles and base copies of this user older than a day: a run killed with SIGKILL leaves its own.
export function cleanStale() {
  const tmp = shortTmp(), day = Date.now() - 864e5;
  let names = [];
  try { names = fs.readdirSync(tmp); } catch {}
  for (const n of names) {
    if (!/^sky-(base-)?[A-Za-z0-9]{6}$/.test(n)) continue;
    const f = path.join(tmp, n);
    try {
      const st = fs.lstatSync(f);
      if (st.isDirectory() && st.uid === process.getuid() && st.mtimeMs < day) fs.rmSync(f, { recursive: true, force: true });
    } catch {}
  }
}

// Chrome can create DevToolsActivePort before writing the two lines.
// Give the contents the same 30 seconds that we allow for the file to appear.
export async function waitForDevTools(file, proc) {
  // The last line has no terminator. If Chrome appends a UUID, wait for all of it.
  const browserPath = /^\/devtools\/browser(?:\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})?$/i;
  const until = performance.now() + 30000;
  for (;;) {
    if (proc.exitCode !== null || proc.signalCode !== null) return null;
    try {
      const [port, endpoint] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && +port > 0 && +port <= 65535 && browserPath.test(endpoint)) {
        return `ws://127.0.0.1:${port}${endpoint}`;
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const left = until - performance.now();
    if (left <= 0) return null;
    await sleep(Math.min(100, left));
  }
}

export async function launchChrome() {
  const chrome = findChrome();
  const r = renderer();
  cleanStale();
  const tmp = shortTmp();
  const profile = fs.mkdtempSync(path.join(tmp, 'sky-'));
  const args = ['--headless=new', ...r.flags, '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--hide-scrollbars', '--window-size=1400,900', '--lang=en-US', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'];
  // The language of the page follows the browser's: pinned, like the time zone (see page.mjs).
  const env = { ...process.env, ...r.env, TMPDIR: profile, LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' };
  if (process.env.SKY_CHROME_LIBS) env.LD_LIBRARY_PATH = [process.env.SKY_CHROME_LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  delete env.DISPLAY; // headless must not touch a desktop; with DISPLAY set, headless Chrome on WSLg got no WebGL2
  delete env.WAYLAND_DISPLAY;
  const setpriv = process.platform === 'linux' && which('setpriv');
  const [cmd, cmdArgs] = setpriv ? [setpriv, ['--pdeathsig', 'KILL', chrome, ...args]] : [chrome, args];
  const proc = spawn(cmd, cmdArgs, { detached: true, stdio: ['ignore', 'ignore', 'pipe'], env });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-20000); });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    process.off('exit', close);
    try { process.kill(-proc.pid, 'SIGKILL'); } catch {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  process.on('exit', close);
  const portFile = path.join(profile, 'DevToolsActivePort');
  const url = await waitForDevTools(portFile, proc).catch(e => { close(); throw e; });
  if (!url) {
    close();
    const hint = /shared libraries/.test(stderr) ? '\nChrome lacks libraries: point SKY_CHROME_LIBS at them (tools/README.md).' : '';
    throw new Error(`Chrome did not start (${chrome}):\n${stderr.slice(-1500)}${hint}`);
  }
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const handlers = new Set();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject, method } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(`${method}: ${m.error.message}`));
      else resolve(m.result);
    } else if (m.method) for (const h of handlers) h(m);
  };
  // Once Chrome is gone (its process ended, or the connection closed), every call waiting and every later call
  // fails at once, instead of waiting for the time limit.
  let dead = null;
  const die = (why) => {
    if (dead) return;
    dead = new Error(`Chrome went away (${why})${stderr ? ':\n' + stderr.slice(-800) : ''}`);
    for (const { reject } of pending.values()) reject(dead);
    pending.clear();
    for (const h of handlers) h({ method: 'sky.chromeDied' });
  };
  ws.onclose = () => die('the DevTools connection closed');
  proc.on('exit', (code, sig) => die(`its process ended, ${sig || 'status ' + code}`));
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => { close(); reject(new Error('CDP connection failed')); };
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (dead) return reject(dead);
    if (ws.readyState !== WebSocket.OPEN) { die('the DevTools connection is not open'); return reject(dead); }
    const i = ++id;
    pending.set(i, { resolve, reject, method });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const version = await send('Browser.getVersion');
  return {
    renderer: r.name, chrome, version: version.product,
    send, on: (h) => handlers.add(h), off: (h) => handlers.delete(h), stderr: () => stderr, dead: () => dead,
    close() { try { ws.close(); } catch {} close(); },
  };
}

// The page's quality level (?quality=) for a query: max unless the query names one, so that the tools draw what
// they drew before there were levels, and never the automatic choice (which depends on the machine and the clock).
export function withQuality(query = '') {
  const q = query.startsWith('?') ? query.slice(1) : query;
  return /(^|&)quality=/.test(q) ? q : q + (q ? '&' : '') + 'quality=max';
}
