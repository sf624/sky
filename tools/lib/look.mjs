// The command look: the views of tools/look.json (the flaws the owner reported), one still each, measured
// against absolute limits (lib/measures.mjs). One line per entry: PASS, FAIL or KNOWN (a known open flaw).
import fs from 'node:fs';
import path from 'node:path';
import { readPng, writePng } from './png.mjs';
import { MEASURES } from './measures.mjs';
import { stillQuery, runView, parseSize } from './run.mjs';
import { sheet } from './sheet.mjs';
import { LAND_TILES, landMissing } from './browser.mjs';

export const REGISTRY_FILE = path.join(import.meta.dirname, '..', 'look.json');
export const loadRegistry = (file = REGISTRY_FILE) => JSON.parse(fs.readFileSync(file, 'utf8'));

// A small cross-section of the sky. Add the affected views with --only.
const QUICK = [
  'sea-whitecaps-comets-0.3km', 'sun-dazzle-3km', 'cumulus-half-4km-down', 'deck-white-11km',
  'cirrus-edge-frays-11km', 'night-moon-stars-11km', 'twilit-earth-hue-20km', 'sky-40km-dusk',
];

export function pick(reg, { quick, only } = {}) {
  if (!quick && only === undefined) return reg.entries;
  const entries = new Map(reg.entries.map(e => [e.name, e]));
  const need = new Set(quick ? QUICK : []);
  for (const name of only === undefined ? [] : only.split(',')) {
    if (name.endsWith('*') && name.length > 1) {
      const matches = reg.entries.filter(e => e.name.startsWith(name.slice(0, -1)));
      if (!matches.length) throw new Error(`look: no entries matching ${name}`);
      for (const e of matches) need.add(e.name);
    } else need.add(name);
  }
  // A comparison can have a reference of its own. Set visits each addition once,
  // including references earlier in the registry and both sides of a mutual check.
  for (const name of need) {
    const e = entries.get(name);
    if (!e) throw new Error(`look: no entry "${name}" (see look --plan)`);
    for (const m of e.measures) if (m.against) need.add(m.against);
  }
  return reg.entries.filter(e => need.has(e.name));
}

// The stills of an entry: one, or with a sweep ({ param, values }) one for each value of a parameter of the page
// (NAME@VALUE.png), whose measures take the list of pictures in order.
export const stillsOf = (e) => e.sweep
  ? e.sweep.values.map((v) => ({ file: `${e.name}@${v}.png`, q: `${e.q}&${e.sweep.param}=${v}` }))
  : [{ file: `${e.name}.png`, q: e.q }];
// Each still's exposure (window.__exposure, log2) and white balance (window.__balance) are kept beside it
// (NAME.json) and read into img.exposure and img.balance.
const exposureFile = (png) => png.replace(/\.png$/, '.json');
const readStill = (file) => {
  const img = readPng(file), side = exposureFile(file);
  if (fs.existsSync(side)) Object.assign(img, (({ exposure, balance }) => ({ exposure, balance }))(JSON.parse(fs.readFileSync(side, 'utf8'))));
  return img;
};
const readStills = (e, dir) => {
  const imgs = stillsOf(e).map((s) => readStill(path.join(dir, s.file)));
  return e.sweep ? imgs : imgs[0];
};

// Measures one still (or a sweep's list of stills) against an entry's limits. Returns { status: PASS | FAIL | KNOWN | UNEXPECTED, values }, where
// UNEXPECTED is an entry marked expected: 'fail' that passed. Each value: { measure, value, min, max, ok, text }.
export function judge(entry, img, still = null) {
  const values = entry.measures.map((m) => {
    const f = MEASURES[m.measure];
    if (!f) throw new Error(`look: ${entry.name}: no measure ${m.measure} (${Object.keys(MEASURES).join(', ')})`);
    let value = f(img, m);
    // against: the measure over the same measure of another entry's still (its region againstRegion, else
    // region): a ratio between two views, such as the Earth's brightness looking up and looking level.
    if (m.against) {
      if (!still) throw new Error(`look: ${entry.name}: against ${m.against} needs the stills of the run`);
      value /= f(still(m.against), { ...m, region: m.againstRegion || m.region });
    }
    const name = m.label || m.measure + (m.measure === 'lumaPct' ? ` p${m.p ?? 50}` : m.measure === 'brightColour' ? ` ${m.of || 'sat'}` : m.measure === 'meanColour' ? ` ${m.of || 'bg'}` : '')
      + (m.against ? ` / ${m.against}` : '');
    const ok = (m.min === undefined || value >= m.min) && (m.max === undefined || value <= m.max);
    const lim = [m.min !== undefined ? `>= ${m.min}` : '', m.max !== undefined ? `<= ${m.max}` : ''].filter(Boolean).join(', ');
    return { measure: name, value, min: m.min, max: m.max, ok, text: `${name} ${fmt(value)}${lim ? ` (${lim})` : ''}${ok ? '' : ' !'}` };
  });
  const ok = values.every((v) => v.ok);
  const known = entry.expected === 'fail';
  return { status: known ? (ok ? 'UNEXPECTED' : 'KNOWN') : ok ? 'PASS' : 'FAIL', values };
}
const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3));

// Rendering and sheet layout must agree on which stills are interchangeable.
const stillKey = (q, { w, h }) => stillQuery(q) + ' ' + w + 'x' + h;

