// The smoke test: the page starts in headless Chrome (on SwiftShader in CI) and draws a first picture.
// It fails on: a page that does not become ready (a shader that did not compile or link makes the page say
// data-sky="failed"), a console error or an uncaught exception, a request for a file that fails (404), a first
// picture later than a bound, and a blank picture (one colour) after a few frames at a small size. The files the
// page's loader fetches (the shaders' files of glsl/, the data files of data/) are answered filesMs late, as over a
// slow network: a start that does not wait for them fails. Then the page opened as a file (fromFile): its hero must
// say that it does not run so.
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from './browser.mjs';
import { readPng } from './png.mjs';
import { pageModules, shaderFilesOnDisk, dataFilesOnDisk } from '../stamp.mjs';

export const SMOKE = { size: '320x180', frames: 4, ms: 50, firstMs: +(process.env.SKY_SMOKE_FIRST_MS || 360000), filesMs: 1000 };

// The share of pixels that differ from the first pixel by more than `tol` levels in some channel, and the
// range of each channel. A picture is blank when no pixel differs. rgb: Uint8Array of w*h*3.
export function blankness(rgb, tol = 2) {
  let off = 0;
  const lo = [255, 255, 255], hi = [0, 0, 0];
  for (let i = 0; i < rgb.length; i += 3) {
    let d = false;
    for (let c = 0; c < 3; c++) {
      const v = rgb[i + c];
      if (v < lo[c]) lo[c] = v;
      if (v > hi[c]) hi[c] = v;
      if (Math.abs(v - rgb[c]) > tol) d = true;
    }
    if (d) off++;
  }
  const n = rgb.length / 3;
  return { blank: off === 0, differing: n ? off / n : 0, range: hi.map((h, c) => h - lo[c]) };
}

// The lines of the page's console and exceptions, as problems (a missing favicon is already left out by the driver).
export const problemsOf = (errors) => errors.map((e) => `console error or exception: ${String(e).split('\n')[0]}`);

