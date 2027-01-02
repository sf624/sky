// The commands that drive pages: trace, stills, drive, perf; and the helpers the checks share.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { shortTmp, sleep, withQuality } from './browser.mjs';
import { formatTrace } from './trace.mjs';
import { diffPng, fmtDiff } from './png.mjs';
import { waitLand } from './page.mjs';

const VIEWS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'views.json'), 'utf8'));

export const parseSize = (s) => {
  const [w, h] = s.split('x').map(Number);
  if (!(w > 0 && h > 0)) throw new Error(`--size WxH, not ${s}`);
  return { w, h };
};

// A view of views.json by name, with its frames and ms; or a plain query as a still.
export function view(name, q) {
  if (name) {
    const v = VIEWS.views.find((x) => x.name === name);
    if (!v) throw new Error(`no view ${name} in views.json (${VIEWS.views.map((x) => x.name).join(', ')})`);
    return { frames: VIEWS.frames, ms: VIEWS.ms, ...v, q: stillQuery(v.q) };
  }
  return { name: 'query', frames: VIEWS.frames, ms: VIEWS.ms, q: q || '' };
}
// The views of the refactor proof: what a move of code must leave as it was. They reach the main paths of the page:
// the day with low clouds (default), dusk, a moonless night (stars), thin cirrus (cirrus1), a cruising altitude
// near the cirrus (up-cirrus-11.5km) and the limb of the planet from 40 km (limb-40km). The size is small: on a
// two-core runner each view costs about a minute of loading, and the pixels the rest.
export const PROOF_SIZE = '160x90';
export const PROOF_VIEWS = 'default,dusk,night-dark,cirrus1,up-cirrus-11.5km,limb-40km';
export const viewSettings = () => ({ frames: VIEWS.frames, ms: VIEWS.ms });
// A still stands at rest: speed=0 unless the query sets the speed.
export const stillQuery = (q) => (/(^|&)speed=/.test(q) ? q : q ? q + '&speed=0' : 'speed=0');
export const viewNames = () => VIEWS.views.map((v) => v.name);

