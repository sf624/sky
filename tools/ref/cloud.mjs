// Compare the 8 x 8 blocks of a still with paths through its frozen geometry.
// Run with a directory written by sky.mjs cloud, then the path count.
import fs from 'node:fs';
import path from 'node:path';
import { readPng, writePng } from '../lib/png.mjs';
import { solver } from './cloud-mc.mjs';

const [dir, count = '2048', mode, ...coords] = process.argv.slice(2), paths = Number(count);
if (!dir || !Number.isSafeInteger(paths) || paths < 1) throw Error('usage: node tools/ref/cloud.mjs DIR [PATHS]');
const file = name => path.join(dir, name);
const camera = JSON.parse(fs.readFileSync(file('camera.json')));
const sample = solver({ ...camera, grid: fs.readFileSync(file('grid.bin')) });
if (mode !== undefined) {
  const [x, y] = coords.map(Number), [, , flag, value] = coords;
  const seed = value === undefined ? undefined : Number(value);
  const seeded = coords.length === 4 && flag === '--seed' && /^\d+$/.test(value) && seed >= 1 && seed <= 0xffffffff;
  if (mode !== '--probe' || !/^[0-9]+$/.test(count) ||
      !(coords.length === 2 || seeded) || !coords.slice(0, 2).every(v => /^\d+$/.test(v)) || x >= 160 || y >= 90)
    throw Error('usage: node tools/ref/cloud.mjs DIR PATHS --probe X Y');
  const values = sample(x, y, 160, 90, paths, true, seed);
  fs.writeSync(1, JSON.stringify({ x, y, paths, values }) + '\n');
  process.exit(0);
}
const page = readPng(file('page.png'));
const w = 160, h = 90, rgb = new Uint8Array(w * h * 3);
if (page.w !== w * 8 || page.h !== h * 8) throw Error('Expected a 1280 x 720 capture');

// Map radiance to the display scale used in the first comparison. This is
// a test of light and shade within each wall, not an exposure calibration.
function level([one, many, up, down, hit], scale) {
  const light = (one + many + scale * (0.065 * up + 0.009 * down)) / Math.max(hit, 0.1);
  return 252 * Math.sqrt(light / (0.12 + light));
}

const pixels = [], opaque = [];
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const p = sample(x, y, w, h, paths);
    pixels.push(p);
    rgb.fill(Math.round(level(p, 1) * p[4]), (y * w + x) * 3, (y * w + x) * 3 + 3);
    if (p[4] < 0.97) continue;
    let sum = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const k = ((8 * y + j) * page.w + 8 * x + i) * 3;
      sum += 0.2126 * page.rgb[k] + 0.7152 * page.rgb[k + 1] + 0.0722 * page.rgb[k + 2];
    }
    opaque.push({ p, luma: sum / 64 });
  }
}
if (opaque.length < 5) throw Error('Too few opaque blocks');
const mean = a => a.reduce((sum, x) => sum + x, 0) / a.length;
// Which parts are grey or bright in the reference? Keep the page at the
// same positions. A correlation alone can hide an almost flat wall.
opaque.sort((a, b) => level(a.p, 1) - level(b.p, 1));
const a = opaque.map(b => b.luma), ma = mean(a);
const fifths = Array.from({ length: 5 }, (_, i) => mean(a.slice(Math.floor(i * a.length / 5), Math.floor((i + 1) * a.length / 5))));
const results = [0, 1, 2].map(boundary => {
  const b = opaque.map(o => level(o.p, boundary)), mb = mean(b);
  const variance = (v, m) => mean(v.map(x => (x - m) ** 2));
  const r = mean(a.map((x, i) => (x - ma) * (b[i] - mb))) / Math.sqrt(variance(a, ma) * variance(b, mb));
  if (!Number.isFinite(r)) throw Error('Cannot compare constant or invalid block levels');
  return { boundary, r };
});
console.log(`${opaque.length} opaque blocks at ${paths} paths per pixel`);
console.log('mean page levels by reference fifth:', fifths.map(x => x.toFixed(1)).join(' '));
for (const { boundary, r } of results) console.log(`boundary x${boundary}: r = ${r.toFixed(4)}`);
writePng(file('reference.png'), { w, h, rgb });
fs.writeFileSync(file('reference.json'), JSON.stringify({ w, h, paths, fifths, results, pixels }) + '\n');