// Renders the stills of the entries into dir (NAME.png; one render per distinct query). Returns errors by name.
export async function render(session, root, list, size, dir, reg = loadRegistry()) {
  fs.mkdirSync(dir, { recursive: true });
  // (An entry's land: the tiles of a level fetched from elsewhere that its view needs, K/IX_IY; see LAND_TILES.)
  for (const e of list) {
    const missing = landMissing(e.land);
    if (missing.length) throw new Error(`look: ${e.name} needs the land's tiles ${missing.join(', ')}, not in ${LAND_TILES} (SKY_LAND_TILES)`);
  }
  const done = new Map(), errors = {};
  for (const e of list) {
    for (const st of stillsOf(e)) {
      const png = path.join(dir, st.file);
      // (An entry may give a size of its own, `size`: the stars drawn at two sizes, for example.)
      const sz = e.size ? parseSize(e.size) : size, key = stillKey(st.q, sz);
      if (done.has(key)) {
        fs.copyFileSync(done.get(key), png);
        fs.copyFileSync(exposureFile(done.get(key)), exposureFile(png));
        continue;
      }
      const t0 = Date.now();
      const r = await runView(session, root, { name: e.name, q: stillQuery(st.q), frames: reg.frames, ms: reg.ms }, sz, { png });
      fs.writeFileSync(exposureFile(png), JSON.stringify({ exposure: r.exposure, balance: r.balance }) + '\n');
      if (r.errors.length) errors[e.name] = (errors[e.name] || []).concat(r.errors);
      done.set(key, png);
      console.error(`  ${st.file.replace(/\.png$/, '')}: rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
  }
  return errors;
}

// Prints one line per entry and the summary line (for the pull request); returns true when no entry failed and
// none marked 'fail' passed.
export function report(list, dir, errors = {}, at = '') {
  const count = { PASS: 0, KNOWN: 0, FAIL: 0, 'PASS?': 0 };
  for (const e of list) {
    const still = (n) => {
      const other = list.find((x) => x.name === n);
      if (!other) throw new Error(`look: ${e.name} is measured against ${n}: run that entry too`);
      return readStills(other, dir);
    };
    const r = judge(e, readStills(e, dir), still);
    const err = errors[e.name] || [];
    let word = r.status === 'UNEXPECTED' ? 'PASS?' : r.status;
    if (err.length && word !== 'KNOWN') word = 'FAIL';
    count[word]++;
    console.log(`${word.padEnd(5)} ${e.name}: ${r.values.map((v) => v.text).join('; ') || 'no measure (a recorded view)'}`
      + (word === 'PASS?' ? '\n      marked expected: "fail" but passes: remove the mark if the flaw is fixed' : '')
      + (err.length ? '\n      ERRORS: ' + err.join('\n      ') : ''));
  }
  console.log(`look: ${count.PASS} PASS, ${count.KNOWN} KNOWN, ${count.FAIL} FAIL${count['PASS?'] ? `, ${count['PASS?']} PASS? (marked fail)` : ''}${at ? ` at ${at}` : ''}`);
  return count.FAIL + count['PASS?'] === 0;
}

// One view per still, including each value of a sweep. Group by the same key as render: two entries can
// share a still but a camera of another size needs its own. Keep paths here so we can read one PNG at a time.
export function sheetViews(list, size, dir, baseDir) {
  const views = new Map();
  for (const e of list) {
    const { w, h } = e.size ? parseSize(e.size) : size;
    for (const [i, st] of stillsOf(e).entries()) {
      const key = stillKey(st.q, { w, h });
      const label = e.sweep ? e.name + ' ' + e.sweep.param + ' ' + e.sweep.values[i] : e.name;
      const view = views.get(key);
      if (view) view.label += ', ' + label;
      else {
        const images = [path.join(dir, st.file)];
        if (baseDir) images.unshift(path.join(baseDir, st.file));
        views.set(key, { w, h, label: label + (e.size ? ' ' + e.size : ''), images });
      }
    }
  }
  return [...views.values()];
}

// The command. opt: { page, at (the commit, for the summary), base, baseName, quick, only, size, dir, from, sheet, plan }.
export async function look(session, opt) {
  const reg = loadRegistry();
  const list = pick(reg, opt);
  if (!list.length) throw new Error('look: no entries');
  const t0 = Date.now();
  let errors = {};
  // The registry's size unless --size: the limits are in pixels of that size (specks, runs).
  opt.size = opt.size || parseSize(reg.size);
  const count = sheetViews(list, opt.size, '').length;
  console.log(`look: ${list.length} of ${reg.entries.length} entries, ${count} distinct views per page`);
  if (opt.plan) {
    for (const e of list) console.log(e.name);
    return true;
  }
  if (!opt.from) {
    console.log(`page: ${opt.page}, ${opt.size.w}x${opt.size.h}`);
    errors = await render(session, opt.page, list, opt.size, opt.dir, reg);
  }
  const dir = opt.from || opt.dir;
  const ok = report(list, dir, errors, opt.at);
  console.log(`stills: ${dir}`);
  if (opt.sheet) {
    let baseDir = null;
    if (opt.base) {
      baseDir = path.join(opt.dir, 'base');
      await render(session, opt.base, list, opt.size, baseDir, reg);
    }
    const file = path.join(dir, 'sheet.png');
    const views = sheetViews(list, opt.size, dir, baseDir);
    const sides = ['page ' + (opt.at || '')];
    if (baseDir) sides.unshift('base ' + (opt.baseName || ''));
    writePng(file, sheet(views, { read: readPng, sides }));
    console.log(`sheet: ${file}${baseDir ? ' (each pair: base | page)' : ''}`);
  }
  console.log(`time: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return ok;
}