// Whether an address (its path) is of a file the page's loader fetches (js/shaders.js): a shader's file of glsl/ or a
// data file of data/.
export const fetchedFile = (pathname) => /\/glsl\/.+\.glsl$|\/data\/[^?#]+$/.test(pathname);

// Opens the page, steps the frames, looks at the picture. Returns { problems, readyMs, differing }.
export async function smoke(session, root, { size, frames = SMOKE.frames, ms = SMOKE.ms, firstMs = SMOKE.firstMs, filesMs = SMOKE.filesMs, query = '' }) {
  const problems = [];
  let p;
  try {
    session.server.delay = (pathname) => (fetchedFile(pathname) ? filesMs : 0);
    p = await session.open(root, query, { w: size.w, h: size.h, hide: false });
  } catch (err) {
    return { problems: [`the page did not start: ${String(err.message).split('\n').slice(0, 6).join(' | ')}`], readyMs: null };
  } finally {
    session.server.delay = null;
  }
  try {
    if (p.readyMs > firstMs) problems.push(`the first picture came after ${p.readyMs} ms, bound ${firstMs} ms (SKY_SMOKE_FIRST_MS)`);
    await p.step(frames, ms);
    const finished = await p.eval(`(() => {
      const line = document.querySelector('.loading [role=progressbar]');
      return document.querySelector('.hero').classList.contains('shown')
        && line?.getAttribute('aria-valuemax') === '4'
        && Number(line.getAttribute('aria-valuenow')) === 4;
    })()`);
    if (!finished) problems.push('the first picture must complete the last loading stage');
    const img = readPng(await p.shot());
    const b = blankness(img.rgb);
    if (b.blank) problems.push(`the picture is blank (one colour) after ${frames} frames at ${img.w}x${img.h}`);
    // There is only room for one open group on a phone. Opening a new
    // one should fold the old one. Escape takes the keyboard back to it.
    const panel = await p.eval(`(() => {
      const opened = () => document.querySelectorAll('.options [role=group]:not([hidden])');
      const byId = id => document.getElementById(id);
      if (opened().length) return false;
      for (const [id, control] of [['groupPlace', 'date'], ['groupSky', 'weather'],
        ['groupFlight', 'seat'], ['groupSettings', 'lang']]) {
        const b = byId(id);
        b.click();
        if (opened().length !== 1 || !opened()[0].contains(byId(control))
          || b.getAttribute('aria-expanded') !== 'true' || b.getAttribute('aria-controls') !== opened()[0].id) return false;
      }
      byId('lang').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return !opened().length && document.activeElement === byId('groupSettings')
        && !document.querySelector('.reveal[aria-expanded=true]');
    })()`);
    if (!panel) problems.push('the panel must open one group at a time and return focus on Escape');
    // The full-screen button requests the hero. Only its descendants can
    // appear above it. Check the actual shortcut without needing a user gesture.
    const readout = await p.eval(`(() => {
      const toggle = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI' }));
      const visible = () => document.querySelector('.debug:not([hidden])');
      const on = !!visible();
      toggle();
      const changed = on !== !!visible();
      const box = visible();
      toggle();
      const shown = box || visible();
      return changed && on === !!visible() && !!shown?.closest('.hero') && !!shown.querySelector('button');
    })()`);
    if (!readout) problems.push('I must toggle the debug box and copy button inside the full-screen view');
    problems.push(...problemsOf(p.errors));
    return { problems, readyMs: p.readyMs, differing: b.differing, range: b.range, warnings: p.warnings };
  } finally {
    await p.close();
  }
}

// The page opened as a file (file://), where a browser does not load its modules (js/main.js and the modules it
// imports, each also named by a modulepreload link): the hero's loading must turn into the notice (index.html, the
// script after the panel), in both languages, with its line of progress gone, within `ms`; and the console may hold
// only failed loads of the page's modules and of the shaders' and data files that its preload links name (lines
// naming a file of its js/, glsl/ or data/), no other error. A page without a module (before step 3a of #4) runs from a file and has
// no notice: skipped. Returns { problems, skipped, errors }.
// (Served, the smoke test above fails on any module that does not load: a 404 or a type other than JavaScript
// stops the module graph, so the page never becomes ready, and the console says why; a shader's file that does not
// load fails the start, data-sky="failed"; so does a data file.)
export const moduleLoad = (root) => {
  const files = [...pageModules(root), ...shaderFilesOnDisk(root).map((f) => `glsl/${f}`), ...dataFilesOnDisk(root).map((f) => `data/${f}`)];
  return (e) => files.some((f) => String(e).includes(f));
};
const NOTICE = `(() => {
  const p = document.querySelector('.hero .loading .from-file'), line = document.querySelector('.hero .loading .line');
  if (!p) return null;
  const s = getComputedStyle(p), r = p.getBoundingClientRect();
  return { text: p.textContent, opacity: +s.opacity, seen: s.visibility === 'visible' && r.width > 0 && r.height > 0,
    line: line ? getComputedStyle(line).visibility : 'none' };
})()`;
export async function fromFile(session, root, { size, ms = 5000, shot = null }) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const module = /<script type="module" src="([^"?]+)/.exec(html)?.[1];
  if (!module) return { problems: [], skipped: true, errors: [] };
  const p = await session.openFile(root, { w: size.w, h: size.h });
  try {
    let n = null;
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) {
      n = await p.eval(NOTICE);
      if (n && n.seen && n.opacity === 1) break;
    }
    const problems = [];
    if (!n) problems.push('from a file: no notice (.loading .from-file) in the hero');
    else {
      if (!(n.seen && n.opacity === 1)) problems.push(`from a file: the notice is not shown after ${ms} ms (opacity ${n.opacity})`);
      if ((n.text.match(/http\.server/g) || []).length !== 2) problems.push(`from a file: the notice does not give the way to serve the page in both languages: ${JSON.stringify(n.text)}`);
      if (n.line !== 'hidden') problems.push('from a file: the line of progress still shows');
    }
    const isLoad = moduleLoad(root);
    const other = p.errors.filter((e) => !isLoad(e));
    problems.push(...other.map((e) => `from a file: a console error other than the module's load: ${String(e).split('\n')[0]}`));
    if (shot) await p.shot(shot);
    return { problems, skipped: false, errors: p.errors };
  } finally {
    await p.close();
  }
}