// A base page: a directory, or a git revision of this repository, exported to a temporary directory.
export function resolveBase(spec, repo) {
  if (fs.existsSync(spec) && fs.statSync(spec).isDirectory()) return path.resolve(spec);
  const rev = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', spec + '^{commit}'], { encoding: 'utf8' });
  if (rev.status !== 0) throw new Error(`--base ${spec}: neither a directory nor a git revision`);
  const dir = fs.mkdtempSync(path.join(shortTmp(), 'sky-base-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const tar = spawnSync('git', ['-C', repo, 'archive', '--format=tar', rev.stdout.trim()], { maxBuffer: 1 << 30 });
  const x = spawnSync('tar', ['-x', '-C', dir], { input: tar.stdout });
  if (tar.status !== 0 || x.status !== 0) throw new Error(`--base ${spec}: git archive failed`);
  console.log(`base: ${spec} (${rev.stdout.trim().slice(0, 12)}) in ${dir}`);
  return dir;
}

// Runs a view as views.json describes it: loads it, steps its frames (with its input after 2 frames), and saves
// a still (png) and/or its GL trace (traceFile). Returns { skip } when the machine lacks what the view needs, else
// { errors, warnings, lines, bytes }.
export async function runView(session, root, v, size, { png, traceFile } = {}) {
  if (v.font === 'ja' && !(await session.hasFont('ja'))) return { skip: 'no Japanese font on this machine' };
  const w = v.w || size.w, h = v.h || size.h;
  const p = await session.open(root, v.q, { w, h, dpr: v.dpr, hide: !v.ui, trace: traceFile ? v.frames : 0 });
  try {
    let left = v.frames;
    if (v.before || v.drag) {
      await p.step(2, v.ms);
      left -= 2;
      if (v.before) await p.eval(`(() => { ${v.before}; return 0; })()`);
      if (v.drag) {
        const [x0, y0, x1, y1] = v.drag.map((f, i) => Math.round(f * (i % 2 ? h : w)));
        await p.mouse({ type: 'mouseMoved', x: x0, y: y0 });
        await p.mouse({ type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
        for (let k = 1; k <= 5; k++) {
          await p.mouse({ type: 'mouseMoved', x: Math.round(x0 + (x1 - x0) * k / 5), y: Math.round(y0 + (y1 - y0) * k / 5), button: 'left', buttons: 1 });
        }
        await p.mouse({ type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
      }
    }
    // The land's tiles, where the page wants them (?land=1), on and drawn before the still's frames.
    await waitLand(p, { ms: v.ms });
    await p.step(left, v.ms);
    if (png) await p.shot(png);
    // The exposure the page shows the still at (log2; null on a page without window.__exposure).
    const exposure = png ? await p.eval('typeof window.__exposure === "number" ? window.__exposure : null') : null;
    // The white balance it shows the still with (window.__balance: red, green, blue; null on a page without it).
    const balance = png ? await p.eval('Array.isArray(window.__balance) ? window.__balance : null') : null;
    const r = { errors: p.errors, warnings: p.warnings, exposure, balance };
    if (traceFile) {
      const dump = await p.trace();
      const text = formatTrace(dump, [`query ?${v.q}`, `size ${w}x${h}${v.dpr ? ' at dpr ' + v.dpr : ''}, ${v.frames} frames of ${v.ms} ms`,
        `renderer ${session.chrome.renderer}: ${await session.renderer()}`]);
      fs.mkdirSync(path.dirname(traceFile), { recursive: true });
      fs.writeFileSync(traceFile, text);
      Object.assign(r, { lines: text.split('\n').length - 1, bytes: text.length, errors: [...p.errors, ...dump.errors.map((e) => 'trace: ' + e)] });
    }
    return r;
  } finally {
    await p.close();
  }
}

// The trace command: a view of views.json, or a query (by default the page as it opens, flying, 12 frames of
// 16 ms). Traces use one size on every renderer, so that traces of the GPU and of SwiftShader can be compared.
export const TRACE_SIZE = '480x270';
export async function trace(session, root, { view: name, q, frames, ms, size, file }) {
  const v = name ? view(name) : { name: 'query', q: q || '', frames: 12, ms: 16 };
  if (frames) v.frames = frames;
  if (ms) v.ms = ms;
  const t0 = Date.now();
  const r = await runView(session, root, v, size, { traceFile: file });
  return { file, seconds: ((Date.now() - t0) / 1000).toFixed(1), ...r, errors: r.errors || [], warnings: r.warnings || [] };
}

// Stills of the views (all, or a list), with an HTML page to look at them; with a base, each compared.
export async function stills(session, root, { views, size, dir, base }) {
  const names = views ? views.split(',') : viewNames();
  fs.mkdirSync(dir, { recursive: true });
  let ok = true;
  const rows = [];
  for (const name of names) {
    const v = view(name);
    const t0 = Date.now();
    const r = await runView(session, root, v, size, { png: path.join(dir, `${name}.png`) });
    if (r.skip) { console.log(`${name}: ${r.skip}: skipped`); continue; }
    let line = `${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`;
    const row = { name, q: v.q, page: `${name}.png` };
    if (base) {
      const b = await runView(session, base, v, size, { png: path.join(dir, `${name}.base.png`) });
      r.errors.push(...b.errors.map((e) => 'base: ' + e));
      const d = diffPng(path.join(dir, `${name}.base.png`), path.join(dir, `${name}.png`), { out: path.join(dir, `${name}.diff.png`) });
      Object.assign(row, { base: `${name}.base.png`, diff: `${name}.diff.png`, stats: fmtDiff(d) });
      line += `, against the base: ${fmtDiff(d)}`;
      if (d.max) ok = false;
    }
    if (r.errors.length) { ok = false; line += '\n  ERRORS: ' + r.errors.join('\n  '); }
    console.log(line);
    rows.push(row);
  }
  const cell = (f) => (f ? `<td><a href="${f}"><img src="${f}" width="480"></a></td>` : '');
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Stills</title>
<style>body{font:14px sans-serif;background:#222;color:#ddd}td{vertical-align:top;padding:4px}img{display:block}</style>
<table><tr><th></th><th>page</th>${base ? '<th>base</th><th>difference x8</th>' : ''}</tr>
${rows.map((r) => `<tr><td>${r.name}<br><small>?${r.q}</small><br><small>${r.stats || ''}</small></td>${cell(r.page)}${cell(r.base)}${cell(r.diff)}</tr>`).join('\n')}
</table>\n`);
  console.log(`${dir}/index.html`);
  return { ok };
}

// A scripted capture. SCRIPT: { q, w, h, dpr, mobile, hide (default true), seed, realDate, steps: [ ['step', n, ms], ['shot', file], ['shot', file, {x, y, width,
// height}], ['eval', js], ['mouse', {type, x, y, button, buttons, clickCount}], ['size', w, h], ['sleep', ms],
// ['draws'], ['frames', n] (real browser frames) ] }
export async function drive(session, root, script, size) {
  const p = await session.open(root, script.q || '', { w: script.w || size.w, h: script.h || size.h, hide: script.hide, dpr: script.dpr, mobile: script.mobile,
    seed: script.seed, ...(script.realDate ? { epoch: null } : {}) });
  try {
    for (const [op, a, b] of script.steps || []) {
      if (op === 'step') await p.step(a, b ?? 50);
      else if (op === 'shot') { await p.shot(path.resolve(a), b); console.log('shot:', path.resolve(a)); }
      else if (op === 'eval') console.log('eval:', JSON.stringify(await p.eval(a)));
      else if (op === 'mouse') await p.mouse(a);
      else if (op === 'size') await p.size(a, b);
      else if (op === 'sleep') await sleep(a);
      else if (op === 'draws') console.log('draws:', JSON.stringify(await p.draws()));
      else if (op === 'land') console.log('land: ready after', await waitLand(p, { ms: a ?? 50 }), 'frames');
      else if (op === 'frames') for (let i = 0; i < (a || 1); i++) await p.eval('window.__realFrame().then(() => 0)');
      else throw new Error(`drive: unknown step ${op}`);
    }
    console.log(p.errors.length ? 'ERRORS:\n  ' + p.errors.join('\n  ') : 'no errors');
    return p.errors.length ? 1 : 0;
  } finally {
    await p.close();
  }
}

const PERF_STARTUP_MS = 60_000;
const PERF_FRAME_GRACE_MS = 5_000;

// Real time, no fake clock: the time from navigation to the first draw of each canvas and to its first
// picture (the first draw to the canvas itself), the long tasks of the main thread until then, the frame rate,
// and per canvas and kind of draw (target, size, program) the GPU time (EXT_disjoint_timer_query_webgl2).
export const PERF = `(() => {
  const G = window.__perf = { first: {}, picture: {}, long: [], kinds: {}, frames: 0, on: false,
    draws: 0, shownFrames: 0, unframedDraws: 0, timerAvailable: false, disjoint: false };
  const hidden = () => document.hidden === true || document.visibilityState === 'hidden';
  let wasHidden = hidden();
  document.addEventListener?.('visibilitychange', () => { wasHidden ||= hidden(); });
  // Track readiness from the first sky picture and require a picture in the FPS window.
  // Both checks are independent of elapsed queries.
  let steadyPicture = false, skyInterrupted = false, skyObserver;
  const noteSkyChanges = (records) => {
    // The old values reveal a transition even when the page is already ready again.
    skyInterrupted ||= records.some(record => record.oldValue !== 'ready');
  };
  G.checkVisit = (requireSteadyPicture = false) => {
    if (wasHidden || hidden()) throw new Error('perf: page hidden since navigation');
    const state = document.querySelector('[data-sky]')?.dataset.sky;
    if (requireSteadyPicture && state !== 'ready') skyInterrupted = true;
    if (state === 'failed') throw new Error('perf: page reports data-sky="failed"');
    if (requireSteadyPicture && skyInterrupted) throw new Error('perf: page lost data-sky="ready" before measurement finished');
    if (requireSteadyPicture && !steadyPicture) throw new Error('perf: no sky canvas picture during frame measurement');
    return state;
  };
  const startWatchingSky = (skyState) => {
    if (typeof MutationObserver !== 'function') return;
    skyObserver = new MutationObserver(noteSkyChanges);
    skyObserver.observe(skyState, { attributeFilter: ['data-sky'], attributeOldValue: true });
  };
  G.stopWatchingSky = () => {
    if (!skyObserver) return;
    noteSkyChanges(skyObserver.takeRecords());
    skyObserver.disconnect();
    skyObserver = undefined;
  };
  // The animation-frame timestamps and performance.now() use the document's navigation time origin.
  // The first partial interval starts at navigation (0), even before this probe runs. The last ends
  // when the first ready sky draw to the default framebuffer returns, before compositor presentation.
  // Include both partials in the maximum. Without a frame observation or picture time it is unknown.
  const startup = G.startup = { firstPictureMs: null, frames: 0, firstPartialMs: null, lastPartialMs: null, longestGapMs: null };
  let startupFrame = null, startupTimer = null, lastFrame = null, longestFrameGap = 0;
  const validTime = (t) => Number.isFinite(t) && t >= 0;
  const finishStartup = (t) => {
    if (G.startupDone) return;
    G.startupDone = true;
    if (startupFrame !== null) cancelAnimationFrame(startupFrame);
    if (startupTimer !== null) clearTimeout(startupTimer);
    if (!validTime(t) || (lastFrame !== null && t < lastFrame)) return;
    startup.firstPictureMs = t;
    if (lastFrame === null) return;
    startup.lastPartialMs = t - lastFrame;
    startup.longestGapMs = Math.max(startup.firstPartialMs, longestFrameGap, startup.lastPartialMs);
  };
  const tickStartup = (t) => {
    startupFrame = null;
    if (G.startupDone) return;
    if (document.readyState !== 'loading') {
      const sky = document.getElementById('sky');
      if (!sky || sky.closest('[data-sky]')?.dataset.sky === 'failed') return finishStartup();
    }
    if (validTime(t) && (lastFrame === null || t > lastFrame)) {
      if (lastFrame === null) startup.firstPartialMs = t;
      else longestFrameGap = Math.max(longestFrameGap, t - lastFrame);
      lastFrame = t;
      startup.frames++;
    }
    startupFrame = requestAnimationFrame(tickStartup);
  };
  G.stopStartup = () => finishStartup();
  if (typeof requestAnimationFrame === 'function') {
    startupFrame = requestAnimationFrame(tickStartup);
    startupTimer = setTimeout(G.stopStartup, ${PERF_STARTUP_MS});
  }
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) G.long.push([e.startTime, e.duration]); })
      .observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  const P = WebGL2RenderingContext.prototype, use = P.useProgram, bind = P.bindFramebuffer, vp = P.viewport;
  const begin = P.beginQuery, end = P.endQuery, parameter = P.getParameter;
  const pending = new Map(), pageTimers = new WeakSet(), shown = new Set(), timedFrames = new Set();
  const discard = (gl, queries) => {
    for (const [q] of queries) gl.deleteQuery(q);
    pending.delete(gl);
  };
  // Sky can run its own elapsed query (auto quality or stats). Leave that query alone.
  const elapsed = gl => gl.__ext?.TIME_ELAPSED_EXT ?? 0x88bf;
  P.beginQuery = function (target, q) {
    const result = begin.call(this, target, q);
    if (q && target === elapsed(this)) pageTimers.add(this);
    return result;
  };
  P.endQuery = function (target) {
    const result = end.call(this, target);
    if (target === elapsed(this)) pageTimers.delete(this);
    return result;
  };
  // A page read can consume the disjoint flag before the probe next polls.
  P.getParameter = function (name) {
    const value = parameter.call(this, name);
    const queries = pending.get(this);
    if (queries && value === true && name === this.__ext.GPU_DISJOINT_EXT) {
      G.disjoint = true;
      discard(this, queries);
    }
    return value;
  };
  let ids = 0;
  P.useProgram = function (p) { this.__prog = p ? (p.__id || (p.__id = ++ids)) : 0; return use.call(this, p); };
  P.bindFramebuffer = function (t, f) { if (t !== this.READ_FRAMEBUFFER) this.__fb = f; return bind.call(this, t, f); };
  P.viewport = function (x, y, w, h) { this.__vp = w + 'x' + h; return vp.call(this, x, y, w, h); };
  const timeDraw = function (draw, args, id) {
    G.draws++;
    // Count submitted canvas frames independently of the order or success of their queries.
    const frame = this.__fb ? null : document.timeline.currentTime;
    if (Number.isFinite(frame)) G.shownFrames = shown.add(frame).size;
    else if (!this.__fb) G.unframedDraws++;
    if (!this.__ext) return draw.apply(this, args);
    G.timerAvailable = true;
    if (pageTimers.has(this)) return draw.apply(this, args);
    const q = this.createQuery();
    if (!q) return draw.apply(this, args);
    const key = id + (this.__fb ? ' offscreen ' : ' canvas ') + (this.__vp || '?') + ' prog' + this.__prog;
    const target = this.__ext.TIME_ELAPSED_EXT;
    begin.call(this, target, q);
    let drew = false;
    try {
      const result = draw.apply(this, args);
      let queries = pending.get(this);
      if (!queries) pending.set(this, queries = []);
      queries.push([q, key, frame]);
      drew = true;
      return result;
    } finally {
      end.call(this, target);
      if (!drew) this.deleteQuery(q);
    }
  };
  const measureDraw = (draw) => function (...args) {
    const id = this.canvas.id || '?';
    if (!(id in G.first)) G.first[id] = performance.now();
    // Keep the first draw-to-canvas timestamps used in the existing output.
    if (!this.__fb && !(id in G.picture) && document.querySelector('[data-sky]')?.dataset.sky !== 'loading') G.picture[id] = performance.now();
    if (this.__ext === undefined) this.__ext = this.getExtension('EXT_disjoint_timer_query_webgl2');
    if (id === 'sky') G.skyTimerAvailable = !!this.__ext;
    const result = G.on ? timeDraw.call(this, draw, args, id) : draw.apply(this, args);
    if ((!G.startupDone || (G.samplingFrames && !steadyPicture)) && !this.__fb && id === 'sky') {
      const skyState = this.canvas.closest?.('[data-sky]');
      if (skyState?.dataset.sky === 'ready' && this.canvas === document.getElementById('sky') && !this.isContextLost?.()) {
        if (!G.startupDone) {
          finishStartup(performance.now());
          startWatchingSky(skyState);
        }
        if (G.samplingFrames) steadyPicture = true;
      }
    }
    return result;
  };
  P.drawArrays = measureDraw(P.drawArrays);
  P.drawElements = measureDraw(P.drawElements);  // The wing uses an index buffer.
  const poll = () => {
    for (const [gl, queries] of pending) {
      const ready = [];
      for (let i = queries.length - 1; i >= 0; i--) {
        const [q, key, frame] = queries[i];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
        ready.push([key, frame, gl.getQueryParameter(q, gl.QUERY_RESULT)]);
        gl.deleteQuery(q);
        queries.splice(i, 1);
      }
      // Read once per context, even if none are ready. A disjoint also invalidates
      // pending queries, whose later results cannot be accepted after the flag clears.
      const disjoint = parameter.call(gl, gl.__ext.GPU_DISJOINT_EXT);
      if (disjoint !== false) {
        if (disjoint === true) G.disjoint = true;
        discard(gl, queries);
        continue;
      }
      if (!queries.length) pending.delete(gl);
      for (const [key, frame, ns] of ready) {
        if (!Number.isFinite(ns) || ns < 0) continue;
        (G.kinds[key] || (G.kinds[key] = [])).push(ns / 1e6);
        // Keep the legacy count of frames with a returned canvas sample.
        if (Number.isFinite(frame)) G.frames = timedFrames.add(frame).size;
      }
    }
  };
  setInterval(poll, 20);
  G.finish = () => {
    G.on = false;
    G.stopWatchingSky();
    G.checkVisit(G.samplingFrames === false);
    poll();
    for (const [gl, queries] of pending) discard(gl, queries);
    return G;
  };
})()`;

export function gpuSummary({ frames, kinds = {}, draws: submitted, shownFrames, unframedDraws, disjoint }) {
  let totalMs = 0, samples = 0, invalid = false;
  const passes = [];
  for (const [kind, times] of Object.entries(kinds)) {
    const sorted = times.filter(time => Number.isFinite(time) && time >= 0);
    const draws = sorted.length;
    if (draws !== times.length) invalid = true;
    if (!draws) continue;
    samples += draws;
    for (const time of sorted) totalMs += time;
    sorted.sort((a, b) => a - b);
    passes.push([kind, {
      draws,
      medianMs: sorted[Math.floor(draws / 2)],
      p90Ms: sorted[Math.floor(draws * 0.9)],
    }]);
  }
  const complete = !invalid && !disjoint && !unframedDraws && (submitted === undefined || submitted === samples)
    && (shownFrames === undefined || shownFrames === frames);
  const frameMs = complete && Number.isInteger(frames) && frames > 0 && samples > 0 && Number.isFinite(totalMs)
    ? totalMs / frames : null;
  return { frameMs, passes: Object.fromEntries(passes) };
}

// The overlay rounds the texture and canvas estimate to whole decimal MB
// and the renderer's drawing scale to two decimal places.
function readPerfStats(document, search, debug) {
  const unknown = { textureCanvasEstimateMB: null, drawScale: null };
  const params = new URLSearchParams(search);
  if (!params.has('stats') || params.get('stats') === '0') return unknown;
  if (document.getElementById('sky')?.closest('[data-sky]')?.dataset?.sky !== 'ready') return unknown;

  const overlays = document.querySelectorAll('.stats');
  if (overlays.length !== 1) return unknown;
  const [overlay] = overlays;
  if (overlay.tagName !== 'PRE' || overlay.parentElement !== document.body || overlay.childElementCount !== 0) return unknown;

  const text = overlay.textContent;
  if (typeof text !== 'string') return unknown;
  const lines = text.split('\n');
  const memory = lines.filter(line => /^\s*GPU\s+memory\b/i.test(line));
  if (memory.length !== 1) return unknown;
  const match = /^GPU memory (0|[1-9]\d*) MB$/.exec(memory[0]);
  if (!match) return unknown;

  // Check the surrounding rows written by showStats. The memory row is
  // present even while loading, and free-form renderer text can follow it.
  const index = lines.indexOf(memory[0]);
  if (!/^context lost \d+, failed \d+$/.test(lines[index + 1])) return unknown;
  const firstIndex = lines[index - 1]?.startsWith('start ') ? index - 2 : index - 1;
  if (!/^first picture \d+\.\d s$/.test(lines[firstIndex])) return unknown;
  const drawnPicture = /^picture ([1-9]\d*x[1-9]\d*), frame ([1-9]\d*x[1-9]\d*), scale (\d+\.\d{2})$/;
  if (!lines.slice(0, firstIndex).some(line => drawnPicture.test(line))) return unknown;

  const mb = Number(match[1]);
  const textureCanvasEstimateMB = Number.isSafeInteger(mb) ? mb : null;
  let drawScale = null;
  if (text.length <= 4096 && debug?.picture && debug?.frame) {
    const pictureRows = lines.filter(line => /^\s*picture\b/i.test(line));
    const pictureRow = lines[firstIndex - 2];
    const sizes = drawnPicture.exec(pictureRow);
    // Require a unique picture row in the stats block with matching debug sizes.
    if (sizes && pictureRows.length === 1 && pictureRows[0] === pictureRow && lines[firstIndex - 1]?.startsWith('clouds ')
      && Array.isArray(debug.picture) && Array.isArray(debug.frame)
      && sizes[1] === debug.picture.join('x') && sizes[2] === debug.frame.join('x')) {
      const scale = Number(sizes[3]);
      if (sizes[3].length === 4 && scale > 0 && scale <= 1) drawScale = scale;
    }
  }
  return { textureCanvasEstimateMB, drawScale };
}

export function readPerfMemory(document, search) {
  return readPerfStats(document, search).textureCanvasEstimateMB;
}

function readPerfRevision(document) {
  // tools/stamp.mjs writes this meta into the published page's head.
  const stamps = document.querySelectorAll('meta[name="sky-version"]');
  if (stamps.length !== 1 || stamps[0].parentElement !== document.head) return null;
  return perfRevision(stamps[0].content);
}

const perfRevision = value => typeof value === 'string' && value.length === 40 && /^[0-9a-f]{40}$/.test(value) ? value : null;

// Take a snapshot after timing. The renderer's debug frame is the scene pass,
// and its picture is the temporal mean. Neither is inferred from canvas size.
const PERF_RENDERER_LIMIT = 256;
const PERF_SAMPLE = `(() => {
  const perfRevision = ${perfRevision};
  window.__perf?.checkVisit(true);
  const canvas = document.getElementById('sky');
  let debug;
  if (canvas?.closest('[data-sky]')?.dataset.sky === 'ready') {
    try { debug = window.__debug?.(); } catch {}
  }
  const renderer = debug?.renderer;
  return {
    quality: debug?.quality, scenePass: debug?.frame, picture: debug?.picture,
    sceneQuery: debug?.query,
    renderer: typeof renderer === 'string' && renderer.length <= ${PERF_RENDERER_LIMIT} ? renderer : null,
    css: canvas && [canvas.clientWidth, canvas.clientHeight],
    canvas: canvas && [canvas.width, canvas.height],
    dpr: window.devicePixelRatio,
    ...(${readPerfStats})(document, location.search, debug),
    revision: (${readPerfRevision})(document),
  };
})()`;

// Keep only scene values of known types. Never emit the page's debug URL,
// arbitrary query parameters, or the browser's free-form renderer string.
function perfScene(query) {
  if (typeof query !== 'string' || !query) return null;
  const params = new URLSearchParams(query), scene = {};
  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const numeric = ['date', 'time', 'year', 'alt', 'lat', 'lon', 'yaw', 'pitch', 'heading', 'bank', 'climb', 'speed',
    'cloud', 'mid', 'cirrus', 'haze', 'wind', 'moon', 'aurora', 'res'];
  for (const key of numeric) {
    const value = params.get(key);
    if (number.test(value) && Number.isFinite(+value)) scene[key] = +value;
  }
  const at = params.get('at')?.split(',');
  if (at?.length === 2 && at.every(value => number.test(value) && Number.isFinite(+value))) scene.at = at.map(Number);
  const choices = { clock: ['solar', 'utc'], weather: ['local'], wing: ['left', 'right'], row: ['wing'],
    pane: ['0'], cupola: ['1'], land: ['1'], relief: ['0'], aerial: ['gsi'], pixels: ['fhd', 'wqhd', '4k'] };
  for (const [key, allowed] of Object.entries(choices)) {
    const value = params.get(key);
    if (allowed.includes(value)) scene[key] = value;
  }
  return Object.keys(scene).length ? scene : null;
}

export function buildPerfSample({ q = '', rendererMode, requestedDpr, snapshot = {}, counters = {}, noGpu = false }) {
  const oneOf = (value, allowed) => allowed.includes(value) ? value : null;
  const levels = ['low', 'mid', 'high', 'max'];
  const requested = new URLSearchParams(withQuality(q)).get('quality');
  const size = (value, min = 1) =>
    Array.isArray(value) && value.length === 2 && value.every(n => Number.isInteger(n) && n >= min) ? value : null;
  const dpr = value => Number.isFinite(value) && value > 0 ? value : null;
  const ms = value => Number.isFinite(value) && value >= 0 ? value : null;
  return {
    rendererMode: oneOf(rendererMode, ['gpu-wsl', 'gpu', 'swiftshader']),
    quality: { requested: oneOf(requested, ['auto', ...levels]), measured: oneOf(snapshot.quality, levels) },
    size: { css: size(snapshot.css, 0), canvas: size(snapshot.canvas, 0), scenePass: size(snapshot.scenePass), picture: size(snapshot.picture) },
    scene: perfScene(snapshot.sceneQuery),
    dpr: { requested: dpr(requestedDpr), measured: dpr(snapshot.dpr) },
    startupMs: { firstSkyDraw: ms(counters.first?.sky), firstSkyPicture: ms(counters.picture?.sky) },
    gpuTimer: { enabled: !noGpu, available: oneOf(counters.skyTimerAvailable, [true, false]) },
  };
}

// Match known renderer formats within a fixed input bound. Adapter names and
// driver versions can be identifying, so only fixed labels leave this classifier.
const ANGLE_OPENGL = /^ANGLE \((?:Microsoft(?: Corporation)?|Mesa(?:\/X\.org)?), ([a-z\d ._+,()-]{1,140}), OpenGL (?:ES )?\d\.\d(?: ?\(Core Profile\))?(?: Mesa [a-z\d.+~_-]{1,48})?\)$/i;
const D3D12_ADAPTER = /^D3D12 \(([a-z\d ._+()-]{1,120})\)$/i;
const ANGLE_D3D11 = /^ANGLE \(([a-z\d .()-]{1,48}), ([a-z\d ._+()-]{1,120}) Direct3D11 vs_[45]_[01](?:_level_9_[13])? ps_[45]_[01](?:_level_9_[13])?, D3D11\)$/i;
const SWIFTSHADER = /^(?:Google SwiftShader|ANGLE \(Google(?: Inc\.)?, Vulkan \d\.\d\.\d{1,4} \(SwiftShader Device \(Subzero\)(?: \(0x[\da-f]{4,8}\))?\), SwiftShader driver\))$/i;
const MESA_SOFTWARE = /^(?:llvmpipe \(LLVM \d{1,3}\.\d{1,3}\.\d{1,3}, \d{1,3} bits\)|softpipe)$/i;
const BASIC_RENDER_DRIVER = /^Microsoft Basic Render Driver(?: \(0x[\da-f]{4,8}\))?$/i;

function perfGpuVendor(adapter) {
  if (/\b(?:swiftshader|llvmpipe|softpipe|software|basic render driver)\b/i.test(adapter)) return null;
  if (/^NVIDIA\b/i.test(adapter)) return 'nvidia';
  if (/^(?:AMD|ATI|Advanced Micro Devices)\b/i.test(adapter)) return 'amd';
  if (/^Intel\b/i.test(adapter)) return 'intel';
  return null;
}

function classifyPerfRenderer(renderer, rendererMode, platform) {
  const unknown = { backend: 'unknown', gpuVendor: null };
  if (typeof renderer !== 'string' || renderer.length > PERF_RENDERER_LIMIT) return unknown;
  const angleGl = ANGLE_OPENGL.exec(renderer)?.[1] ?? '';
  const d3d12 = D3D12_ADAPTER.exec(angleGl);
  const d3d11 = ANGLE_D3D11.exec(renderer);
  const basicDriver = (d3d11 && /^Microsoft(?: Corporation)?$/i.test(d3d11[1]) && BASIC_RENDER_DRIVER.test(d3d11[2]))
    || (d3d12 && BASIC_RENDER_DRIVER.test(d3d12[1]));
  // A GPU launch can fall back to software. The launch mode alone never identifies the renderer.
  if (SWIFTSHADER.test(renderer) || MESA_SOFTWARE.test(renderer) || MESA_SOFTWARE.test(angleGl) || basicDriver) {
    return { backend: 'software', gpuVendor: null };
  }
  // The local launcher selects gpu-wsl from /dev/dxg. The observed API
  // must agree with the launcher and the OS before identifying either backend.
  if (platform === 'linux' && rendererMode === 'gpu-wsl' && d3d12) {
    const gpuVendor = perfGpuVendor(d3d12[1]);
    if (gpuVendor) return { backend: 'wsl-angle-d3d12', gpuVendor };
  }
  if (platform === 'win32' && rendererMode === 'gpu' && d3d11) {
    const vendor = perfGpuVendor(d3d11[1]);
    const gpuVendor = perfGpuVendor(d3d11[2]);
    if (vendor && vendor === gpuVendor) return { backend: 'native-d3d11', gpuVendor };
  }
  return unknown;
}

export function buildPerfContext({ browserProduct, rendererMode, platform, renderer, emulation } = {}) {
  // Browser.getVersion provides a product string for the local Chromium session.
  const major = typeof browserProduct === 'string' && browserProduct.length <= 48
    ? /^(?:Chrome|HeadlessChrome|Chromium|Edg)\/([1-9]\d{0,2})\.\d{1,5}\.\d{1,5}\.\d{1,5}$/.exec(browserProduct)?.[1]
    : null;
  const flag = value => typeof value === 'boolean' ? value : null;
  return {
    browser: { engine: major ? 'blink' : 'unknown', major: major ? Number(major) : null },
    ...classifyPerfRenderer(renderer, rendererMode, platform),
    emulation: {
      deviceMetrics: flag(emulation?.deviceMetrics), mobileViewport: flag(emulation?.mobileViewport),
      touch: flag(emulation?.touch), cpuThrottled: flag(emulation?.cpuThrottled),
    },
  };
}

export async function perf(session, root, { q, size, seconds, dpr = 1, mobile = false, cpu = 1, noGpu = false, revisit = false },
  { pause = sleep, log = console.log } = {}) {
  const visits = revisit ? ['first', 'revisit'] : ['first'];
  const mark = (event, fields) => log(`perf-pair ${JSON.stringify({ event, ...fields })}`);
  let completedVisits = 0;
  // A start without a complete end also describes an incomplete pair if the process is interrupted.
  if (revisit) mark('start', { cachePolicy: 'unchanged', coldCacheGuaranteed: false });
  try {
    let query = '?' + withQuality(q);
    if (revisit) {
      const params = new URLSearchParams(query);
      const seed = params.get('seed');
      // Sky otherwise draws new random weather on each navigation.
      if (params.get('weather') === 'random' && (seed === null || seed === '' || !Number.isFinite(+seed))) {
        params.set('seed', '1');
        query = '?' + params.toString();
      }
    }
    const url = session.server.url(root) + query;
    const viewport = { width: size.w, height: size.h, deviceScaleFactor: dpr, mobile };
    for (const visit of visits) {
      if (revisit) mark('visit-start', { visit });
      await perfVisit(session.chrome, { q: query, url, viewport, seconds, cpu, noGpu }, { pause, log });
      completedVisits++;
      if (revisit) mark('visit-end', { visit });
    }
  } finally {
    if (revisit) mark('end', completedVisits === visits.length
      ? { status: 'complete', completedVisits }
      : { status: 'incomplete', completedVisits, failedVisit: visits[completedVisits] });
  }
  return 0;
}

async function perfVisit(chrome, { q, url, viewport, seconds, cpu, noGpu }, { pause, log }) {
  // A fresh target owns each probe and document. The browser context and server cache policy stay the same.
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' });
  let listen, measured = false;
  try {
    const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => chrome.send(m, p, sessionId);
    const ev = async (expression) => {
      const { result, exceptionDetails } = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    await s('Page.enable');
    // With ?timing, collect this visit's console lines of its loading (see docs/design.md).
    const lines = [];
    if (/(^|&)timing(=|&|$)/.test(q.slice(1))) {
      listen = (m) => {
        if (m.sessionId === sessionId && m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'info' || m.params.type === 'error')) lines.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
      };
      chrome.on(listen);
      await s('Runtime.enable');
    }
    await s('Emulation.setDeviceMetricsOverride', viewport);
    if (viewport.mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // --cpu N: the main thread N times slower (DevTools' CPU throttling).
    if (cpu > 1) await s('Emulation.setCPUThrottlingRate', { rate: cpu });
    await s('Page.addScriptToEvaluateOnNewDocument', { source: PERF });
    const navigation = await s('Page.navigate', { url });
    if (navigation.errorText) throw new Error(`perf: navigation failed: ${navigation.errorText}`);
    if (navigation.isDownload) throw new Error('perf: navigation started a download');
    await measurePerf(ev, { q, seconds, rendererMode: chrome.renderer, dpr: viewport.deviceScaleFactor, noGpu, browserProduct: chrome.version, mobile: viewport.mobile, cpu }, { pause, log });
    if (listen) {
      chrome.off(listen);
      listen = undefined;
    }
    for (const l of lines) log(`console: ${l}`);
    measured = true;
  } finally {
    if (listen) chrome.off(listen);
    const close = closeVisit(chrome, targetId);
    // Keep the original visit error if both measurement and target cleanup failed.
    await (measured ? close : close.catch(() => {}));
  }
}

async function closeVisit(chrome, targetId) {
  const { success } = await chrome.send('Target.closeTarget', { targetId });
  if (success === false) throw new Error('perf: failed to close the visit target');
}

async function measureFrameRate(ev, durationMs) {
  const deadlineMs = durationMs + PERF_FRAME_GRACE_MS;
  if (!(durationMs >= 0 && deadlineMs <= 2 ** 31 - 1)) {
    throw new Error('perf: --seconds is outside the supported frame measurement range');
  }
  let timer;
  // Keep the deadline in Node, where a suspended renderer can neither throttle nor stop it.
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`perf: frame measurement timed out after ${deadlineMs} ms waiting for animation frames`));
    }, deadlineMs);
  });
  try {
    return await Promise.race([deadline, ev(`new Promise((resolve, reject) => {
      const started = performance.now();
      let n = 0, last = started, worst = 0, frame = null;
      const stop = () => {
        document.removeEventListener?.('visibilitychange', checkVisibility);
        if (frame !== null) globalThis.cancelAnimationFrame?.(frame);
        window.__perf.on = false;
        window.__perf.samplingFrames = false;
      };
      const abort = (err) => {
        stop();
        window.__perf.stopWatchingSky?.();
        reject(err);
      };
      const checkVisibility = () => {
        if (document.hidden !== true && document.visibilityState !== 'hidden') return true;
        abort(new Error('perf: page hidden during frame measurement'));
        return false;
      };
      const f = (t) => {
        frame = null;
        if (!checkVisibility()) return;
        n++;
        worst = Math.max(worst, t - last);
        last = t;
        if (t - started < ${durationMs}) frame = requestAnimationFrame(f);
        else {
          stop();
          resolve({ fps: +(n / ((t - started) / 1000)).toFixed(1), worstMs: +worst.toFixed(1) });
        }
      };
      // A tab can be visible again by the next animation frame.
      document.addEventListener?.('visibilitychange', checkVisibility);
      if (checkVisibility()) {
        try {
          if (window.__perf.checkVisit && window.__perf.checkVisit() !== 'ready') {
            throw new Error('perf: page is not ready at the start of frame measurement');
          }
          window.__perf.samplingFrames = true;
          frame = requestAnimationFrame(f);
        } catch (err) {
          abort(err);
        }
      }
    })`)]);
  } finally {
    clearTimeout(timer);
  }
}

async function measurePerf(ev, { q, seconds, rendererMode, dpr, noGpu, browserProduct, mobile, cpu }, { pause, log }) {
  // Wait for the new document's probe, load event, end of loading and first picture.
  const READY = `(() => {
    if (!window.__perf) return '';
    const state = window.__perf.checkVisit();
    return document.readyState === 'complete' && state === 'ready'
      && window.__perf.startup.firstPictureMs !== null ? 'ready' : '';
  })()`;
  for (let polls = 1200; ; polls--) {
    const state = await ev(READY);
    if (state === 'ready') break;
    if (state === 'failed') throw new Error('perf: page reports data-sky="failed"');
    if (polls === 1) throw new Error('perf: page did not become ready');
    await pause(50);
  }
  await ev('window.__perf?.stopStartup(), 0');
  await pause(1500);
  if (!noGpu) await ev('window.__perf.on = true, 0');
  const level = await ev(`[document.querySelector('#quality') && document.querySelector('#quality').value, (document.querySelector('canvas') || {}).width, (document.querySelector('canvas') || {}).height].join(' ')`);
  const fps = await measureFrameRate(ev, seconds * 1000);
  // Give outstanding queries a fixed drain period while the page keeps drawing untimed.
  await pause(300);
  const g = await ev('JSON.stringify(window.__perf.finish())').then(JSON.parse);
  const snapshot = await ev(PERF_SAMPLE);
  const ms = (o) => Object.entries(o).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ') || 'none';
  log(`first draw (ms after navigation start): ${ms(g.first)}`);
  log(`first picture on a canvas (ms after navigation start): ${ms(g.picture)}`);
  const until = Math.max(0, ...Object.values(g.picture)), long = g.long.filter(([t]) => t <= until);
  log(`main thread until then: ${long.length} tasks over 50 ms` + (long.length ? `, the longest ${Math.max(...long.map(([, d]) => d)).toFixed(0)} ms,`
    + ` blocked ${long.reduce((a, [, d]) => a + d - 50, 0).toFixed(0)} ms (the time over 50 ms)` : ''));
  log(`quality and canvas: ${level}`);
  log(`frame rate: ${fps.fps} per second, longest gap ${fps.worstMs} ms`);
  const { frames } = g;
  const { frameMs, passes } = gpuSummary(g);
  if (frameMs !== null) log(`GPU ms per frame (all draws, over ${frames} frames shown): ${frameMs.toFixed(2)}`);
  else {
    let reason = 'incomplete or invalid draw timings';
    if (noGpu) reason = 'disabled by --no-gpu';
    else if (g.disjoint) reason = 'disjoint timer queries';
    else if (!g.timerAvailable && (g.draws > 0 || g.skyTimerAvailable === false)) reason = 'no timer extension';
    else if (!g.shownFrames && !g.unframedDraws) reason = 'no frames shown while measuring';
    log(`GPU frame timing unavailable (${reason})`);
  }
  const passRows = Object.entries(passes).sort();
  for (const [k, { draws, medianMs, p90Ms }] of passRows) {
    log(`${k}: ${draws} draws, GPU ms median ${medianMs.toFixed(2)}, p90 ${p90Ms.toFixed(2)}`);
  }
  log(`gpu-summary ${JSON.stringify({ frames, frameMs, passes })}`);
  const sample = buildPerfSample({ q, rendererMode, requestedDpr: dpr, snapshot, counters: g, noGpu });
  log(`perf-sample ${JSON.stringify(sample)}`);
  const context = buildPerfContext({
    browserProduct, rendererMode, platform: process.platform,
    renderer: snapshot?.renderer,
    emulation: { deviceMetrics: true, mobileViewport: mobile, touch: !!mobile, cpuThrottled: cpu > 1 },
  });
  log(`perf-context ${JSON.stringify(context)}`);
  const memoryMB = snapshot?.textureCanvasEstimateMB;
  const textureCanvasEstimateMB = Number.isSafeInteger(memoryMB) && memoryMB >= 0 ? memoryMB : null;
  log(`perf-memory ${JSON.stringify({ textureCanvasEstimateMB })}`);
  // These are observations after the query drain. Even matching sizes do
  // not establish the scene or drawing scale of the earlier timed frames.
  const revision = perfRevision(snapshot?.revision);
  const scale = snapshot?.drawScale;
  const drawScale = Number.isFinite(scale) && scale > 0 && scale <= 1 && Number(scale.toFixed(2)) === scale ? scale : null;
  if (revision !== null || drawScale !== null) log(`perf-observation ${JSON.stringify({ revision, drawScale })}`);
  log(`startup-summary ${JSON.stringify(g.startup)}`);
}
