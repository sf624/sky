// A few new views after a change, separate from look's fixed regressions.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readPng, writePng } from './png.mjs';
import { parseSize } from './run.mjs';
import { sheet } from './sheet.mjs';

const VERSION = 1;

// Draw all the parameters before selecting a subset. The same seed names the
// same views on either page, independent of the order of --only or the GPU.
export function samplePlan(opt) {
  const allowed = ['_', 'seed', 'only', 'size', 'out', 'base', 'page', 'plan'];
  for (const k of Object.keys(opt)) if (!allowed.includes(k)) throw new Error('sample: unknown option --' + k);
  if (opt._?.length || !/^\d+$/.test(opt.seed) || +opt.seed > 0xffffffff) {
    throw new Error('sample needs --seed N, an integer from 0 to 4294967295');
  }
  const dimensions = opt.size ?? '960x540';
  const size = parseSize(dimensions);
  if (![size.w, size.h].every(Number.isSafeInteger) || !/^\d+x\d+$/.test(dimensions)) throw new Error('sample: use --size WxH in whole pixels');

  // A repeatable sequence for choosing places and camera angles only.
  let state = Number(opt.seed);
  const draw = (lo, hi) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return +(lo + state / 2 ** 32 * (hi - lo)).toFixed(3);
  };
  const view = (name, args, timing) => {
    const q = new URLSearchParams({ date: 80, clock: 'solar', lat: draw(-42, 42), at: [draw(-124, 124), draw(-124, 124)],
      speed: 0, mid: 0, cirrus: draw(0, 0.25), quality: 'max', res: 1, hud: 0, ...args });
    return { name, q: q.toString(), ...timing };
  };
  const still = { ms: 50, frames: [46] };
  // Sample the sides of heaps, look through the Sun's rays at sunset,
  // then check the gaps between groups from cruise and high above.
  const views = [
    view('side', { time: draw(11, 14), alt: 2, cloud: draw(.42, .6), yaw: draw(-75, 75), pitch: draw(-6, 4) }, still),
    view('sunset', { time: draw(17.65, 17.95), alt: 3, cloud: draw(.38, .58), yaw: draw(80, 100), pitch: draw(-4, 2) }, still),
    view('cruise', { time: draw(14.5, 16), alt: 11, cloud: draw(.5, .72), yaw: draw(-155, -60), pitch: draw(-25, -8) }, still),
    view('high', { time: draw(10, 13), alt: 40, cloud: draw(.18, .32), yaw: draw(75, 255), pitch: draw(-85, -57) }, still),

    // A shorter, steeper climb than #311. Follow one tab through the
    // deck. Keep consecutive frames near its base and top and at rest.
    view('climb', { date: 300, time: 8.3, lat: 35, weather: 'overcast', cloud: 1, cirrus: .05,
      alt: .32, speed: 900, climb: 15, heading: 60, yaw: -30, pitch: -3 },
    { ms: 100, stop: 270, frames: [12, 25, 50, 70, 80, 81, 82, 83, 84, 90, 110, 130, 131, 132, 133, 134, 155, 180, 205, 230,
      250, 268, 269, 270, 271, 272, 273, 274, 285, 316] }),
  ];
  const names = opt.only === undefined ? views.map(v => v.name) : opt.only.split(',');
  for (const name of names) if (!views.some(v => v.name === name)) throw new Error('sample: unknown view "' + name + '"');
  return { version: VERSION, seed: Number(opt.seed), size, views: views.filter(v => names.includes(v.name)) };
}

export function describe(plan, pages) {
  const total = count => pages * plan.views.reduce((n, v) => n + count(v), 0);
  const lines = plan.views.map(v => v.name + ' ?' + v.q + ' (' + v.frames.join(',') + ' at ' + v.ms + ' ms' +
    (v.stop ? ', stop after ' + v.stop : '') + ')');
  lines.unshift('sample v' + plan.version + ' seed ' + plan.seed + ', ' + plan.size.w + 'x' + plan.size.h +
    ', ' + pages + ' page(s), ' + total(() => 1) + ' visits, ' + total(v => v.frames.at(-1)) +
    ' frame steps, ' + total(v => v.frames.length) + ' pictures');
  return lines.join('\n');
}

// These are leads for inspection. Motion also moves edges and changes light.
// Keep the previous two luma planes, never a whole flight in memory.
function luma({ rgb, w, h }) {
  const a = new Float32Array(w * h);
  for (let i = 0, j = 0; i < a.length; ++i, j += 3) a[i] = .2126 * rgb[j] + .7152 * rgb[j + 1] + .0722 * rgb[j + 2];
  return a;
}
const rounded = n => +n.toFixed(4);
const edge = (a, i, w) => Math.abs(a[i] - a[i - 1]) + Math.abs(a[i] - a[i - w]);

export function changes(a, w, prev, older) {
  let light = 0, edges = 0, delta = 0, reverse = 0;
  for (let i = 0; i < a.length; i++) {
    light += a[i];
    if (prev) {
      delta += Math.abs(a[i] - prev[i]);
      if (i >= w && i % w) edges += Math.abs(edge(a, i, w) - edge(prev, i, w));
      if (older) reverse += Math.abs(a[i] - 2 * prev[i] + older[i]);
    }
  }
  const out = { mean: rounded(light / a.length) };
  if (prev) {
    out.change = rounded(delta / a.length);
    out.edgeChange = rounded(edges / a.length);
  }
  if (older) out.secondDifference = rounded(reverse / a.length);
  return out;
}

async function capture(session, root, size, view, folder) {
  const p = await session.open(root, view.q, { ...size, dpr: 1, hide: true });
  const shots = [];
  try {
    let last = 0, prev, older;
    for (const step of view.frames) {
      await p.step(step - last, view.ms);
      const file = view.name + '-' + String(step).padStart(3, '0') + '.png';
      const info = await p.eval(`(() => {
        const { query, quality, canvas, dpr } = window.__debug();
        return { flight: window.__flight(), exposure: window.__exposure, draws: window.__draws.sky, query, quality, canvas, dpr };
      })()`);
      if (!info.draws?.screen || !info.draws.frame || !info.flight || !Number.isFinite(info.exposure)) throw new Error('sample: no picture for ' + file);
      if (view.stop && shots.length && step <= view.stop) {
        const before = shots.at(-1);
        if (info.draws.screen <= before.draws.screen || info.flight.alt <= before.flight.alt ||
            isDeepStrictEqual(info.flight.place, before.flight.place)) throw new Error('sample: climb stalled at ' + file);
      }
      const img = readPng(await p.shot(path.join(folder, file)));
      if (img.w !== size.w || img.h !== size.h) throw new Error('sample: unexpected screenshot size for ' + file);
      const a = luma(img);
      if (step - last !== 1) prev = older = undefined;
      shots.push({ file, step, ...info, ...changes(a, size.w, prev, older) });
      older = prev;
      prev = a;
      last = step;
      if (step === view.stop) await p.eval("(() => { const s = document.getElementById('speed'); s.value = 0; s.dispatchEvent(new Event('input')); })()");
    }
    if (p.errors.length) throw new Error(view.name + ': ' + p.errors.join('\n'));
    if (view.stop) {
      const atStop = shots.find(s => s.step === view.stop).flight;
      for (const s of shots.filter(s => s.step > view.stop)) {
        if (s.flight.alt !== atStop.alt || s.flight.place.some((v, i) => v !== atStop.place[i])) throw new Error('sample: the flight did not stop');
        s.fromRest = changes(luma(readPng(path.join(folder, s.file))), size.w, prev).change;
      }
    }
    return { name: view.name, shots, warnings: [...new Set(p.warnings)] };
  } finally {
    await p.close();
  }
}

export async function sample(session, plan, pages, dir) {
  const results = { plan, browser: session.chrome.version, renderer: await session.renderer(), runs: [] };
  for (const { side, root, revision } of pages) {
    const views = [];
    for (const v of plan.views) {
      const data = await capture(session, root, plan.size, v, path.join(dir, side));
      if (results.runs.length) {
        const base = results.runs[0].views[views.length];
        for (const [i, shot] of data.shots.entries()) {
          for (const key of ['flight', 'quality', 'query', 'canvas', 'dpr']) {
            if (!isDeepStrictEqual(shot[key], base.shots[i][key])) throw new Error('sample: different ' + key + ' at ' + shot.file);
          }
        }
      }
      views.push(data);
      console.log(side + ' ' + v.name + ' ' + data.shots.length + ' pictures');
    }
    results.runs.push({ side, revision, views });
  }

  const rows = results.runs[0].views.flatMap(v => v.shots.map(s => ({
    label: v.name + ' ' + s.step, ...plan.size, images: pages.map(p => path.join(dir, p.side, s.file)),
  })));
  const sides = pages.map(p => p.side + (p.revision ? ' ' + p.revision : ''));
  const gallery = sheet(rows, { cell: 384, read: readPng, sides });
  writePng(path.join(dir, 'sample.png'), gallery);
  fs.writeFileSync(path.join(dir, 'sample.json'), JSON.stringify(results, null, 2) + '\n');
  console.log('sample: ' + dir);
}
